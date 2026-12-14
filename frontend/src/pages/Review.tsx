import { useCallback, useEffect, useState } from "react";
import { api, ApiError, sp, type J, type Space } from "../api";
import { ACTION_MARK, ACTION_TONE, day, money, ratioPct, signed } from "../format";
import { Badge, Figure, Loading, Notice, Section } from "../ui";

const SCEN: Record<string, string> = { adverse: "Adverso", base: "Base", favorable: "Favorable" };

export function decisionLabel(d: J | null): { text: string; tone: string } {
  if (!d) return { text: "Sin decisión todavía", tone: "neutral" };
  const map: Record<string, [string, string]> = {
    simulate: ["Simulado (ficticio)", "sim"], choose: ["Elegido para ejecutar fuera", "ok"], pending: ["Pendiente", "warn"], discard: ["Descartado", "bad"],
  };
  const [text, tone] = map[d.kind];
  return { text, tone };
}

export default function Review({ space, onChange }: { space: Space; onChange: (msg?: string) => void }) {
  const [review, setReview] = useState<J | null>(null);
  const [decisions, setDecisions] = useState<J[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [reason, setReason] = useState("");
  const [exec, setExec] = useState({ date: "", amount: "", reason: "" });
  const [showExec, setShowExec] = useState(false);
  const [resumed, setResumed] = useState(false);

  const load = useCallback(async () => {
    const list = await api(`${sp(space)}/reviews`);
    const cur = list.reviews.find((r: J) => r.week_key === list.week_key && r.status === "current");
    if (cur) {
      setReview(cur);
      setDecisions(cur.decisions);
      setResumed(true);
    } else {
      setReview(null);
      setDecisions([]);
    }
    setLoaded(true);
  }, [space]);

  useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      if (ok) setMsg({ kind: "ok", text: ok });
      await load();
    } catch (e) {
      setMsg({ kind: "error", text: e instanceof ApiError ? e.message : "No se pudo completar la acción. Inténtalo de nuevo." });
    } finally {
      setBusy(false);
    }
  };

  if (!loaded) return <Loading what="la revisión" />;

  if (!review) {
    return (
      <>
        <h1>Revisión de esta semana</h1>
        <Section id="abrir" title="Con el dinero de esta semana, ¿qué haríamos hoy?" lead="La revisión junta tu efectivo, lo ya comprometido y lo invertido, y propone una sola acción prioritaria o una espera justificada.">
          <p>No hay una revisión abierta para esta semana. Abrirla toma un snapshot fechado de la cartera; si ya existe, se retoma sin duplicarla.</p>
          <div className="btns">
            <button className="btn big" disabled={busy} onClick={async () => { await run(async () => { await api(`${sp(space)}/reviews/open`, { method: "POST", json: {} }); }); setResumed(false); }}>
              Abrir la revisión de esta semana
            </button>
          </div>
          {msg && <Notice kind={msg.kind === "ok" ? "ok" : "error"}>{msg.text}</Notice>}
          {space === "own" && <Notice kind="info" title="Datos propios vacíos">Primero añade efectivo o importa un CSV en Cartera. Sin datos, la respuesta será una espera explicada.</Notice>}
        </Section>
        <DemoTools space={space} onChange={onChange} />
      </>
    );
  }

  const r = review.result;
  const head = decisions[decisions.length - 1] ?? null;
  const dl = decisionLabel(head);
  const sim = r.action === "invest" || r.action === "invest_partial";
  const decide = (kind: string, why = "") => run(
    async () => { await api(`${sp(space)}/reviews/${review.id}/decisions`, { method: "POST", json: { kind, reason: why, supersedes_id: head?.id ?? null } }); setDiscarding(false); setReason(""); },
    kind === "simulate" ? "Registrado en la cartera simulada. No cambia tu cartera real." : "Decisión registrada.",
  );
  const issuer = r.exposure?.issuers?.[0];
  const stale: string[] = r.freshness?.flags?.stale ?? [];
  const oldest = (r.freshness?.prices ?? []).reduce((a: string | null, p: J) => (p.price_date && (!a || p.price_date < a) ? p.price_date : a), null);
  const fxDates = (r.freshness?.prices ?? []).filter((p: J) => p.fx_date).map((p: J) => p.fx_date);

  return (
    <>
      <h1>Revisión de la semana {review.week_key.split("-W")[1]}</h1>
      <p className="muted">
        Fecha de revisión: {day(review.review_date)} · versión {review.version} · motor {r.engine_version}
        {resumed && <> · <Badge tone="neutral">Revisión retomada</Badge></>}
      </p>
      {msg && <Notice kind={msg.kind === "ok" ? "ok" : msg.kind === "info" ? "info" : "error"}>{msg.text}</Notice>}
      {r.conditional && (
        <Notice kind="warn" title="Conclusión condicional">
          {r.conditions.length ? r.conditions.join("; ") + "." : "Falta información."} La acción puede cambiar cuando respondas abajo.
        </Notice>
      )}

      <Section id="s1" step={1} title="Cuánto podemos decidir">
        <dl className="figures">
          <Figure label="Efectivo disponible (liquidado)" value={r.snapshot_summary.cash_settled} hint={r.snapshot_summary.cash_pending !== "0.00" ? `Más ${money(r.snapshot_summary.cash_pending)} por liquidar` : "Ya liquidado en cuentas dentro de la cartera"} />
          <Figure label="Comprometido (gastos y reserva)" value={r.cash.committed_high} hint={`Procedencia: ${r.committed_source}`} />
          <Figure label="Efectivo invertible" value={r.cash.investable} tone="ok" hint="Disponible − comprometido" />
        </dl>
        <p className="muted">
          Posiciones al {day(r.freshness.positions_as_of)} · cotizaciones desde {day(oldest)} · FX: {fxDates.length ? day(fxDates[0]) : "no aplica (todo en CAD)"}.
          {stale.length > 0 && <> <Badge tone="warn" mark="⚠">Vencidas: {stale.join(", ")}</Badge></>}
        </p>
        {r.missing_inputs.filter((m: J) => m.key === "commitments").map((m: J) => (
          <Question key={m.key} q={m} space={space} onDone={() => run(async () => { await api(`${sp(space)}/reviews/${review.id}/redo`, { method: "POST", json: {} }); }, "Revisión rehecha con tu respuesta; la anterior queda enlazada.")} />
        ))}
      </Section>

      <Section id="s2" step={2} title="Qué cambió">
        <ul className="facts">{r.changes.facts.map((f: string) => <li key={f}>{f}</li>)}</ul>
        <p className="muted">
          {r.changes.compared_with ? `Comparado con la revisión anterior (${day(r.changes.compared_with)}).` : "Primera revisión: no hay con qué comparar."}{" "}
          <a className="link" href="#/bitacora">Ver revisión anterior en la bitácora</a>
        </p>
      </Section>

      <Section id="s3" step={3} title="Una acción prioritaria">
        <div className="action">
          <h3>
            <Badge tone={ACTION_TONE[r.action]} mark={ACTION_MARK[r.action]}>{r.action_label}</Badge>
            {D(r.amount_cad) > 0 && <span className="num">{money(r.amount_cad)}</span>}
            {r.instrument && <span>en {r.instrument.symbol} ({r.instrument.market})</span>}
          </h3>
          <p>{r.reason}</p>
          <dl>
            <div><dt>Qué haría</dt><dd>{D(r.amount_cad) > 0 ? `${r.action_label} ${money(r.amount_cad)}${r.instrument ? ` en ${r.instrument.name}` : ""}. Lo ejecutan ustedes en su plataforma; esta app no opera.` : r.action_label + "."}</dd></div>
            <div><dt>Riesgo principal</dt><dd>{r.main_risk || "—"}</dd></div>
            <div><dt>Mejor alternativa</dt><dd>{r.alternative || "—"}</dd></div>
            <div><dt>Reconsiderar</dt><dd>{day(r.reconsider.date)}, o antes si ocurre esto: {r.reconsider.condition}</dd></div>
            {r.thesis && <div><dt>Tesis</dt><dd>{r.thesis}</dd></div>}
          </dl>
        </div>

        {r.scenarios.length > 0 && (
          <table className="compare">
            <caption>Escenarios para {money(r.amount_cad)} (supuestos visibles, no predicciones)</caption>
            <thead><tr><th scope="col">Escenario</th><th scope="col" className="num">Movimiento</th><th scope="col" className="num">Resultado neto de costo</th></tr></thead>
            <tbody>
              {r.scenarios.map((s: J) => (
                <tr key={s.name}><th scope="row">{SCEN[s.name]}</th><td className="num">{s.pct}</td><td className="num">{signed(s.delta_cad)}</td></tr>
              ))}
              <tr><th scope="row">Costo estimado</th><td className="num">{r.limits_applied?.est_cost_bps} pb</td><td className="num">{money(r.costs.estimated_cad)} (saldo {signed(r.costs.balance_effect_cad)})</td></tr>
            </tbody>
          </table>
        )}
        <p className="muted">{r.scenario_note}</p>

        {r.impact?.before && (
          <table className="compare">
            <caption>Impacto antes / después (simulación, en CAD)</caption>
            <thead><tr><th scope="col">Concepto</th><th scope="col" className="num">Antes</th><th scope="col" className="num">Después</th></tr></thead>
            <tbody>
              <tr><th scope="row">Efectivo invertible</th><td className="num">{money(r.impact.before.cash_investable)}</td><td className="num">{money(r.impact.after.cash_investable)}</td></tr>
              <tr><th scope="row">Reserva (sin tocar)</th><td className="num">{money(r.impact.before.reserve)}</td><td className="num">{money(r.impact.after.reserve)}</td></tr>
              {Object.keys(r.impact.after.issuer_pct).map((i) => (
                <tr key={i}><th scope="row">Exposición a {i}</th><td className="num">{r.impact.before.issuer_pct[i] ?? "0.00"} %</td><td className="num">{r.impact.after.issuer_pct[i]} %</td></tr>
              ))}
            </tbody>
          </table>
        )}

        <details>
          <summary>Ver cálculo y fuentes</summary>
          <h3>Reglas aplicadas</h3>
          <ol className="facts">{r.rule_trace.map((t: J) => <li key={t.rule}><strong>{t.rule}</strong> {t.fired ? "(activa)" : "(no activa)"}: {t.detail}</li>)}</ol>
          <h3>Qué cambiaría esta respuesta</h3>
          <ul className="facts">{r.would_change.map((w: string) => <li key={w}>{w}</li>)}</ul>
          <h3>Mayor exposición por emisor</h3>
          {issuer ? <p>{issuer.issuer}: {money(issuer.direct)} directo + {money(issuer.indirect)} vía ETFs = {money(issuer.total)} ({ratioPct(issuer.pct_of_total)} del patrimonio{issuer.partial ? ", mínimo: composición parcial" : ""}). {r.exposure.note_nav}</p> : <p>Sin exposición calculable.</p>}
          <h3>Antigüedad de datos</h3>
          <ul className="facts">{r.freshness.prices.map((p: J) => <li key={p.symbol}>{p.symbol}: precio del {day(p.price_date)} ({p.age_days} días){p.stale ? " — vencido" : ""}</li>)}</ul>
          <p className="muted">Límites confirmados: {r.limits_applied ? `emisor ≤ ${Number(r.limits_applied.issuer_cap_pct) * 100} %, acción mínima ${money(r.limits_applied.min_action_cad)}, máx. ${Number(r.limits_applied.max_action_fraction) * 100} % del invertible.` : "ninguno (no se aplican reglas sin política confirmada)."} Motor {r.engine_version}, sin LLM ni cotizaciones en vivo.</p>
        </details>
      </Section>

      <Section id="s4" step={4} title="Decisión del usuario">
        <p>Estado: <Badge tone={dl.tone}>{dl.text}</Badge>{head?.reason ? <> · «{head.reason}»</> : null}</p>
        <div className="btns">
          <button className="btn" disabled={busy || !sim || head?.kind === "simulate"} onClick={() => decide("simulate")}>Probar en simulación</button>
          <button className="btn secondary" disabled={busy} onClick={() => decide("pending")}>Dejar pendiente</button>
          <button className="btn danger" disabled={busy} onClick={() => setDiscarding(true)}>Descartar</button>
          {sim && <button className="btn secondary" disabled={busy} onClick={() => decide("choose", "Lo haremos en nuestra plataforma")}>Elegir para ejecutar fuera</button>}
        </div>
        {!sim && <p className="muted">«Probar en simulación» solo está disponible cuando hay una acción de inversión vigente.</p>}
        {discarding && (
          <form className="stack" onSubmit={(e) => { e.preventDefault(); void decide("discard", reason); }}>
            <label className="field"><span className="field-label">Motivo del descarte (obligatorio)</span>
              <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} required minLength={3} />
            </label>
            <div className="btns"><button className="btn danger" disabled={busy}>Confirmar descarte</button><button type="button" className="btn secondary" onClick={() => setDiscarding(false)}>Cancelar</button></div>
          </form>
        )}
        {head && head.kind !== "discard" && (
          <>
            <button className="link" aria-expanded={showExec} onClick={() => setShowExec((s) => !s)}>¿Ya lo hicieron fuera de la app? Confirmar ejecución externa</button>
            {showExec && (
              <form className="stack" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api(`${sp(space)}/decisions/${head.id}/execution`, { method: "POST", json: { executed_on: exec.date, amount: exec.amount, reason: exec.reason } }); setShowExec(false); }, "Ejecución externa registrada aparte. Se conciliará con el CSV que llegue, sin crear un segundo asiento."); }}>
                <div className="grid2">
                  <label className="field"><span className="field-label">Fecha de ejecución</span><input type="date" value={exec.date} onChange={(e) => setExec({ ...exec, date: e.target.value })} required /></label>
                  <label className="field"><span className="field-label">Monto en CAD</span><input inputMode="decimal" value={exec.amount} onChange={(e) => setExec({ ...exec, amount: e.target.value })} required /></label>
                </div>
                <label className="field"><span className="field-label">Motivo / nota</span><input value={exec.reason} onChange={(e) => setExec({ ...exec, reason: e.target.value })} required maxLength={500} /></label>
                <div className="btns"><button className="btn">Registrar ejecución externa</button></div>
              </form>
            )}
            {head.executions?.length > 0 && <ul className="facts">{head.executions.map((x: J) => <li key={x.id}>Ejecutado fuera el {day(x.executed_on)}: {money(x.amount)} — {x.matched_txn_id ? "conciliado con el CSV" : "sin evidencia todavía (pendiente de conciliar)"}</li>)}</ul>}
          </>
        )}
        {decisions.length > 1 && <details><summary>Historial de decisiones ({decisions.length})</summary><ol className="facts">{decisions.map((d) => <li key={d.id}>{decisionLabel(d).text}{d.reason ? ` — ${d.reason}` : ""}</li>)}</ol></details>}
      </Section>

      <Section id="s5" step={5} title="Volver">
        <p>La próxima semana verás qué decidieron, qué cambió en liquidez y si se cumplió la condición de revisión ({r.reconsider.condition}). El veredicto original de hoy no se reescribe.</p>
        <div className="btns">
          <button className="btn secondary" disabled={busy} onClick={() => run(async () => { await api(`${sp(space)}/reviews/${review.id}/redo`, { method: "POST", json: {} }); }, "Análisis rehecho: se creó una versión enlazada a la anterior.")}>Rehacer el análisis</button>
          <a className="btn secondary" style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }} href="#/bitacora">Abrir bitácora</a>
        </div>
        <p className="muted">«Rehacer» solo crea un registro nuevo si cambiaron insumos materiales (efectivo, compromisos, cotizaciones, aporte).</p>
      </Section>
      <DemoTools space={space} onChange={onChange} />
    </>
  );
}

