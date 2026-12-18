/** Reglas de riesgo locales (puras y deterministas). Todo lo que no se pueda validar se RECHAZA. */
import { USDC_MINT, type Config } from "../config/index.ts";
import type { Order } from "../execution/jupiter.ts";

export type RiskCtx = {
  side: "buy" | "sell";
  requested: { inputMint: string; outputMint: string; amount: bigint };
  taker: string | undefined;
  spentToday: bigint;
  openPositions: number;
  killed: boolean;
  now: Date;
  requireTransaction: boolean;
  heldMints?: string[];
};
export type Verdict = { ok: true; notes: string[] } | { ok: false; reasons: string[] };

export function checkOrder(cfg: Config, order: Order, ctx: RiskCtx): Verdict {
  const r: string[] = [];
  const notes: string[] = [];
  const { risk } = cfg;
  const q = ctx.requested;

  if (order.inputMint !== q.inputMint || order.outputMint !== q.outputMint) r.push("la orden devuelta no coincide con los mints pedidos");
  if (order.inAmount !== q.amount.toString()) r.push("la orden devuelta no coincide con el monto pedido");
  if (ctx.taker && order.taker && order.taker !== ctx.taker) r.push("el taker de la orden no es la wallet operativa");
  if (order.router !== "metis") r.push(`router no permitido: ${order.router} (solo metis, para que aplique la lista de programas)`);

  if (ctx.side === "buy") {
    if (ctx.killed) r.push("kill switch activo: compras pausadas");
    if (q.inputMint !== USDC_MINT) r.push("las compras deben pagarse en USDC");
    if (!risk.allowedMints.includes(q.outputMint)) r.push("token fuera de la lista permitida (ALLOWED_MINTS)");
    if (q.amount > risk.maxTradeUsdc) r.push("excede el máximo por operación");
    if (ctx.spentToday + q.amount > risk.maxDailyUsdc) r.push("excede el máximo diario");
    if (ctx.openPositions >= risk.maxOpenPositions && !ctx.heldMints?.includes(q.outputMint)) r.push("máximo de posiciones abiertas alcanzado");
  } else {
    if (q.outputMint !== USDC_MINT) r.push("las ventas deben cobrarse en USDC");
    if (!ctx.heldMints?.includes(q.inputMint)) r.push("no hay posición abierta de ese token");
  }

  if (order.priceImpact === undefined) r.push("la orden no informa priceImpact: no se puede validar");
  else if (Math.abs(order.priceImpact) > risk.maxPriceImpactPct) r.push("priceImpact supera el límite");
  if (order.slippageBps === undefined) r.push("la orden no informa slippageBps: no se puede validar");
  else if (order.slippageBps > risk.maxSlippageBps) r.push("slippage supera el límite");

  if (order.expireAt) {
    const t = Date.parse(order.expireAt);
    if (Number.isFinite(t) && t <= ctx.now.getTime()) r.push("la cotización ya expiró");
  }
  if (!order.transaction) {
    const why = `sin transacción (router ${order.router}, código ${order.errorCode ?? "n/d"})`;
    if (ctx.requireTransaction) r.push(why);
    else notes.push(`${why}: solo cotización (DRY_RUN)`);
  }
  return r.length ? { ok: false, reasons: r } : { ok: true, notes };
}
