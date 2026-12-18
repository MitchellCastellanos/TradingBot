/** Ciclo de la estrategia: muestrea precios (cotización sin tomador), evalúa y entrega la señal al motor. */
import { USDC_MINT, baseToUsdc, usdcToBase, type Config } from "../config/index.ts";
import type { Engine, Outcome } from "../engine.ts";
import type { JupiterClient } from "../execution/jupiter.ts";
import type { Journal } from "../journal/index.ts";
import type { Logger } from "../log.ts";
import { evaluateDip, priceFromQuote, signalId, type DipEval } from "./signals.ts";

const SAMPLE_USDC = usdcToBase("10");
const KEEP_MS = 7 * 24 * 3_600_000;

export type CycleResult = { mint: string; eval?: DipEval; skipped?: string; outcome?: Outcome };

export async function runStrategyCycle(d: {
  cfg: Config; journal: Journal; jupiter: Pick<JupiterClient, "order">; engine: Pick<Engine, "handleSignal">; log: Logger; now?: () => Date;
}): Promise<CycleResult[]> {
  const { cfg, journal, jupiter, engine, log } = d;
  const now = d.now?.() ?? new Date();
  const out: CycleResult[] = [];
  for (const mint of cfg.risk.allowedMints) {
    const dec = cfg.strategy.decimals[mint];
    if (dec === undefined) { out.push({ mint, skipped: "sin decimales conocidos (TOKEN_DECIMALS)" }); continue; }
    try {
      const q = await jupiter.order({ inputMint: USDC_MINT, outputMint: mint, amount: SAMPLE_USDC });
      if (Math.abs(q.priceImpact ?? 99) > cfg.risk.maxPriceImpactPct) { out.push({ mint, skipped: "cotización con impacto de precio alto: muestra descartada" }); continue; }
      const price = priceFromQuote(SAMPLE_USDC, BigInt(q.outAmount), dec);
      if (price === null) { out.push({ mint, skipped: "cotización inválida" }); continue; }
      journal.addPrice(mint, price);
    } catch (e) {
      log.warn("muestra de precio falló", { err: (e as Error).message });
      out.push({ mint, skipped: "no se pudo obtener precio" });
      continue;
    }
    const s = cfg.strategy;
    const ev = evaluateDip(journal.prices(mint, now.getTime() - s.lookbackH * 3_600_000), s, now.getTime());
    const res: CycleResult = { mint, eval: ev };
    if (ev.action === "buy" && !journal.openPosition(mint)) {
      journal.event("strategy_signal", { mint, ...ev.metrics });
      res.outcome = await engine.handleSignal({ id: signalId(mint, now), side: "buy", mint, amountUsdc: baseToUsdc(s.amountUsdc), reason: ev.why, source: "estrategia-retroceso" });
    }
    out.push(res);
  }
  journal.prunePrices(now.getTime() - KEEP_MS);
  return out;
}
