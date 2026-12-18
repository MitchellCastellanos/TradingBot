import { describe, expect, it, vi } from "vitest";
import { SOL_MINT, USDC_MINT } from "../src/config/index.ts";
import { Engine } from "../src/engine.ts";
import { Journal } from "../src/journal/index.ts";
import type { Order } from "../src/execution/jupiter.ts";
import type { Signer } from "../src/execution/signer.ts";
import type { Decision, Signal } from "../src/strategy/types.ts";
import { LIVE_ENV, TAKER, execOk, makeCfg, makeOrder, nolog } from "./helpers.ts";

type Opts = {
  env?: Record<string, string>;
  order?: (p: { inputMint: string; outputMint: string; amount: bigint; taker?: string | undefined }, n: number) => Order;
  exec?: () => Promise<ReturnType<typeof execOk>>;
  decision?: Decision;
  sign?: () => Promise<string>;
  now?: () => Date;
};
function make(o: Opts = {}) {
  const cfg = makeCfg(o.env ?? {});
  const journal = new Journal(":memory:", o.now);
  let n = 0;
  const jupiter = {
    order: vi.fn(async (p: { inputMint: string; outputMint: string; amount: bigint; taker?: string | undefined }) =>
      (o.order ?? ((q) => makeOrder({ side: q.inputMint === USDC_MINT ? "buy" : "sell", mint: q.inputMint === USDC_MINT ? q.outputMint : q.inputMint, amount: q.amount })))(p, n++)),
    execute: vi.fn(o.exec ?? (async () => execOk())),
  };
  const signer: Signer = { address: TAKER, sign: vi.fn(o.sign ?? (async (tx: string) => `signed:${tx}`)) };
  const approver = { ask: vi.fn(async () => o.decision ?? "approved") };
  const engine = new Engine({ cfg, journal, jupiter: jupiter as never, signer, approver, log: nolog, ...(o.now ? { now: o.now } : {}) });
  return { engine, journal, jupiter, signer, approver, cfg };
}
const buy = (id = "s1", amountUsdc = "10", mint = SOL_MINT): Signal => ({ id, side: "buy", mint, amountUsdc, reason: "prueba", source: "test" });
const live = (extra: Record<string, string> = {}) => ({ ...LIVE_ENV, ...extra });

describe("DRY_RUN (por defecto)", () => {
  it("recorre todo el flujo pero NO firma ni envía nada, y no compromete fondos", async () => {
    const { engine, journal, jupiter, signer } = make({ env: { MODE: "AUTO" } });
    const r = await engine.handleSignal(buy());
    expect(r.state).toBe("DRY_RUN_OK");
    expect(jupiter.order).toHaveBeenCalledTimes(1);
    expect(signer.sign).not.toHaveBeenCalled();
    expect(jupiter.execute).not.toHaveBeenCalled();
    expect(journal.openPositions()).toHaveLength(0);
    expect(journal.spentToday()).toBe(0n);
    expect(journal.events(10).map((e) => e.kind)).toContain("dry_run");
  });
  it("en APPROVAL pregunta; rechazar o no responder descarta sin firmar", async () => {
    for (const [decision, state] of [["rejected", "REJECTED_USER"], ["timeout", "EXPIRED_APPROVAL"], ["approved", "DRY_RUN_OK"]] as const) {
      const { engine, approver, signer } = make({ decision });
      expect((await engine.handleSignal(buy())).state).toBe(state);
      expect(approver.ask).toHaveBeenCalledTimes(1);
      expect(signer.sign).not.toHaveBeenCalled();
    }
  });
  it("sin taker (solo cotización) el flujo sigue y lo deja anotado", async () => {
    const { engine, journal } = make({ env: { MODE: "AUTO" }, order: (p) => makeOrder({ amount: p.amount, transaction: null, taker: null }) });
    expect((await engine.handleSignal(buy())).state).toBe("DRY_RUN_OK");
    expect(journal.events(10).some((e) => e.kind === "risk_notes")).toBe(true);
  });
});

