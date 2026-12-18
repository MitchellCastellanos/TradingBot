/**
 * Orquestador: señal -> /order -> reglas de riesgo -> (aprobación | auto) -> firma (Privy) -> /execute -> journal.
 * Principios: seguro por defecto, nada se opera si algo no se puede validar, nunca se reenvía una orden firmada,
 * y un resultado desconocido activa el kill switch hasta que una persona concilie.
 */
import { USDC_MINT, baseToUsdc, usdcToBase, type Config } from "./config/index.ts";
import type { Journal, PositionRow } from "./journal/index.ts";
import { ONLY_METIS, type JupiterClient, type Order } from "./execution/jupiter.ts";
import type { Signer } from "./execution/signer.ts";
import type { HeliusClient } from "./market/helius.ts";
import type { Logger } from "./log.ts";
import { checkOrder, type Verdict } from "./strategy/risk.ts";
import { evaluateExit } from "./strategy/exits.ts";
import type { Approver, Signal, TradeState } from "./strategy/types.ts";

export type Deps = {
  cfg: Config;
  journal: Journal;
  jupiter: Pick<JupiterClient, "order" | "execute">;
  signer: Signer;
  approver: Approver;
  helius?: Pick<HeliusClient, "waitForConfirmation"> | undefined;
  log: Logger;
  now?: () => Date;
};
export type Outcome = { tradeId: number; state: TradeState; detail?: string };

const short = (m: string) => `${m.slice(0, 4)}…${m.slice(-4)}`;

export class Engine {
  constructor(private d: Deps) {}
  private now(): Date { return this.d.now?.() ?? new Date(); }
  private fin(id: number, state: TradeState, detail?: string, patch: Parameters<Journal["updateTrade"]>[1] = {}): Outcome {
    this.d.journal.updateTrade(id, { state, ...(detail ? { error: detail } : {}), ...patch });
    this.d.journal.event("trade_state", { state, detail }, id);
    this.d.log.info("trade", { tradeId: id, state, detail });
    return { tradeId: id, state, ...(detail ? { detail } : {}) };
  }

  setKill(on: boolean, why: string): void { this.d.journal.setKilled(on, why); }

