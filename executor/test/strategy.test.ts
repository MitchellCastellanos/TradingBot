import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { SOL_MINT, USDC_MINT } from "../src/config/index.ts";
import { Engine } from "../src/engine.ts";
import { DryRunSigner } from "../src/execution/signer.ts";
import { Journal } from "../src/journal/index.ts";
import { runStrategyCycle } from "../src/strategy/runner.ts";
import { evaluateDip, priceFromQuote, signalId, type DipParams, type Sample } from "../src/strategy/signals.ts";
import { applyControl, buildStatus, readControl, writeStatus } from "../src/status.ts";
import { TAKER, makeCfg, makeOrder, nolog } from "./helpers.ts";

const P: DipParams = { lookbackH: 24, dipPct: 5, maxDropPct: 25, minSamples: 10, bounceBps: 20 };
const H = 3_600_000;
const NOW = Date.parse("2026-12-18T12:00:00Z");
/** n muestras, una cada 30 min, terminando en NOW, con los precios dados (el último es el actual). */
const series = (prices: number[]): Sample[] => prices.map((price, i) => ({ ts: NOW - (prices.length - 1 - i) * 0.5 * H, price }));

describe("evaluateDip (determinista)", () => {
  const flat = Array(14).fill(100);
  it("sin historial suficiente no opera", () => {
    const r = evaluateDip(series([100, 95, 96]), P, NOW);
    expect(r.action).toBe("none");
    expect(r.why).toMatch(/historial/);
  });
  it("sin descuento suficiente no opera", () => expect(evaluateDip(series([...flat, 98, 98.5]), P, NOW).action).toBe("none"));
  it("retroceso del 7 % con rebote → compra con explicación", () => {
    const r = evaluateDip(series([...flat, 94, 93, 93, 93.5, 93.8, 93.7]), P, NOW);
    expect(r.action).toBe("buy");
    expect(r.why).toMatch(/Retroceso técnico/);
    expect(r.metrics!.dropPct).toBeCloseTo(6.3, 0);
  });
  it("sigue cayendo (cuchillo cayendo) no opera", () => {
    const r = evaluateDip(series([...flat, 96, 95, 94.5, 94, 93.5, 93]), P, NOW);
    expect(r.action).toBe("none");
    expect(r.why).toMatch(/sigue cayendo|no rebota/);
  });
  it("desplome > máximo no opera", () => {
    const r = evaluateDip(series([...flat, 70, 60, 60, 60.2, 60.4, 60.5]), P, NOW);
    expect(r.action).toBe("none");
    expect(r.why).toMatch(/desplome/);
  });
  it("máximos fuera de la ventana de 24 h no cuentan", () => {
    const old: Sample[] = [{ ts: NOW - 30 * H, price: 200 }];
    const r = evaluateDip([...old, ...series([...flat, 99, 99, 99, 99, 99, 99.5])], P, NOW);
    expect(r.metrics!.high).toBe(100);
  });
  it("datos inválidos (NaN, ≤0) se ignoran", () => {
    const s = series([...flat, 94, 93, 93, 93.5, 93.8, 93.7]);
    s.push({ ts: NOW, price: NaN }, { ts: NOW, price: -1 });
    expect(evaluateDip(s, P, NOW).action).toBe("buy");
  });
  it("precio desde cotización y id por hora", () => {
    expect(priceFromQuote(10_000_000n, 50_000_000n, 9)).toBeCloseTo(200, 5); // 10 USDC → 0.05 SOL
    expect(priceFromQuote(10_000_000n, 0n, 9)).toBeNull();
    const a = signalId(SOL_MINT, new Date("2026-12-18T12:05:00Z")), b = signalId(SOL_MINT, new Date("2026-12-18T12:55:00Z")), c = signalId(SOL_MINT, new Date("2026-12-18T13:01:00Z"));
    expect(a).toBe(b); expect(a).not.toBe(c);
  });
});

function rig(env: Record<string, string> = {}, now = () => new Date(NOW)) {
  const cfg = makeCfg({ STRATEGY_ENABLED: "true", STRATEGY_MIN_SAMPLES: "10", MODE: "AUTO", ...env });
  const journal = new Journal(":memory:", now);
  const jupiter = { order: vi.fn(), execute: vi.fn() };
  const engine = new Engine({ cfg, journal, jupiter: jupiter as never, signer: new DryRunSigner(TAKER), approver: { ask: async () => "approved" }, log: nolog, now });
  return { cfg, journal, jupiter, engine, now };
}
/** Cotización de 10 USDC → tokens al precio dado (SOL, 9 decimales). */
const quoteAt = (price: number) => makeOrder({ amount: 10_000_000n, outAmount: String(Math.round((10 / price) * 1e9)), transaction: null, taker: null });