describe("idempotencia, kill switch y reglas", () => {
  it("la misma señal no opera dos veces", async () => {
    const { engine, jupiter } = make({ env: { MODE: "AUTO" } });
    await engine.handleSignal(buy("dup"));
    expect((await engine.handleSignal(buy("dup"))).state).toBe("DUPLICATE");
    expect(jupiter.order).toHaveBeenCalledTimes(1);
  });
  it("kill switch bloquea compras sin tocar la red", async () => {
    const { engine, jupiter } = make({ env: { MODE: "AUTO" } });
    engine.setKill(true, "test");
    expect((await engine.handleSignal(buy())).state).toBe("BLOCKED_KILL");
    expect(jupiter.order).not.toHaveBeenCalled();
  });
  it("una violación de riesgo se rechaza antes de pedir aprobación o firmar", async () => {
    const { engine, approver, signer } = make({ env: live(), order: (p) => makeOrder({ amount: p.amount, priceImpact: -5 }) });
    const r = await engine.handleSignal(buy());
    expect(r.state).toBe("REJECTED_RISK");
    expect(r.detail).toMatch(/priceImpact/);
    expect(approver.ask).not.toHaveBeenCalled();
    expect(signer.sign).not.toHaveBeenCalled();
  });
  it("monto inválido o venta sin posición se rechazan", async () => {
    const { engine } = make({ env: { MODE: "AUTO" } });
    expect((await engine.handleSignal({ ...buy("x1"), amountUsdc: undefined } as Signal)).state).toBe("REJECTED_RISK");
    expect((await engine.handleSignal({ id: "x2", side: "sell", mint: SOL_MINT, reason: "r", source: "t" })).state).toBe("REJECTED_RISK");
  });
  it("el máximo diario corta la segunda compra", async () => {
    const { engine } = make({ env: live({ MODE: "AUTO", MAX_TRADE_USDC: "30", MAX_DAILY_USDC: "40", ENTRY_COOLDOWN_MIN: "1" }), order: (p) => makeOrder({ amount: p.amount }) });
    expect((await engine.handleSignal(buy("a", "30"))).state).toBe("EXECUTED");
    const r = await engine.handleSignal(buy("b", "30"));
    expect(r.state === "REJECTED_RISK" || r.state === "BLOCKED_KILL").toBe(true);
    expect(r.detail).toMatch(/diario|enfriamiento/);
  });
  it("enfriamiento: no recompra el mismo token dentro de la ventana", async () => {
    let now = new Date("2026-12-18T10:00:00Z");
    const { engine } = make({ env: live({ MODE: "AUTO", ENTRY_COOLDOWN_MIN: "60", MAX_DAILY_USDC: "100" }), now: () => now, order: (p) => makeOrder({ amount: p.amount }) });
    expect((await engine.handleSignal(buy("a"))).state).toBe("EXECUTED");
    now = new Date("2026-12-18T10:30:00Z");
    expect((await engine.handleSignal(buy("b"))).detail).toMatch(/enfriamiento/);
    now = new Date("2026-12-18T11:01:00Z");
    expect((await engine.handleSignal(buy("c"))).state).toBe("EXECUTED");
  });
});

