import { useState } from "react";
import { money, short } from "./format";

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

const RANGES = [["1S", 7], ["1M", 30], ["3M", 90], ["1A", 365]] as const;
const nf0 = new Intl.NumberFormat("en-CA", { maximumFractionDigits: 0 });

function niceStep(raw: number): number {
  const pow = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow;
}

/** Línea de evolución con ejes, cuadrícula y filtros de periodo. Solo dibuja con ≥2 puntos reales; si no, lo dice. */
export function LineChart({ points }: { points: { date: string; total: number }[] }) {
  const [range, setRange] = useState<number>(30);
  if (points.length < 2) {
    return <p className="muted empty-chart">La gráfica se dibuja sola: cada revisión semanal guarda un punto. Aún hay {points.length}.</p>;
  }
  const lastDate = points[points.length - 1]!.date;
  const cut = new Date(Date.parse(lastDate + "T00:00:00Z") - range * 86400000).toISOString().slice(0, 10);
  const inRange = points.filter((p) => p.date >= cut);
  const pts = inRange.length >= 2 ? inRange : points;
  const W = 360, H = 190, L = 42, R = 14, T = 14, B = 26;
  const vals = pts.map((p) => p.total);
  const rawLo = Math.min(...vals), rawHi = Math.max(...vals);
  const step = niceStep(((rawHi - rawLo) || rawHi * 0.04 || 1) / 3);
  const lo = Math.floor((rawLo - step * 0.25) / step) * step, hi = Math.ceil((rawHi + step * 0.25) / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + 1e-9; v += step) ticks.push(v);
  const t0 = Date.parse(pts[0]!.date + "T00:00:00Z"), t1 = Date.parse(pts[pts.length - 1]!.date + "T00:00:00Z");
  const X = (d: string) => L + (t1 === t0 ? 0 : ((Date.parse(d + "T00:00:00Z") - t0) / (t1 - t0)) * (W - L - R));
  const Y = (v: number) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B);
  const xs = pts.map((p) => X(p.date)), ys = pts.map((p) => Y(p.total));
  const line = xs.map((x, i) => `${i ? "L" : "M"}${x.toFixed(1)},${ys[i]!.toFixed(1)}`).join(" ");
  const area = `${line} L${xs[xs.length - 1]!.toFixed(1)},${H - B} L${xs[0]!.toFixed(1)},${H - B} Z`;
  const first = pts[0]!, last = pts[pts.length - 1]!;
  const chg = first.total ? ((last.total - first.total) / first.total) * 100 : 0;
  const lx = xs[xs.length - 1]!, ly = ys[ys.length - 1]!;
  const below = ly - 46 < 0;
  const bx = Math.min(lx - 56, W - R - 112), by = below ? ly + 10 : ly - 46;
  const mid = pts.length >= 3 ? pts[Math.floor(pts.length / 2)]! : null;
  return (
    <>
      <div className="pills" role="group" aria-label="Periodo de la gráfica">
        {RANGES.map(([l, d]) => <button key={l} type="button" className="pill" aria-pressed={range === d} onClick={() => setRange(d)}>{l}</button>)}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="linechart" role="img"
        aria-label={`Patrimonio de ${first.date} a ${last.date}: de ${money(String(first.total))} a ${money(String(last.total))}`}>
        <defs><linearGradient id="lg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--accent)" stopOpacity=".28" /><stop offset="1" stopColor="var(--accent)" stopOpacity="0" /></linearGradient></defs>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} stroke="var(--track)" strokeWidth="1" />
            <text x={L - 6} y={Y(v) + 3.5} textAnchor="end" className="ax">{nf0.format(v)}</text>
          </g>
        ))}
        <path d={area} fill="url(#lg)" />
        <path d={line} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={lx} cy={ly} r="4.5" fill="#fff" stroke="var(--accent)" strokeWidth="2.5" />
        <text x={L} y={H - 7} textAnchor="start" className="ax">{short(first.date)}</text>
        {mid && <text x={X(mid.date)} y={H - 7} textAnchor="middle" className="ax">{short(mid.date)}</text>}
        <text x={W - R} y={H - 7} textAnchor="end" className="ax">{short(last.date)}</text>
        <g>
          <rect x={bx} y={by} width="112" height="36" rx="8" fill="#fff" stroke="var(--border)" />
          <text x={bx + 8} y={by + 15} className="tip-v">{money(String(last.total))}</text>
          <text x={bx + 8} y={by + 29} className={`tip-d ${chg >= 0 ? "pos" : "neg"}`}>{chg >= 0 ? "+" : "−"}{Math.abs(chg).toFixed(1)} % en el periodo</text>
        </g>
      </svg>
    </>
  );
}

/** Mini gráfica de tendencia (decorativa: el valor y el cambio van en texto al lado). */
export function Spark({ values, tone = "ok" }: { values: number[]; tone?: "ok" | "bad" | "accent" }) {
  if (values.length < 2) return null;
  const W = 120, H = 40, P = 3;
  const lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1;
  const d = values.map((v, i) => `${i ? "L" : "M"}${(P + (i / (values.length - 1)) * (W - 2 * P)).toFixed(1)},${(H - P - ((v - lo) / span) * (H - 2 * P)).toFixed(1)}`).join(" ");
  return <svg viewBox={`0 0 ${W} ${H}`} className={`spark ${tone}`} aria-hidden="true" preserveAspectRatio="none"><path d={d} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" /></svg>;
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