describe("runStrategyCycle", () => {
  it("siembra historial, detecta el retroceso y entrega UNA señal (DRY_RUN) con su razón", async () => {
    const r = rig();
    const j = r.journal;
    const base = NOW - 7 * H;
    const prices = [...Array(14).fill(100), 94, 93, 93, 93.5, 93.8];
    prices.forEach((p, i) => { (j as unknown as { db: { prepare: (s: string) => { run: (...a: unknown[]) => void } } }).db.prepare("INSERT INTO prices (mint, ts_ms, price) VALUES (?,?,?)").run(SOL_MINT, base + i * 0.4 * H, p); });
    const jup = { order: vi.fn(async () => quoteAt(93.7)) };
    const handle = vi.fn(async () => ({ tradeId: 1, state: "DRY_RUN_OK" as const }));
    const res = await runStrategyCycle({ cfg: r.cfg, journal: j, jupiter: jup, engine: { handleSignal: handle }, log: nolog, now: r.now });
    expect(res[0]!.eval!.action).toBe("buy");
    expect(handle).toHaveBeenCalledTimes(1);
    const sig = (handle.mock.calls[0] as unknown as [Record<string, string>])[0];
    expect(sig).toMatchObject({ side: "buy", mint: SOL_MINT, amountUsdc: "25.000000", source: "estrategia-retroceso" });
    expect(sig.reason).toMatch(/Retroceso técnico/);
    expect(jup.order).toHaveBeenCalledWith({ inputMint: USDC_MINT, outputMint: SOL_MINT, amount: 10_000_000n });
  });
  it("no repite compra si ya hay posición abierta", async () => {
    const r = rig();
    r.journal.addToPosition(SOL_MINT, 1n, 1n);
    const j = r.journal;
    const base = NOW - 7 * H;
    [...Array(14).fill(100), 94, 93, 93, 93.5, 93.8].forEach((p, i) => (j as unknown as { db: { prepare: (s: string) => { run: (...a: unknown[]) => void } } }).db.prepare("INSERT INTO prices (mint, ts_ms, price) VALUES (?,?,?)").run(SOL_MINT, base + i * 0.4 * H, p));
    const handle = vi.fn();
    await runStrategyCycle({ cfg: r.cfg, journal: j, jupiter: { order: async () => quoteAt(93.7) }, engine: { handleSignal: handle }, log: nolog, now: r.now });
    expect(handle).not.toHaveBeenCalled();
  });
  it("descarta muestras con impacto de precio alto y errores de red sin romper el ciclo", async () => {
    const r = rig();
    const bad = await runStrategyCycle({ cfg: r.cfg, journal: r.journal, jupiter: { order: async () => makeOrder({ priceImpact: -9, transaction: null }) }, engine: { handleSignal: vi.fn() }, log: nolog, now: r.now });
    expect(bad[0]!.skipped).toMatch(/impacto/);
    const down = await runStrategyCycle({ cfg: r.cfg, journal: r.journal, jupiter: { order: async () => { throw new Error("red caída"); } }, engine: { handleSignal: vi.fn() }, log: nolog, now: r.now });
    expect(down[0]!.skipped).toMatch(/no se pudo/);
    expect(r.journal.prices(SOL_MINT, 0)).toHaveLength(0);
  });
  it("un mint sin decimales conocidos se omite", async () => {
    const other = "OtherMint1111111111111111111111111111111111";
    const r = rig({ ALLOWED_MINTS: other });
    const res = await runStrategyCycle({ cfg: r.cfg, journal: r.journal, jupiter: { order: vi.fn() }, engine: { handleSignal: vi.fn() }, log: nolog, now: r.now });
    expect(res[0]!.skipped).toMatch(/decimales/);
  });
  it("la estrategia viene desactivada por defecto", () => expect(makeCfg().strategy.enabled).toBe(false));
});

describe("puente con la app (status.json / control.json)", () => {
  it("publica estado sin secretos y con permisos 0600", () => {
    const r = rig({ TELEGRAM_BOT_TOKEN: "123456:TOKEN-ABCDEF" });
    const st = buildStatus(r.cfg, r.journal, { id: "1", summary: "Comprar", since: "x", timeoutS: 30 }, new Date(NOW), "120.00");
    writeStatus(r.cfg, st);
    const f = path.join(r.cfg.dataDir, "status.json");
    const txt = fs.readFileSync(f, "utf8");
    expect(JSON.parse(txt)).toMatchObject({ live: false, killed: false, wallet_usdc: "120.00", limits: { per_trade_usdc: "25.000000" } });
    for (const bad of ["TOKEN-ABCDEF", "secret", "authorization", "wallet_id"]) expect(txt.toLowerCase()).not.toContain(bad.toLowerCase());
    if (process.platform !== "win32") expect(fs.statSync(f).mode & 0o777).toBe(0o600);
  });
  it("aplica una petición de pausa una sola vez e ignora archivos inválidos", () => {
    const r = rig();
    const set = vi.fn((on: boolean, why: string) => r.journal.setKilled(on, why));
    fs.mkdirSync(r.cfg.dataDir, { recursive: true });
    expect(applyControl(r.cfg.dataDir, r.journal, set)).toBe(false); // sin archivo
    fs.writeFileSync(path.join(r.cfg.dataDir, "control.json"), "{no es json");
    expect(readControl(r.cfg.dataDir)).toBeNull();
    fs.writeFileSync(path.join(r.cfg.dataDir, "control.json"), JSON.stringify({ killed: "sí", ts: "1" }));
    expect(readControl(r.cfg.dataDir)).toBeNull();
    fs.writeFileSync(path.join(r.cfg.dataDir, "control.json"), JSON.stringify({ killed: true, ts: "t1" }));
    expect(applyControl(r.cfg.dataDir, r.journal, set)).toBe(true);
    expect(r.journal.isKilled()).toBe(true);
    expect(applyControl(r.cfg.dataDir, r.journal, set)).toBe(false); // misma petición: no se reaplica
    expect(set).toHaveBeenCalledTimes(1);
  });
});