  async handleSignal(sig: Signal): Promise<Outcome> {
    const { cfg, journal, jupiter, signer, approver, log } = this.d;
    const side = sig.side;
    let pos: PositionRow | undefined;
    let params: { inputMint: string; outputMint: string; amount: bigint };
    let bad: string | undefined;
    if (side === "buy") {
      let amt = 0n;
      try { amt = sig.amountUsdc ? usdcToBase(sig.amountUsdc) : 0n; } catch { /* inválido */ }
      if (amt <= 0n) bad = "amountUsdc requerido y mayor que 0 en compras";
      params = { inputMint: USDC_MINT, outputMint: sig.mint, amount: amt };
    } else {
      pos = journal.openPosition(sig.mint);
      if (!pos) bad = "no hay posición abierta de ese token";
      params = { inputMint: sig.mint, outputMint: USDC_MINT, amount: pos ? BigInt(pos.amount) : 0n };
    }
    const { id, created } = journal.createTrade({ signalId: sig.id, side, source: sig.source, reason: sig.reason, inputMint: params.inputMint, outputMint: params.outputMint, inAmount: params.amount });
    if (!created) { log.info("señal duplicada ignorada", { tradeId: id }); return { tradeId: id, state: "DUPLICATE" }; }
    if (bad) return this.fin(id, "REJECTED_RISK", bad);

    if (side === "buy") {
      if (journal.isKilled()) return this.fin(id, "BLOCKED_KILL", "kill switch activo: compras pausadas");
      const last = journal.lastBuyTs(sig.mint);
      if (last && this.now().getTime() - last.getTime() < cfg.risk.entryCooldownMin * 60_000) return this.fin(id, "REJECTED_RISK", "enfriamiento entre compras del mismo token");
    }

    const taker = signer.address ?? cfg.dryRunTaker;
    const ctxBase = () => ({
      side, requested: params, taker, spentToday: journal.spentToday(), openPositions: journal.openPositions().length,
      killed: journal.isKilled(), now: this.now(), requireTransaction: !cfg.dryRun, heldMints: journal.openPositions().map((p) => p.mint),
    });

    let order: Order;
    try { order = await jupiter.order({ ...params, taker, excludeRouters: ONLY_METIS }); }
    catch (e) { return this.fin(id, "ERROR_ORDER", `no se pudo obtener la orden: ${(e as Error).message}`); }

    let verdict: Verdict = checkOrder(cfg, order, ctxBase());
    journal.updateTrade(id, { expected_out: order.outAmount, price_impact: order.priceImpact ?? null, slippage_bps: order.slippageBps ?? null, router: order.router, request_id: order.requestId });
    if (!verdict.ok) return this.fin(id, "REJECTED_RISK", verdict.reasons.join("; "));
    if (verdict.notes.length) journal.event("risk_notes", verdict.notes, id);

    const mode = side === "buy" ? cfg.mode : cfg.exitMode;
    if (mode === "APPROVAL") {
      journal.updateTrade(id, { state: "AWAITING_APPROVAL" });
      const decision = await approver.ask(this.summary(sig, params, order), cfg.approvalTimeoutS);
      journal.event("approval", { decision }, id);
      if (decision === "rejected") return this.fin(id, "REJECTED_USER", "rechazada por el usuario");
      if (decision === "timeout") return this.fin(id, "EXPIRED_APPROVAL", "sin respuesta: se descarta");
      // Tras aprobar se pide una orden NUEVA (la transacción anterior pudo envejecer) y se revalida todo.
      let fresh: Order;
      try { fresh = await jupiter.order({ ...params, taker, excludeRouters: ONLY_METIS }); }
      catch (e) { return this.fin(id, "ERROR_ORDER", `no se pudo refrescar la orden: ${(e as Error).message}`); }
      verdict = checkOrder(cfg, fresh, ctxBase());
      if (!verdict.ok) return this.fin(id, "REJECTED_RISK", `tras aprobar: ${verdict.reasons.join("; ")}`);
      const floor = (BigInt(order.outAmount) * BigInt(10_000 - cfg.risk.maxApprovalDriftBps)) / 10_000n;
      if (BigInt(fresh.outAmount) < floor) return this.fin(id, "ABORTED_PRICE_MOVED", "el precio empeoró más del tope permitido desde la aprobación");
      order = fresh;
      journal.updateTrade(id, { expected_out: order.outAmount, price_impact: order.priceImpact ?? null, slippage_bps: order.slippageBps ?? null, request_id: order.requestId });
    }

    if (cfg.dryRun) {
      journal.event("dry_run", { note: "simulado: no se firmó ni se envió nada", requestId: order.requestId }, id);
      return this.fin(id, "DRY_RUN_OK");
    }
    return this.executeLive(id, side, sig, order, pos);
  }

