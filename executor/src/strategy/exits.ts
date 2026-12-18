/** Reglas de salida: take profit, stop loss y trailing stop. Puras: reciben valor actual y devuelven el disparador. */
import type { Config } from "../config/index.ts";

export type ExitKind = "take_profit" | "stop_loss" | "trailing_stop";

export function evaluateExit(cfg: Config["exits"], p: { cost: bigint; peak: bigint; value: bigint }): ExitKind | null {
  if (p.cost <= 0n) return null;
  const bps = (pct: number) => BigInt(Math.round(pct * 100));
  const ten = 10_000n;
  if (p.value * ten <= p.cost * (ten - bps(cfg.stopLossPct))) return "stop_loss";
  if (p.value * ten >= p.cost * (ten + bps(cfg.takeProfitPct))) return "take_profit";
  // El trailing solo se arma cuando el pico superó el umbral de activación.
  if (p.peak * ten >= p.cost * (ten + bps(cfg.trailActivatePct)) && p.value * ten <= p.peak * (ten - bps(cfg.trailPct))) return "trailing_stop";
  return null;
}