describe("modo real (con dobles de prueba: nada sale a la red)", () => {
  it("AUTO: firma una vez, ejecuta con requestId, registra posición, slippage real y gasto", async () => {
    const { engine, journal, jupiter, signer } = make({ env: live({ MODE: "AUTO" }) });
    const r = await engine.handleSignal(buy());
    expect(r.state).toBe("EXECUTED");
    expect(signer.sign).toHaveBeenCalledTimes(1);
    expect(jupiter.execute).toHaveBeenCalledWith({ signedTransaction: "signed:dHg=", requestId: "req-1" });
    const t = journal.trade(r.tradeId);
    expect(t).toMatchObject({ signature: "SIG123", actual_in: "10000000", actual_out: "49900000", real_slippage_bps: 20, usdc_cost: "10000000" });
    expect(journal.openPosition(SOL_MINT)).toMatchObject({ amount: "49900000", cost_usdc: "10000000" });
    expect(journal.spentToday()).toBe(10_000_000n);
  });
  it("APPROVAL: tras aprobar pide una orden NUEVA y ejecuta con ese requestId", async () => {
    const { engine, jupiter } = make({ env: live({ MODE: "APPROVAL" }), order: (p, n) => makeOrder({ amount: p.amount, requestId: `req-${n}` }) });
    expect((await engine.handleSignal(buy())).state).toBe("EXECUTED");
    expect(jupiter.order).toHaveBeenCalledTimes(2);
    expect(jupiter.execute).toHaveBeenCalledWith({ signedTransaction: "signed:dHg=", requestId: "req-1" });
  });
  it("APPROVAL: si el precio empeoró más del tope tras aprobar, aborta sin firmar", async () => {
    const { engine, signer } = make({ env: live({ MODE: "APPROVAL", MAX_APPROVAL_DRIFT_BPS: "50" }), order: (p, n) => makeOrder({ amount: p.amount, outAmount: n === 0 ? "50000000" : "49000000" }) });
    expect((await engine.handleSignal(buy())).state).toBe("ABORTED_PRICE_MOVED");
    expect(signer.sign).not.toHaveBeenCalled();
  });
  it("APPROVAL: si la orden fresca viola el riesgo, no se opera", async () => {
    const { engine, signer } = make({ env: live({ MODE: "APPROVAL" }), order: (p, n) => makeOrder({ amount: p.amount, priceImpact: n === 0 ? -0.1 : -3 }) });
    const r = await engine.handleSignal(buy());
    expect(r.state).toBe("REJECTED_RISK");
    expect(r.detail).toMatch(/tras aprobar/);
    expect(signer.sign).not.toHaveBeenCalled();
  });
  it("si Privy veta la firma (política), no se envía nada a Jupiter", async () => {
    const { engine, jupiter } = make({ env: live({ MODE: "AUTO" }), sign: async () => { throw new Error("Policy violation: denied"); } });
    const r = await engine.handleSignal(buy());
    expect(r.state).toBe("FAILED");
    expect(r.detail).toMatch(/política de Privy/);
    expect(jupiter.execute).not.toHaveBeenCalled();
  });
  it("si /execute devuelve Failed no hay posición ni gasto", async () => {
    const { engine, journal } = make({ env: live({ MODE: "AUTO" }), exec: async () => ({ status: "Failed", code: -1005, error: "expired", signature: "SIGX" }) });
    const r = await engine.handleSignal(buy());
    expect(r.state).toBe("FAILED");
    expect(r.detail).toMatch(/-1005/);
    expect(journal.openPositions()).toHaveLength(0);
    expect(journal.spentToday()).toBe(0n);
  });
  it("resultado DESCONOCIDO (error de red en /execute): activa kill switch, cuenta el gasto y NO reintenta", async () => {
    const exec = vi.fn(async () => { throw new Error("corte de red"); });
    const { engine, journal } = make({ env: live({ MODE: "AUTO", MAX_DAILY_USDC: "100", ENTRY_COOLDOWN_MIN: "1" }), exec });
    const r = await engine.handleSignal(buy("a"));
    expect(r.state).toBe("UNKNOWN");
    expect(exec).toHaveBeenCalledTimes(1);
    expect(journal.isKilled()).toBe(true);
    expect(journal.spentToday()).toBe(10_000_000n);
    expect((await engine.handleSignal(buy("b"))).state).toBe("BLOCKED_KILL");
  });
  it("éxito sin montos en la respuesta se trata como desconocido", async () => {
    const { engine, journal } = make({ env: live({ MODE: "AUTO" }), exec: async () => ({ status: "Success", signature: "S" }) });
    expect((await engine.handleSignal(buy())).state).toBe("UNKNOWN");
    expect(journal.isKilled()).toBe(true);
  });
  it("en modo real una orden sin transacción se rechaza", async () => {
    const { engine, signer } = make({ env: live({ MODE: "AUTO" }), order: (p) => makeOrder({ amount: p.amount, transaction: "", errorCode: 1 }) });
    expect((await engine.handleSignal(buy())).state).toBe("REJECTED_RISK");
    expect(signer.sign).not.toHaveBeenCalled();
  });
});