  private async executeLive(id: number, side: "buy" | "sell", sig: Signal, order: Order, pos?: PositionRow): Promise<Outcome> {
    const { journal, jupiter, signer, helius } = this.d;
    journal.updateTrade(id, { state: "SIGNING" });
    let signed: string;
    try { signed = await signer.sign(order.transaction!); }
    catch (e) { return this.fin(id, "FAILED", `firma rechazada o fallida (política de Privy / red): ${(e as Error).message}`); }

    journal.updateTrade(id, { state: "EXECUTING" }); // registrado ANTES de enviar: si el proceso muere, queda constancia
    let res;
    try { res = await jupiter.execute({ signedTransaction: signed, requestId: order.requestId }); }
    catch (e) {
      this.setKill(true, "resultado desconocido de /execute: conciliar manualmente");
      return this.fin(id, "UNKNOWN", `resultado desconocido (${(e as Error).message}); kill switch activado`);
    }
    if (res.signature) journal.updateTrade(id, { signature: res.signature });
    if (res.status !== "Success") return this.fin(id, "FAILED", `Jupiter /execute: código ${res.code ?? "n/d"} ${res.error ?? ""}`.trim());

    if (!res.totalInputAmount || !res.totalOutputAmount) {
      this.setKill(true, "ejecución exitosa sin montos: conciliar manualmente");
      return this.fin(id, "UNKNOWN", "Jupiter informó éxito sin montos; kill switch activado");
    }
    const actualIn = BigInt(res.totalInputAmount);
    const actualOut = BigInt(res.totalOutputAmount);
    const expected = BigInt(order.outAmount);
    const realSlip = expected > 0n ? Number(((expected - actualOut) * 10_000n) / expected) : null;
    const patch: Parameters<Journal["updateTrade"]>[1] = { actual_in: actualIn.toString(), actual_out: actualOut.toString(), real_slippage_bps: realSlip };

    if (side === "buy") {
      journal.addToPosition(sig.mint, actualOut, actualIn);
      patch.usdc_cost = actualIn.toString();
    } else if (pos) {
      const full = actualIn >= BigInt(pos.amount);
      const cost = full ? BigInt(pos.cost_usdc) : (BigInt(pos.cost_usdc) * actualIn) / BigInt(pos.amount);
      patch.usdc_cost = cost.toString();
      patch.usdc_proceeds = actualOut.toString();
      patch.pnl = (actualOut - cost).toString();
      if (full) journal.closePosition(pos.id); else journal.reducePosition(pos.id, actualIn);
    }
    const out = this.fin(id, "EXECUTED", undefined, patch);

    if (res.signature && helius) {
      const c = await helius.waitForConfirmation(res.signature);
      journal.event("confirmation", { signature: res.signature, status: c }, id);
      if (c !== "confirmed") this.d.log.warn("confirmación on-chain no verificada", { tradeId: id, status: c });
    }
    return out;
  }

  private summary(sig: Signal, p: { inputMint: string; outputMint: string; amount: bigint }, o: Order): string {
    const lines = [
      sig.side === "buy" ? `🟢 COMPRA ${baseToUsdc(p.amount)} USDC → ${short(p.outputMint)}` : `🔴 VENTA ${short(p.inputMint)} → USDC`,
      `Valor estimado recibido: ${o.outUsdValue != null ? `$${o.outUsdValue.toFixed(2)}` : "n/d"}`,
      `Impacto de precio: ${o.priceImpact ?? "n/d"} %  ·  Slippage máx.: ${o.slippageBps ?? "n/d"} bps  ·  Router: ${o.router}`,
      `Motivo: ${sig.reason}`,
      `Origen: ${sig.source}${this.d.cfg.dryRun ? "  ·  DRY_RUN (no se firmará)" : ""}`,
    ];
    return lines.join("\n");
  }

  /** Ciclo de salidas (TP/SL/trailing). Corre aunque las entradas estén en APPROVAL y aunque el kill switch esté activo. */
  async runExitCycle(): Promise<Outcome[]> {
    const { cfg, journal, jupiter, log } = this.d;
    const out: Outcome[] = [];
    for (const pos of journal.openPositions()) {
      try {
        const q = await jupiter.order({ inputMint: pos.mint, outputMint: USDC_MINT, amount: BigInt(pos.amount), excludeRouters: ONLY_METIS });
        const value = BigInt(q.outAmount);
        const peak = journal.updatePeak(pos.id, value);
        const kind = evaluateExit(cfg.exits, { cost: BigInt(pos.cost_usdc), peak, value });
        if (!kind) continue;
        log.info("salida disparada", { positionId: pos.id, kind });
        out.push(await this.handleSignal({ id: `exit:${pos.id}:${kind}:${Math.floor(this.now().getTime() / 60_000)}`, side: "sell", mint: pos.mint, reason: `salida automática: ${kind}`, source: "exit-monitor" }));
      } catch (e) {
        log.warn("ciclo de salida falló para una posición", { positionId: pos.id, err: (e as Error).message });
      }
    }
    return out;
  }
}
