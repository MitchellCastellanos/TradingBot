import { useCallback, useEffect, useState } from "react";
import { api, sp, type J, type Space } from "../api";
import { Bar, Donut, LineChart, Spark, type Slice } from "../charts";
import { LimitsCard, RequestCard } from "../executor";
import { day, money, weekRange } from "../format";
import { Icon } from "../icons";
import { Loading } from "../ui";

const COLORS = ["#2563eb", "#7c3aed", "#a78bfa", "#16a34a", "#f59e0b", "#0891b2"];
const MISSIONS = [
  { t: "Entender el stop loss", done: true },
  { t: "Gestionar el deslizamiento", done: false },
  { t: "Revisar nuestra estrategia", done: false },
];

/** Escena decorativa del banner (montañas al atardecer), SVG propio: sin imágenes externas. */
function Mountains() {
  return (
    <svg className="mount" viewBox="0 0 600 180" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">
      <defs>
        <linearGradient id="sun" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#ffd9b0" /><stop offset="1" stopColor="#ffb7d5" /></linearGradient>
      </defs>
      <circle cx="430" cy="58" r="34" fill="url(#sun)" opacity=".75" />
      <path d="M0 180V110l70-52 52 40 66-72 82 84 60-42 80 70 90-60 100 58v44z" fill="#c7b6f5" opacity=".55" />
      <path d="M120 180v-58l60-44 70 60 52-38 90 74 70-50 138 56z" fill="#a78bfa" opacity=".5" />
      <path d="M0 180v-34l90-30 120 44 100-36 110 42 90-26 90 40z" fill="#7c5ce0" opacity=".4" />
    </svg>
  );
}