describe("salidas automáticas (TP / SL / trailing)", () => {
  /** Valor actual de la posición = outAmount de la cotización de venta. */
  function withExit(sellValue: () => string, env: Record<string, string> = {}) {
    return make({
      env: live({ MODE: "APPROVAL", EXIT_MODE: "AUTO", ...env }),
      order: (p) => (p.inputMint === USDC_MINT ? makeOrder({ amount: p.amount }) : makeOrder({ side: "sell", mint: p.inputMint, amount: p.amount, outAmount: sellValue() })),
      exec: async () => execOk(),
    });
  }
  async function openPosition(h: ReturnType<typeof make>) {
    // En APPROVAL la entrada pide aprobación (approver responde 'approved' por defecto).
    expect((await h.engine.handleSignal(buy())).state).toBe("EXECUTED");
    h.approver.ask.mockClear();
  }

  it("take profit: vende sin pedir aprobación aunque las entradas estén en APPROVAL, y calcula el PnL", async () => {
    let value = "10000000";
    const h = withExit(() => value);
    await openPosition(h);
    expect(await h.engine.runExitCycle()).toHaveLength(0);
    value = "12500000"; // +25 %
    h.jupiter.execute.mockResolvedValueOnce(execOk({ signature: "SELLSIG", totalInputAmount: "49900000", totalOutputAmount: "12400000" }));
    const [r] = await h.engine.runExitCycle();
    expect(r!.state).toBe("EXECUTED");
    expect(h.approver.ask).not.toHaveBeenCalled();
    expect(h.journal.openPositions()).toHaveLength(0);
    expect(h.journal.trade(r!.tradeId)).toMatchObject({ side: "sell", pnl: "2400000", usdc_proceeds: "12400000", usdc_cost: "10000000" });
  });
  it("stop loss dispara aunque el kill switch esté activo (el kill solo pausa compras)", async () => {
    let value = "10000000";
    const h = withExit(() => value);
    await openPosition(h);
    h.engine.setKill(true, "test");
    value = "8900000"; // -11 %
    h.jupiter.execute.mockResolvedValueOnce(execOk({ totalInputAmount: "49900000", totalOutputAmount: "8800000" }));
    const [r] = await h.engine.runExitCycle();
    expect(r!.state).toBe("EXECUTED");
    expect(h.journal.trade(r!.tradeId).pnl).toBe("-1200000");
  });
  it("trailing: sigue el pico y vende al caer 5 % desde él", async () => {
    let value = "10000000";
    const h = withExit(() => value, { TAKE_PROFIT_PCT: "50" });
    await openPosition(h);
    value = "11500000"; expect(await h.engine.runExitCycle()).toHaveLength(0); // +15 %: pico, trailing armado
    value = "11000000"; expect(await h.engine.runExitCycle()).toHaveLength(0); // -4.3 % desde el pico
    value = "10900000";
    h.jupiter.execute.mockResolvedValueOnce(execOk({ totalInputAmount: "49900000", totalOutputAmount: "10800000" }));
    const [r] = await h.engine.runExitCycle();
    expect(r!.state).toBe("EXECUTED");
  });
  it("una venta fallida deja la posición abierta para reintentar en el siguiente minuto", async () => {
    let now = new Date("2026-12-18T10:00:00Z");
    let value = "13000000";
    const h = make({
      env: live({ MODE: "AUTO", EXIT_MODE: "AUTO" }), now: () => now,
      order: (p) => (p.inputMint === USDC_MINT ? makeOrder({ amount: p.amount }) : makeOrder({ side: "sell", mint: p.inputMint, amount: p.amount, outAmount: value })),
    });
    await h.engine.handleSignal(buy());
    h.jupiter.execute.mockResolvedValueOnce({ status: "Failed", code: -1000, error: "no aterrizó" });
    expect((await h.engine.runExitCycle())[0]!.state).toBe("FAILED");
    expect(h.journal.openPositions()).toHaveLength(1);
    now = new Date("2026-12-18T10:01:30Z");
    h.jupiter.execute.mockResolvedValueOnce(execOk({ totalInputAmount: "49900000", totalOutputAmount: "12900000" }));
    expect((await h.engine.runExitCycle())[0]!.state).toBe("EXECUTED");
  });
  it("el ciclo de salida nunca lanza: un error de red en una posición no frena el resto", async () => {
    const h = make({ env: live({ MODE: "AUTO" }), order: (p, n) => { if (n > 0) throw new Error("red caída"); return makeOrder({ amount: p.amount }); } });
    await h.engine.handleSignal(buy());
    await expect(h.engine.runExitCycle()).resolves.toEqual([]);
  });
});
