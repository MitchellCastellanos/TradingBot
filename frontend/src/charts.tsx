import { money } from "./format";

export type Slice = { label: string; value: number; color: string };

/** Anillo de distribución. Accesible: <title>/<desc> y la leyenda textual la dan el valor y el %. */
export function Donut({ slices, center, sub }: { slices: Slice[]; center: string; sub: string }) {
  const total = slices.reduce((a, s) => a + s.value, 0) || 1;
  const R = 52, C = 2 * Math.PI * R;
  let off = 0;
  return (
    <svg viewBox="0 0 140 140" className="donut" role="img" aria-label={"Distribución: " + slices.map((s) => `${s.label} ${((s.value / total) * 100).toFixed(0)} %`).join(", ")}>
      <circle cx="70" cy="70" r={R} fill="none" stroke="var(--track)" strokeWidth="18" />
      {slices.map((s) => {
        const len = (s.value / total) * C;
        const el = <circle key={s.label} cx="70" cy="70" r={R} fill="none" stroke={s.color} strokeWidth="18"
          strokeDasharray={`${Math.max(len - 1.5, 0)} ${C - Math.max(len - 1.5, 0)}`} strokeDashoffset={-off} transform="rotate(-90 70 70)" />;
        off += len;
        return el;
      })}
      <text x="70" y="66" textAnchor="middle" className="donut-c">{center}</text>
      <text x="70" y="84" textAnchor="middle" className="donut-s">{sub}</text>
    </svg>
  );
}

/** Línea de evolución con área. Solo dibuja con ≥2 puntos reales; si no, lo dice. */
export function LineChart({ points }: { points: { date: string; total: number }[] }) {
  if (points.length < 2) {
    return <p className="muted empty-chart">La gráfica se dibuja sola: cada revisión semanal guarda un punto. Aún hay {points.length}.</p>;
  }
  const W = 360, H = 150, P = 8;
  const xs = points.map((_, i) => P + (i / (points.length - 1)) * (W - 2 * P));
  const vals = points.map((p) => p.total);
  // Eje desde 0 relativo: una variación pequeña no se ve como un salto enorme.
  const lo = Math.min(...vals) * 0.97, hi = Math.max(...vals) * 1.01, span = hi - lo || 1;
  const ys = vals.map((v) => H - P - ((v - lo) / span) * (H - 2 * P - 14) - 8);
  const line = xs.map((x, i) => `${i ? "L" : "M"}${x.toFixed(1)},${ys[i]!.toFixed(1)}`).join(" ");
  const area = `${line} L${xs[xs.length - 1]!.toFixed(1)},${H - P} L${xs[0]!.toFixed(1)},${H - P} Z`;
  const first = points[0]!, last = points[points.length - 1]!;
  return (
    <>
    <svg viewBox={`0 0 ${W} ${H}`} className="linechart" role="img"
      aria-label={`Patrimonio de ${first.date} a ${last.date}: de ${money(String(first.total))} a ${money(String(last.total))}`}>
      <defs><linearGradient id="lg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--accent)" stopOpacity=".28" /><stop offset="1" stopColor="var(--accent)" stopOpacity="0" /></linearGradient></defs>
      <path d={area} fill="url(#lg)" />
      <path d={line} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={xs[xs.length - 1]} cy={ys[ys.length - 1]} r="4.5" fill="#fff" stroke="var(--accent)" strokeWidth="2.5" />
    </svg>
    <p className="axis"><span>{first.date} · {money(String(first.total))}</span><span>{last.date} · {money(String(last.total))}</span></p>
    </>
  );
}

/** Barra de progreso con valor accesible. */
export function Bar({ value, max, label, tone = "primary" }: { value: number; max: number; label: string; tone?: "primary" | "ok" | "warn" | "bad" }) {
  const pct = Math.min(100, Math.max(0, max ? (value / max) * 100 : 0));
  return (
    <div className={`bar ${tone}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(value, max)}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Anillo de medidor (saldo operativo, cuenta regresiva). */
export function Ring({ fraction, children, tone = "ok" }: { fraction: number; children: React.ReactNode; tone?: "ok" | "warn" | "bad" }) {
  const R = 40, C = 2 * Math.PI * R, f = Math.min(1, Math.max(0, fraction));
  return (
    <div className={`ring ${tone}`}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r={R} fill="none" stroke="var(--track)" strokeWidth="9" />
        <circle cx="50" cy="50" r={R} fill="none" stroke="currentColor" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${f * C} ${C}`} transform="rotate(-90 50 50)" />
      </svg>
      <div className="ring-in">{children}</div>
    </div>
  );
}