export default function Home({ space, ex: exProp, killed, onKill }: { space: Space; ex: J | null; killed: boolean; onKill: () => void }) {
  const ex: J = exProp ?? { connected: false, message: "Estado del ejecutor no disponible." };
  const [p, setP] = useState<J | null>(null);
  const [hist, setHist] = useState<{ date: string; total: number }[]>([]);
  const [rev, setRev] = useState<J | null>(null);
  const [pol, setPol] = useState<J | null>(null);
  const [ideas, setIdeas] = useState(0);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const [pf, h, rv, po, id] = await Promise.all([
        api(`${sp(space)}/portfolio`), api(`${sp(space)}/history`),
        api(`${sp(space)}/reviews`), api(`${sp(space)}/policy`), api(`${sp(space)}/ideas`),
      ]);
      setP(pf); setPol(po); setIdeas((id.ideas ?? []).filter((i: J) => i.status === "active").length);
      setHist(h.points.map((x: J) => ({ date: x.date, total: Number(x.total) })));
      setRev(rv.reviews.find((r: J) => r.week_key === rv.week_key && r.status === "current") ?? null);
    })();
  }, [space]);

  const resolve = useCallback((k: "approved" | "rejected" | "expired") => {
    setNote(k === "approved" ? "Demo: aprobaste la solicitud. En simulación no se movió dinero." : k === "rejected" ? "Rechazaste la solicitud: no se hizo nada." : "La solicitud venció sin respuesta: no se hizo nada.");
  }, []);

  if (!p) return <Loading what="el inicio" />;
  const snap = p.snapshot;
  const cash = Number(snap.cash_settled), total = Number(snap.total);
  const crypto = snap.positions.filter((x: J) => x.kind === "crypto").reduce((a: number, x: J) => a + Number(x.value ?? 0), 0);
  const invested = Number(snap.positions_value) - crypto;
  const slices: Slice[] = [{ label: "Efectivo", value: cash, color: COLORS[0]! },
    ...snap.positions.map((x: J, i: number) => ({ label: x.symbol, value: Number(x.value ?? 0), color: COLORS[(i + 1) % COLORS.length]! }))].filter((s) => s.value > 0);
  const top = p.exposure.issuers[0];
  const cap = Number(pol.confirmed?.limits?.issuer_cap_pct ?? 0.25) * 100;
  const topPct = top ? Number(top.pct_of_total) * 100 : 0;
  const r = rev?.result;
  const perf = p.performance;
  const pctNum = perf && perf.result_pct !== null ? Number(perf.result_pct) : null;
  const lastOp = ex.connected && ex.last_ops?.length ? ex.last_ops[0] : null;

  return (
    <div className="home">
      <section className="hero" aria-labelledby="hola">
        <Mountains />
        <div className="hero-t">
          <h1 id="hola">Hola, Mitch y Gaby</h1>
          <p>Tu mentor para invertir con método, control y aprendizaje.</p>
          <p className="muted">Datos al {day(p.as_of)}</p>
        </div>
        <div className="hero-r">
          <span className="weekchip"><Icon name="calendar" /> Semana {weekRange(p.as_of)}</span>
          <img src="/mentor.webp" alt="Mentor de TradingBot: un robot amable que saluda" width="150" height="150" className="mentor" />
        </div>
      </section>

      <div className="kpis">
        <div className="kpi main">
          <div><span className="kl">Patrimonio total</span><strong className="num">{money(String(total))}</strong>
            {pctNum !== null && <em className={pctNum >= 0 ? "pos" : "neg"}>{pctNum > 0 ? "▲" : pctNum < 0 ? "▼" : "●"} {pctNum.toFixed(1)} % desde {day(perf.since)}</em>}</div>
          <Spark values={hist.map((h) => h.total)} tone="ok" />
        </div>
        <div className="kpi"><span className="kico"><Icon name="cash" /></span><div><span className="kl">Efectivo</span><strong className="num">{money(String(cash))}</strong></div></div>
        <div className="kpi"><span className="kico"><Icon name="pie" /></span><div><span className="kl">Invertido</span><strong className="num">{money(String(invested))}</strong></div></div>
        <div className="kpi"><span className="kico"><Icon name="crypto" /></span><div><span className="kl">Cripto</span><strong className="num">{money(String(crypto))}</strong></div></div>
      </div>

      <div className="grid-home">
        <section className="card g-dist" aria-labelledby="dist"><h2 id="dist"><Icon name="pie" /> Distribución del portafolio</h2>
          <div className="dist">
            <Donut slices={slices} center={money(String(total)).replace("CAD ", "")} sub="CAD" />
            <ul className="legend">{slices.map((s) => <li key={s.label}><span className="dot" style={{ background: s.color }} aria-hidden="true" />{s.label}<b className="num">{((s.value / total) * 100).toFixed(0)} %</b></li>)}</ul>
          </div>
        </section>

        <div className="g-req">
          {ex.connected && ex.request && <RequestCard ex={ex} killed={killed} onResolve={resolve} />}
          {note && <p role="status" className="notice ok"><span aria-hidden="true">✔</span><span>{note}</span></p>}
        </div>

        <div className="g-exec">
          {ex.connected ? <LimitsCard ex={ex} killed={killed} onKill={onKill} /> : <div className="card"><h3>Ejecutor cripto</h3><p className="muted">{ex.message}</p></div>}
        </div>

        <section className="card g-evo" aria-labelledby="evo"><h2 id="evo"><Icon name="trend" /> Evolución del patrimonio</h2><LineChart points={hist} /><p className="hint">Incluye aportes y retiros; el rendimiento real (sin aportes) está en Cartera.</p></section>

        <section className="card g-lim" aria-labelledby="lim"><h2 id="lim"><Icon name="shield" /> Límite por empresa</h2>
          <p className="big num">{topPct.toFixed(0)} %<span className="muted"> · límite {cap.toFixed(0)} %</span></p>
          <Bar value={topPct} max={cap} label={`Mayor empresa ${topPct.toFixed(0)} % del límite de ${cap.toFixed(0)} %`} tone={topPct > cap ? "bad" : topPct > cap * 0.8 ? "warn" : "ok"} />
          <p className="hint">{top ? `${top.issuer}: directo + vía ETF.` : "Sin concentración detectada."}</p>
          {p.exposure.issuers.length > 1 && <ul className="issuers" aria-label="Otras empresas con más peso">
            {p.exposure.issuers.slice(1, 4).map((i: J) => <li key={i.issuer}><span>{i.issuer}</span><b className="num">{(Number(i.pct_of_total) * 100).toFixed(0)} %</b>
              <Bar value={Number(i.pct_of_total) * 100} max={cap} label={`${i.issuer} ${(Number(i.pct_of_total) * 100).toFixed(0)} % del total`} tone="ok" /></li>)}
          </ul>}
        </section>

        <section className="card g-week" aria-labelledby="sem"><h2 id="sem"><Icon name="calendar" /> Esta semana</h2>
          <p className="avail">Disponible: <b className="num">{money(snap.investable)}</b></p>
          {r ? <p className="rec"><span aria-hidden="true">⏳</span> Recomendación: <b>{r.action_label}</b>{Number(r.amount_cad) > 0 ? ` ${money(r.amount_cad)}` : ""}</p>
            : <a className="link" href="#/revision">Abrir la revisión de esta semana →</a>}
          {r && <a className="link" href="#/revision">Abrir la revisión de esta semana →</a>}
        </section>

        <section className="card g-mis" aria-labelledby="mis"><h2 id="mis"><Icon name="check" /> Misiones de la semana <span className="muted">{MISSIONS.filter((m) => m.done).length} de {MISSIONS.length}</span></h2>
          <ol className="steps">{MISSIONS.map((m) => <li key={m.t} className={m.done ? "done" : ""}><span className="check" aria-hidden="true">{m.done ? "✓" : ""}</span>{m.t}<span className="sr">{m.done ? " (hecha)" : " (pendiente)"}</span></li>)}</ol>
        </section>

        <div className="lanes g-lanes">
          <a className="lane in" href="#/revision"><span className="lico" aria-hidden="true"><Icon name="check" /></span><b>Dentro de tu política</b><span>Recomendación y boleta</span><Icon name="chevron" className="chev" /></a>
          <a className="lane out" href="#/revision"><span className="lico" aria-hidden="true"><Icon name="bulb" /></span><b>Ideas fuera de la caja</b><span>{ideas} {ideas === 1 ? "idea activa" : "ideas activas"} · Exploratorio</span><Icon name="chevron" className="chev" /></a>
        </div>

        <section className="card g-last" aria-labelledby="ult"><h2 id="ult"><Icon name="bolt" /> Última operación (auto)</h2>
          {lastOp ? <div className="last">
            <div><p><b>{lastOp.note}</b></p>{lastOp.pnl_usdc && <p className="neg num">Resultado: {lastOp.pnl_usdc} USDC</p>}<p className="hint">{day(lastOp.when)}{ex.demo ? " · ficticio" : ""}</p></div>
            {Array.isArray(lastOp.spark) && <Spark values={lastOp.spark.map(Number)} tone={Number(lastOp.pnl_usdc ?? 0) < 0 ? "bad" : "ok"} />}
          </div> : <p className="muted">Aún no hay operaciones del ejecutor.</p>}
        </section>
      </div>
    </div>
  );
}
