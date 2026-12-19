const cad = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", currencyDisplay: "code" });
// Solo presentación: los cálculos viven en el servidor con Decimal exacto.
export function money(v: string | null | undefined): string {
  if (v === null || v === undefined || v === "") return "—";
  return cad.format(Number(v)).replace(/\s+/g, "\u0020");
}
export function signed(v: string | null | undefined): string {
  if (v === null || v === undefined) return "—";
  const n = Number(v);
  return (n > 0 ? "+" : n < 0 ? "−" : "") + money(String(Math.abs(n)));
}
export function pct(v: string | null | undefined, digits = 1): string {
  if (v === null || v === undefined) return "—";
  return `${Number(v).toFixed(digits)} %`;
}
export function ratioPct(v: string): string {
  return `${(Number(v) * 100).toFixed(1)} %`;
}
const dfmt = new Intl.DateTimeFormat("es-CA", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export function day(iso: string | null | undefined): string {
  if (!iso) return "sin fecha";
  return dfmt.format(new Date(iso + "T00:00:00Z"));
}
export const ACTION_TONE: Record<string, string> = {
  invest: "ok", invest_partial: "ok", reduce: "warn", hold: "neutral", wait_liquidity: "neutral", wait_data: "warn", wait_policy: "warn",
};
export const ACTION_MARK: Record<string, string> = {
  invest: "▲", invest_partial: "▲", reduce: "▼", hold: "■", wait_liquidity: "◔", wait_data: "◔", wait_policy: "◔",
};
const sfmt = new Intl.DateTimeFormat("es-CA", { day: "numeric", month: "short", timeZone: "UTC" });
export function short(iso: string): string {
  return sfmt.format(new Date(iso + "T00:00:00Z")).replace(".", "");
}
/** Lunes–domingo de la semana de una fecha (texto para el encabezado). */
export function weekRange(iso: string): string {
  const d = new Date(iso + "T00:00:00Z");
  const mon = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86400000);
  const sun = new Date(mon.getTime() + 6 * 86400000);
  const m = (x: Date) => sfmt.format(x).replace(".", "");
  const same = mon.getUTCMonth() === sun.getUTCMonth();
  return `${same ? mon.getUTCDate() : m(mon)}–${m(sun)} ${sun.getUTCFullYear()}`;
}
