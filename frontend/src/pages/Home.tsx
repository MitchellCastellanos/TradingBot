import { useCallback, useEffect, useState } from "react";
import { api, sp, type J, type Space } from "../api";
import { Bar, Donut, LineChart, type Slice } from "../charts";
import { LimitsCard, RequestCard } from "../executor";
import { day, money } from "../format";
import { Loading } from "../ui";

const COLORS = ["#2563eb", "#7c3aed", "#a78bfa", "#16a34a", "#f59e0b", "#0891b2"];
const MISSIONS = [
  { t: "Entender el stop loss", done: true },
  { t: "Gestionar el deslizamiento", done: false },
  { t: "Revisar nuestra estrategia", done: false },
];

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

  return (
    <div className="home">
      <section className="hero" aria-labelledby="hola">
        <div>
          <h1 id="hola">Hola, Mitch y Gaby</h1>
          <p>Tu mentor para invertir con método, control y aprendizaje.</p>
          <p className="muted">Datos al {day(p.as_of)}</p>
        </div>
        <img src="/mentor.webp" alt="Mentor de TradingBot: un robot amable que saluda" width="132" height="132" className="mentor" />
      </section>

      <div className="kpis">
        <div className="kpi main"><span>Patrimonio total</span><strong className="num">{money(String(total))}</strong>
          {perf && perf.result_pct !== null && <em className={Number(perf.result_pct) >= 0 ? "pos" : "neg"}>{Number(perf.result_pct) > 0 ? "▲" : Number(perf.result_pct) < 0 ? "▼" : "●"} {Number(perf.result_pct).toFixed(1)} % desde {day(perf.since)}</em>}</div>
        <div className="kpi"><span>Efectivo</span><strong className="num">{money(String(cash))}</strong></div>
        <div className="kpi"><span>Invertido</span><strong className="num">{money(String(invested))}</strong></div>
        <div className="kpi"><span>Cripto</span><strong className="num">{money(String(crypto))}</strong></div>
      </div>

      <div className="grid-home">
        <section className="card" aria-labelledby="dist"><h2 id="dist">Distribución del portafolio</h2>
          <div className="dist">
            <Donut slices={slices} center={money(String(total)).replace("CAD ", "")} sub="CAD" />
            <ul className="legend">{slices.map((s) => <li key={s.label}><span className="dot" style={{ background: s.color }} aria-hidden="true" />{s.label}<b className="num">{((s.value / total) * 100).toFixed(0)} %</b></li>)}</ul>
          </div>
        </section>
        <section className="card" aria-labelledby="evo"><h2 id="evo">Evolución del patrimonio</h2><LineChart points={hist} /><p className="hint">Incluye aportes y retiros; el rendimiento real (sin aportes) está en Cartera.</p></section>
        <section className="card" aria-labelledby="lim"><h2 id="lim">Límite por empresa</h2>
          <p className="big num">{topPct.toFixed(0)} %<span className="muted"> · límite {cap.toFixed(0)} %</span></p>
          <Bar value={topPct} max={cap} label={`Mayor empresa ${topPct.toFixed(0)} % del límite de ${cap.toFixed(0)} %`} tone={topPct > cap ? "bad" : topPct > cap * 0.8 ? "warn" : "ok"} />
          <p className="hint">{top ? `${top.issuer}: directo + vía ETF.` : "Sin concentración detectada."}</p>
          <div className="week"><b>Esta semana</b><span>Disponible: <b className="num">{money(snap.investable)}</b></span>
            {r ? <p className="rec"><span aria-hidden="true">⏳</span> Recomendación: <b>{r.action_label}</b>{Number(r.amount_cad) > 0 ? ` ${money(r.amount_cad)}` : ""}</p>
              : <a className="link" href="#/revision">Abrir la revisión de esta semana →</a>}</div>
        </section>
        <div className="col-x">
          {ex.connected && ex.request && <RequestCard ex={ex} killed={killed} onResolve={resolve} />}
          {note && <p role="status" className="notice ok"><span aria-hidden="true">✔</span><span>{note}</span></p>}
          {ex.connected ? <LimitsCard ex={ex} killed={killed} onKill={onKill} /> : <div className="card"><h3>Ejecutor cripto</h3><p className="muted">{ex.message}</p></div>}
        </div>
        <div className="col-m">
        <section className="card" aria-labelledby="mis"><h2 id="mis">Misiones de la semana <span className="muted">{MISSIONS.filter((m) => m.done).length} de {MISSIONS.length}</span></h2>
          <ol className="missions">{MISSIONS.map((m) => <li key={m.t} className={m.done ? "done" : ""}><span className="check" aria-hidden="true">{m.done ? "✓" : ""}</span>{m.t}<span className="sr">{m.done ? " (hecha)" : " (pendiente)"}</span></li>)}</ol>
        </section>
        <div className="lanes">
          <a className="lane in" href="#/revision"><span aria-hidden="true">✓</span><b>Dentro de tu política</b><span>Recomendación y boleta</span></a>
          <a className="lane out" href="#/revision"><span aria-hidden="true">💡</span><b>Ideas fuera de la caja</b><span>{ideas} {ideas === 1 ? "idea activa" : "ideas activas"} · Exploratorio</span></a>
        </div>
        <section className="card" aria-labelledby="ult"><h2 id="ult">Última operación (auto)</h2>
          {ex.connected && ex.last_ops?.length ? <><p><b>{ex.last_ops[0].note}</b></p>{ex.last_ops[0].pnl_usdc && <p className="neg num">Resultado: {ex.last_ops[0].pnl_usdc} USDC</p>}<p className="hint">{day(ex.last_ops[0].when)}{ex.demo ? " · ficticio" : ""}</p></> : <p className="muted">Aún no hay operaciones del ejecutor.</p>}
        </section>
        </div>
      </div>
    </div>
  );
}
