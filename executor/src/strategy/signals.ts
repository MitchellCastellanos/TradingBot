/**
 * Estrategia determinista "retroceso con rebote" (sin IA, sin red): puro cálculo sobre muestras de precio.
 * Idea didáctica: comprar solo cuando el precio ya bajó una cantidad razonable desde su máximo reciente
 * (descuento), NO se está desplomando (caída máxima) y ya dejó de caer (rebote mínimo). Si algo no se
 * puede evaluar (pocas muestras, datos raros) la respuesta es "no hacer nada".
 */
export type Sample = { ts: number; price: number };
export type DipParams = { lookbackH: number; dipPct: number; maxDropPct: number; minSamples: number; bounceBps: number };
export type DipEval = {
  action: "buy" | "none";
  why: string; // explicación en español, apta para mostrar al usuario
  metrics?: { current: number; high: number; dropPct: number; recentLow: number; reboundPct: number; samples: number };
};

export function evaluateDip(samples: Sample[], p: DipParams, nowMs: number): DipEval {
  const from = nowMs - p.lookbackH * 3_600_000;
  const w = samples.filter((s) => s.ts >= from && s.ts <= nowMs && Number.isFinite(s.price) && s.price > 0).sort((a, b) => a.ts - b.ts);
  if (w.length < p.minSamples) return { action: "none", why: `Aún no hay historial suficiente (${w.length} de ${p.minSamples} muestras): no se opera a ciegas.` };
  const cur = w[w.length - 1]!.price;
  const high = Math.max(...w.map((s) => s.price));
  const dropPct = ((high - cur) / high) * 100;
  const recent = w.slice(-6).map((s) => s.price);
  const recentLow = Math.min(...recent);
  const reboundPct = ((cur - recentLow) / recentLow) * 100;
  const metrics = { current: cur, high, dropPct, recentLow, reboundPct, samples: w.length };
  if (dropPct < p.dipPct) return { action: "none", why: `El precio está ${dropPct.toFixed(1)} % bajo su máximo de ${p.lookbackH} h; se espera un descuento de al menos ${p.dipPct} %.`, metrics };
  if (dropPct > p.maxDropPct) return { action: "none", why: `La caída (${dropPct.toFixed(1)} %) supera el máximo de ${p.maxDropPct} %: parece un desplome, no un retroceso. No se compra.`, metrics };
  if (reboundPct * 100 < p.bounceBps) return { action: "none", why: `El precio sigue cayendo o no rebota (+${reboundPct.toFixed(2)} % sobre su mínimo reciente; se pide ≥ ${(p.bounceBps / 100).toFixed(2)} %). Se espera confirmación.`, metrics };
  return {
    action: "buy",
    why: `Retroceso técnico: el precio bajó ${dropPct.toFixed(1)} % desde su máximo de ${p.lookbackH} h (dentro de ${p.dipPct}–${p.maxDropPct} %) y rebota +${reboundPct.toFixed(2)} % sobre su mínimo reciente.`,
    metrics,
  };
}

/** Precio en USDC por token entero, a partir de una cotización (sin tomador) de USDC→token. */
export function priceFromQuote(usdcIn: bigint, tokenOut: bigint, decimals: number): number | null {
  if (usdcIn <= 0n || tokenOut <= 0n) return null;
  const price = (Number(usdcIn) / 1e6) / (Number(tokenOut) / 10 ** decimals);
  return Number.isFinite(price) && price > 0 ? price : null;
}

/** Id idempotente: a lo sumo una señal por token y por hora UTC. */
export function signalId(mint: string, now: Date): string {
  return `dip-${mint.slice(0, 6)}-${now.toISOString().slice(0, 13)}`;
}
