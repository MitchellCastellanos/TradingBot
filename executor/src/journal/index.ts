/** Journal auditable en SQLite local (node:sqlite). Cada evento y operación queda registrado; nunca va a Git. */
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { TradeState } from "../strategy/types.ts";

export type TradeRow = {
  id: number; ts: string; signal_id: string; side: string; source: string; reason: string; input_mint: string; output_mint: string;
  in_amount: string; expected_out: string | null; price_impact: number | null; slippage_bps: number | null; router: string | null;
  request_id: string | null; state: TradeState; signature: string | null; actual_in: string | null; actual_out: string | null;
  real_slippage_bps: number | null; usdc_cost: string | null; usdc_proceeds: string | null; pnl: string | null; error: string | null; updated: string;
};
export type PositionRow = { id: number; mint: string; amount: string; cost_usdc: string; peak_value_usdc: string; opened_ts: string; state: "open" | "closed" };

const SCHEMA = `
CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, ts TEXT NOT NULL, kind TEXT NOT NULL, trade_id INTEGER, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS trades (
  id INTEGER PRIMARY KEY, ts TEXT NOT NULL, signal_id TEXT NOT NULL UNIQUE, side TEXT NOT NULL, source TEXT NOT NULL, reason TEXT NOT NULL,
  input_mint TEXT NOT NULL, output_mint TEXT NOT NULL, in_amount TEXT NOT NULL, expected_out TEXT, price_impact REAL, slippage_bps REAL, router TEXT,
  request_id TEXT, state TEXT NOT NULL, signature TEXT, actual_in TEXT, actual_out TEXT, real_slippage_bps REAL, usdc_cost TEXT, usdc_proceeds TEXT,
  pnl TEXT, error TEXT, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS positions (id INTEGER PRIMARY KEY, mint TEXT NOT NULL, amount TEXT NOT NULL, cost_usdc TEXT NOT NULL,
  peak_value_usdc TEXT NOT NULL, opened_ts TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'open');
CREATE UNIQUE INDEX IF NOT EXISTS one_open_position_per_mint ON positions(mint) WHERE state='open';
CREATE TABLE IF NOT EXISTS prices (id INTEGER PRIMARY KEY, mint TEXT NOT NULL, ts_ms INTEGER NOT NULL, price REAL NOT NULL);
CREATE INDEX IF NOT EXISTS prices_mint_ts ON prices(mint, ts_ms);
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;
const COUNTED_FOR_SPEND = ["SIGNING", "EXECUTING", "EXECUTED", "UNKNOWN"];

export class Journal {
  private db: DatabaseSync;
  constructor(file: string, private now: () => Date = () => new Date()) {
    if (file !== ":memory:") {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    }
    this.db = new DatabaseSync(file);
    if (file !== ":memory:" && process.platform !== "win32") fs.chmodSync(file, 0o600);
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;");
    this.db.exec(SCHEMA);
  }
  close(): void { this.db.close(); }
  private ts(): string { return this.now().toISOString(); }

  addPrice(mint: string, price: number): void {
    this.db.prepare("INSERT INTO prices (mint, ts_ms, price) VALUES (?,?,?)").run(mint, this.now().getTime(), price);
  }
  prices(mint: string, sinceMs: number): { ts: number; price: number }[] {
    return (this.db.prepare("SELECT ts_ms, price FROM prices WHERE mint=? AND ts_ms>=? ORDER BY ts_ms").all(mint, sinceMs) as { ts_ms: number; price: number }[]).map((r) => ({ ts: r.ts_ms, price: r.price }));
  }
  prunePrices(olderThanMs: number): void { this.db.prepare("DELETE FROM prices WHERE ts_ms<?").run(olderThanMs); }

  event(kind: string, data: unknown, tradeId?: number): void {
    this.db.prepare("INSERT INTO events (ts, kind, trade_id, data) VALUES (?,?,?,?)").run(this.ts(), kind, tradeId ?? null, JSON.stringify(data ?? null));
  }
  events(limit = 50): { ts: string; kind: string; trade_id: number | null; data: string }[] {
    return this.db.prepare("SELECT ts, kind, trade_id, data FROM events ORDER BY id DESC LIMIT ?").all(limit) as never;
  }

  /** Idempotente por signal_id: devuelve `created:false` si la señal ya existía. */
  createTrade(t: { signalId: string; side: string; source: string; reason: string; inputMint: string; outputMint: string; inAmount: bigint }): { id: number; created: boolean } {
    const found = this.db.prepare("SELECT id FROM trades WHERE signal_id=?").get(t.signalId) as { id: number } | undefined;
    if (found) return { id: found.id, created: false };
    const r = this.db.prepare(
      "INSERT INTO trades (ts, signal_id, side, source, reason, input_mint, output_mint, in_amount, state, updated) VALUES (?,?,?,?,?,?,?,?,?,?)",
    ).run(this.ts(), t.signalId, t.side, t.source, t.reason, t.inputMint, t.outputMint, t.inAmount.toString(), "NEW", this.ts());
    return { id: Number(r.lastInsertRowid), created: true };
  }
  updateTrade(id: number, patch: Partial<Omit<TradeRow, "id" | "ts" | "signal_id">>): void {
    const keys = Object.keys(patch);
    if (!keys.length) return;
    const sets = keys.map((k) => `${k}=?`).join(", ");
    this.db.prepare(`UPDATE trades SET ${sets}, updated=? WHERE id=?`).run(...(Object.values(patch) as (string | number | null)[]), this.ts(), id);
  }
  trade(id: number): TradeRow { return this.db.prepare("SELECT * FROM trades WHERE id=?").get(id) as TradeRow; }
  trades(limit = 20): TradeRow[] { return this.db.prepare("SELECT * FROM trades ORDER BY id DESC LIMIT ?").all(limit) as TradeRow[]; }

  /** Gasto en USDC de compras de hoy (UTC) que ya comprometieron fondos. No cuenta simulaciones ni rechazos. */
  spentToday(): bigint {
    const day = this.ts().slice(0, 10);
    const q = `SELECT in_amount FROM trades WHERE side='buy' AND substr(ts,1,10)=? AND state IN (${COUNTED_FOR_SPEND.map(() => "?").join(",")})`;
    return (this.db.prepare(q).all(day, ...COUNTED_FOR_SPEND) as { in_amount: string }[]).reduce((a, r) => a + BigInt(r.in_amount), 0n);
  }
  lastBuyTs(mint: string): Date | null {
    const r = this.db.prepare(`SELECT ts FROM trades WHERE side='buy' AND output_mint=? AND state IN ('EXECUTED','EXECUTING','SIGNING','UNKNOWN') ORDER BY id DESC LIMIT 1`).get(mint) as { ts: string } | undefined;
    return r ? new Date(r.ts) : null;
  }

  openPositions(): PositionRow[] { return this.db.prepare("SELECT * FROM positions WHERE state='open' ORDER BY id").all() as PositionRow[]; }
  openPosition(mint: string): PositionRow | undefined { return this.db.prepare("SELECT * FROM positions WHERE state='open' AND mint=?").get(mint) as PositionRow | undefined; }
  addToPosition(mint: string, amount: bigint, costUsdc: bigint): PositionRow {
    const cur = this.openPosition(mint);
    if (cur) {
      const cost = BigInt(cur.cost_usdc) + costUsdc;
      this.db.prepare("UPDATE positions SET amount=?, cost_usdc=?, peak_value_usdc=? WHERE id=?").run((BigInt(cur.amount) + amount).toString(), cost.toString(), (BigInt(cur.peak_value_usdc) > cost ? cur.peak_value_usdc : cost.toString()), cur.id);
    } else {
      this.db.prepare("INSERT INTO positions (mint, amount, cost_usdc, peak_value_usdc, opened_ts) VALUES (?,?,?,?,?)").run(mint, amount.toString(), costUsdc.toString(), costUsdc.toString(), this.ts());
    }
    return this.openPosition(mint)!;
  }
  updatePeak(id: number, value: bigint): bigint {
    const cur = this.db.prepare("SELECT peak_value_usdc FROM positions WHERE id=?").get(id) as { peak_value_usdc: string } | undefined;
    const peak = cur ? BigInt(cur.peak_value_usdc) : 0n;
    if (value > peak) { this.db.prepare("UPDATE positions SET peak_value_usdc=? WHERE id=?").run(value.toString(), id); return value; }
    return peak;
  }
  /** Venta parcial: descuenta unidades y la parte proporcional del costo. */
  reducePosition(id: number, soldAmount: bigint): void {
    const p = this.db.prepare("SELECT amount, cost_usdc FROM positions WHERE id=?").get(id) as { amount: string; cost_usdc: string };
    const amount = BigInt(p.amount);
    const left = amount - soldAmount;
    const cost = (BigInt(p.cost_usdc) * left) / amount;
    this.db.prepare("UPDATE positions SET amount=?, cost_usdc=? WHERE id=?").run(left.toString(), cost.toString(), id);
  }
  closePosition(id: number): void { this.db.prepare("UPDATE positions SET state='closed' WHERE id=?").run(id); }

  getKv(key: string): string | undefined { return (this.db.prepare("SELECT value FROM kv WHERE key=?").get(key) as { value: string } | undefined)?.value; }
  setKv(key: string, value: string): void { this.db.prepare("INSERT INTO kv (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(key, value); }
  isKilled(): boolean { return this.getKv("kill") === "1"; }
  setKilled(on: boolean, why: string): void { this.setKv("kill", on ? "1" : "0"); this.event(on ? "kill_on" : "kill_off", { why }); }
}