const D = (s: string) => Number(s);

function Question({ q, space, onDone }: { q: J; space: Space; onDone: () => void }) {
  const [err, setErr] = useState<string | null>(null);
  const send = async (range: J) => {
    try {
      await api(`${sp(space)}/answers`, { method: "POST", json: { key: "commitments", low: range.low ?? null, high: range.high ?? null, unknown: !!range.unknown } });
      onDone();
    } catch (e) { setErr(e instanceof ApiError ? e.message : "No se pudo guardar."); }
  };
  return (
    <div className="notice info" role="group" aria-label="Pregunta breve">
      <span className="mark" aria-hidden="true">?</span>
      <div>
        <strong>{q.question}</strong>
        <p className="muted">{q.why} Puedes responder con un rango o decir que no lo sabes; la revisión seguirá como condicional.</p>
        <div className="btns">{q.ranges.map((rg: J) => <button key={rg.label} className="btn secondary" onClick={() => void send(rg)}>{rg.label}</button>)}</div>
        {err && <Notice kind="error">{err}</Notice>}
      </div>
    </div>
  );
}

function DemoTools({ space, onChange }: { space: Space; onChange: (msg?: string) => void }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [phrase, setPhrase] = useState("");
  if (space !== "demo") return null;
  const act = async (path: string, json?: unknown, ok = "Listo.") => {
    setErr(null);
    try { await api(path, { method: "POST", json: json ?? {} }); setMsg(ok); onChange(ok); } catch (e) { setErr(e instanceof ApiError ? e.message : "Error"); }
  };
  return (
    <details>
      <summary>Herramientas de la demo</summary>
      <p className="muted">Solo afectan al espacio Demo. Tus datos propios no se tocan.</p>
      <div className="btns">
        <button className="btn secondary" onClick={() => void act("/api/demo/advance", {}, "Demo avanzada a la semana siguiente: gasto adelantado y reserva en CAD 1,300; sin ejecución real.")}>Avanzar la demo a la semana siguiente</button>
        <button className="btn danger" onClick={() => setConfirm(true)}>Reiniciar demo…</button>
      </div>
      {confirm && (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void act("/api/demo/reset", { confirm: phrase }, "Demo reiniciada."); setConfirm(false); setPhrase(""); }}>
          <label className="field"><span className="field-label">Escribe REINICIAR DEMO para confirmar</span><input value={phrase} onChange={(e) => setPhrase(e.target.value)} autoComplete="off" /></label>
          <div className="btns"><button className="btn danger">Reiniciar</button></div>
        </form>
      )}
      {msg && <Notice kind="ok">{msg}</Notice>}
      {err && <Notice kind="error">{err}</Notice>}
    </details>
  );
}
