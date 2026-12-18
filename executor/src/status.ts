/**
 * Puente con la app (archivos locales, sin puertos): el ejecutor publica `status.json` (solo lectura para la app)
 * y lee `control.json` (la app pide pausar/reanudar compras). Nada de esto contiene claves ni identificadores
 * de billetera. Escritura atómica, modo 0600.
 */
import fs from "node:fs";
import path from "node:path";
import { baseToUsdc, type Config } from "./config/index.ts";
import type { Journal } from "./journal/index.ts";

export type Pending = { id: string; summary: string; since: string; timeoutS: number } | null;

export function buildStatus(cfg: Config, journal: Journal, pending: Pending, now: Date, walletUsdc: string | null): Record<string, unknown> {
  const L = cfg.risk;
  return {
    version: 1,
    updated: now.toISOString(),
    live: !cfg.dryRun,
    mode: cfg.mode,
    exit_mode: cfg.exitMode,
    killed: journal.isKilled(),
    strategy_enabled: cfg.strategy.enabled,
    wallet_usdc: walletUsdc,
    limits: {
      per_trade_usdc: baseToUsdc(L.maxTradeUsdc), per_day_usdc: baseToUsdc(L.maxDailyUsdc), max_positions: L.maxOpenPositions,
      spent_today_usdc: baseToUsdc(journal.spentToday()), open_positions: journal.openPositions().length,
      price_impact_pct: String(L.maxPriceImpactPct), slippage_bps: L.maxSlippageBps,
      take_profit_pct: String(cfg.exits.takeProfitPct), stop_loss_pct: String(cfg.exits.stopLossPct), trail_pct: String(cfg.exits.trailPct),
    },
    pending: pending ? { id: pending.id, summary: pending.summary, since: pending.since, timeout_s: pending.timeoutS } : null,
    recent: journal.trades(10).map((t) => ({ id: t.id, ts: t.ts, side: t.side, state: t.state, source: t.source, reason: t.reason, pnl: t.pnl === null ? null : baseToUsdc(BigInt(t.pnl)) })),
  };
}

export function writeStatus(cfg: Config, status: Record<string, unknown>): void {
  fs.mkdirSync(cfg.dataDir, { recursive: true, mode: 0o700 });
  const file = path.join(cfg.dataDir, "status.json");
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(status), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** Lee la petición de la app. Solo se acepta {"killed": boolean, "ts": string}; todo lo demás se ignora. */
export function readControl(dataDir: string): { killed: boolean; ts: string } | null {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dataDir, "control.json"), "utf8")) as unknown;
    if (raw && typeof raw === "object" && typeof (raw as { killed?: unknown }).killed === "boolean" && typeof (raw as { ts?: unknown }).ts === "string") {
      return { killed: (raw as { killed: boolean }).killed, ts: (raw as { ts: string }).ts };
    }
  } catch { /* sin archivo o inválido */ }
  return null;
}

/** Aplica una petición nueva (por ts) una sola vez. Devuelve true si cambió el estado. */
export function applyControl(dataDir: string, journal: Journal, setKill: (on: boolean, why: string) => void): boolean {
  const c = readControl(dataDir);
  if (!c) return false;
  if (journal.getKv("control_ts") === c.ts) return false;
  journal.setKv("control_ts", c.ts);
  if (journal.isKilled() === c.killed) return false;
  setKill(c.killed, "petición desde la app");
  return true;
}
