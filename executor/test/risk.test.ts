import { describe, expect, it } from "vitest";
import { SOL_MINT, USDC_MINT } from "../src/config/index.ts";
import { checkOrder, type RiskCtx } from "../src/strategy/risk.ts";
import { TAKER, makeCfg, makeOrder } from "./helpers.ts";

const cfg = makeCfg({ MAX_TRADE_USDC: "25", MAX_DAILY_USDC: "50", MAX_OPEN_POSITIONS: "2" });
const ctx = (over: Partial<RiskCtx> = {}): RiskCtx => ({
  side: "buy", requested: { inputMint: USDC_MINT, outputMint: SOL_MINT, amount: 10_000_000n }, taker: TAKER, spentToday: 0n, openPositions: 0,
  killed: false, now: new Date("2026-12-18T12:00:00Z"), requireTransaction: true, heldMints: [], ...over,
});
const reasons = (v: ReturnType<typeof checkOrder>) => (v.ok ? [] : v.reasons.join(" | "));

describe("riesgo", () => {
  it("acepta una compra normal", () => { expect(checkOrder(cfg, makeOrder(), ctx()).ok).toBe(true); });
  it("rechaza token fuera de la lista", () => {
    const other = "Other1111111111111111111111111111111111111";
    const v = checkOrder(cfg, makeOrder({ mint: other }), ctx({ requested: { inputMint: USDC_MINT, outputMint: other, amount: 10_000_000n } }));
    expect(reasons(v)).toMatch(/lista permitida/);
  });
  it("rechaza monto sobre el máximo y sobre el diario", () => {
    const big = { inputMint: USDC_MINT, outputMint: SOL_MINT, amount: 30_000_000n };
    expect(reasons(checkOrder(cfg, makeOrder({ amount: 30_000_000n }), ctx({ requested: big })))).toMatch(/máximo por operación/);
    expect(reasons(checkOrder(cfg, makeOrder(), ctx({ spentToday: 45_000_000n })))).toMatch(/máximo diario/);
  });
  it("rechaza priceImpact y slippage excesivos o ausentes", () => {
    expect(reasons(checkOrder(cfg, makeOrder({ priceImpact: -2 }), ctx()))).toMatch(/priceImpact supera/);
    expect(reasons(checkOrder(cfg, makeOrder({ slippageBps: 500 }), ctx()))).toMatch(/slippage supera/);
    expect(reasons(checkOrder(cfg, makeOrder({ priceImpact: undefined }), ctx()))).toMatch(/priceImpact/);
    expect(reasons(checkOrder(cfg, makeOrder({ slippageBps: undefined }), ctx()))).toMatch(/slippageBps/);
  });
  it("rechaza router distinto de metis, taker ajeno, montos que no coinciden y cotización vencida", () => {
    expect(reasons(checkOrder(cfg, makeOrder({ router: "jupiterz" }), ctx()))).toMatch(/router/);
    expect(reasons(checkOrder(cfg, makeOrder({ taker: "Otro" }), ctx()))).toMatch(/taker/);
    expect(reasons(checkOrder(cfg, makeOrder({ inAmount: "99" }), ctx()))).toMatch(/monto pedido/);
    expect(reasons(checkOrder(cfg, makeOrder({ expireAt: "2026-12-18T11:59:00Z" }), ctx()))).toMatch(/expiró/);
  });
  it("kill switch bloquea compras pero NO ventas", () => {
    expect(reasons(checkOrder(cfg, makeOrder(), ctx({ killed: true })))).toMatch(/kill switch/);
    const sell = ctx({ side: "sell", killed: true, requested: { inputMint: SOL_MINT, outputMint: USDC_MINT, amount: 5_000_000n }, heldMints: [SOL_MINT] });
    expect(checkOrder(cfg, makeOrder({ side: "sell", amount: 5_000_000n }), sell).ok).toBe(true);
  });
  it("ventas: solo posiciones abiertas y a USDC", () => {
    const noPos = ctx({ side: "sell", requested: { inputMint: SOL_MINT, outputMint: USDC_MINT, amount: 5_000_000n }, heldMints: [] });
    expect(reasons(checkOrder(cfg, makeOrder({ side: "sell", amount: 5_000_000n }), noPos))).toMatch(/posición abierta/);
  });
  it("máximo de posiciones abiertas", () => {
    expect(reasons(checkOrder(cfg, makeOrder(), ctx({ openPositions: 2 })))).toMatch(/posiciones abiertas/);
  });
  it("sin transacción: rechaza en modo real, solo avisa en DRY_RUN", () => {
    expect(reasons(checkOrder(cfg, makeOrder({ transaction: "", errorCode: 1 }), ctx()))).toMatch(/sin transacción/);
    const v = checkOrder(cfg, makeOrder({ transaction: null }), ctx({ requireTransaction: false }));
    expect(v.ok && v.notes.join()).toMatch(/solo cotización/);
  });
});
