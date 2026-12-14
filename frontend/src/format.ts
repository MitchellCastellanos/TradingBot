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
const dfmt = new Intl.DateTimeFormat("en-CA", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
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
