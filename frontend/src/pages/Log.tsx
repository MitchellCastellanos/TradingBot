import { useEffect, useState } from "react";
import { api, ApiError, sp, type J, type Space } from "../api";
import { ACTION_MARK, ACTION_TONE, day, money, signed } from "../format";
import { Badge, Loading, Notice, Section } from "../ui";
import { decisionLabel } from "./Review";

export default function Log({ space }: { space: Space }) {
  const [data, setData] = useState<J | null>(null);
  const [sim, setSim] = useState<J | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    (async () => {
      try {
        setData(await api(`${sp(space)}/reviews`));
        setSim(await api(`${sp(space)}/simulation`));
      } catch (e) { setErr(e instanceof ApiError ? e.message : "No se pudo cargar la bitácora."); }
    })();
  }, [space]);
  if (err) return <Notice kind="error">{err}</Notice>;
  if (!data || !sim) return <Loading what="la bitácora" />;
  const revs: J[] = data.reviews;

  return (
    <>
      <h1>Bitácora</h1>
      <p className="muted">Cada revisión conserva su veredicto original. Los cambios posteriores son decisiones nuevas enlazadas.</p>

      <Section id="sim" title="Simulación (prospectiva, ficticia)" lead={sim.kind}>
        <p className="muted">{sim.reference}</p>
        {sim.entries.length === 0 ? <p>Todavía no hay decisiones simuladas. Usa «Probar en simulación» en la Revisión.</p> : (
          <ul className="rows">{sim.entries.map((e: J) => (
            <li key={e.id} className="row">
              <span className="full">{e.instrument} · {money(e.amount)} <Badge tone="sim" mark="◇">Simulado</Badge> <Badge tone={e.limit_violated ? "bad" : e.status === "En observación" ? "warn" : "ok"} mark={e.limit_violated ? "✖" : "◔"}>{e.verdict}</Badge></span>
              <dl>
                <div><dt>Entrada</dt><dd>{day(e.entry_date)} a {e.entry_price}</dd></div>
                <div><dt>Costo estimado</dt><dd>{money(e.est_cost)}</dd></div>
                <div><dt>Retorno neto (CAD)</dt><dd>{e.net_return === null ? "—" : signed(e.net_return)}</dd></div>
                <div><dt>Diferencia vs referencia</dt><dd>{e.difference_vs_reference === null ? "—" : signed(e.difference_vs_reference)}</dd></div>
                <div><dt>Límite por emisor tras entrar</dt><dd>{e.limit_pct_after ?? "—"} % de {e.limit_cap_pct ?? "—"} % {e.limit_violated ? "(viola)" : "(cumple)"}</dd></div>
                <div><dt>Drawdown</dt><dd>{e.drawdown_pct ? `${e.drawdown_pct} %` : e.drawdown_note}</dd></div>
                <div><dt>Datos válidos hasta</dt><dd>{day(e.valid_until)} {e.data_valid ? "" : "(vencidos)"}</dd></div>
                <div><dt>Condición de revisión</dt><dd>{e.conditions.condition}</dd></div>
              </dl>
            </li>))}</ul>
        )}
        <dl className="stack">
          <div><dt><strong>Incertidumbre</strong></dt><dd>{sim.uncertainty}</dd></div>
          <div><dt><strong>Observación</strong></dt><dd>{sim.observation}</dd></div>
          <div><dt><strong>Evidencia de competencia</strong></dt><dd><Badge tone={sim.evidence.sufficient ? "ok" : "warn"} mark="◔">{sim.evidence.label}</Badge> {sim.evidence.needs}</dd></div>
        </dl>
        <p className="muted">{sim.historical}</p>
      </Section>

      <Section id="hist" title="Historial de revisiones">
        {revs.length === 0 ? <p>Aún no hay revisiones. Abre la primera desde «Revisión».</p> : (
          <ol className="timeline">{revs.map((rv, i) => {
            const r = rv.result;
            const prev = revs.slice(i + 1).find((x) => x.status === "current" || true);
            const head = rv.head_decision;
            const dl = decisionLabel(head);
            const due = r.reconsider.date <= data.today;
            return (
              <li key={rv.id}>
                <h3>Semana {rv.week_key.split("-W")[1]} · {day(rv.review_date)} {rv.version > 1 && <Badge>Versión {rv.version}</Badge>} {rv.status === "superseded" && <Badge tone="warn">Reemplazada</Badge>}</h3>
                <p><Badge tone={ACTION_TONE[r.action]} mark={ACTION_MARK[r.action]}>{r.action_label}</Badge> {Number(r.amount_cad) > 0 && <strong>{money(r.amount_cad)}</strong>} {r.instrument && <>en {r.instrument.symbol}</>}</p>
                <p>{r.reason}</p>
                <dl className="stack">
                  {r.thesis && <div><dt><strong>Tesis original</strong></dt><dd>{r.thesis}</dd></div>}
                  <div><dt><strong>Riesgo y alternativa</strong></dt><dd>{r.main_risk} Alternativa: {r.alternative}</dd></div>
                  <div><dt><strong>Decisión</strong></dt><dd><Badge tone={dl.tone}>{dl.text}</Badge>{head?.reason ? ` «${head.reason}»` : ""}
                    {rv.decisions.flatMap((d: J) => d.executions).map((x: J) => <span key={x.id}> · Ejecutado fuera {day(x.executed_on)} ({money(x.amount)}) {x.matched_txn_id ? "— conciliado" : "— sin evidencia aún"}</span>)}</dd></div>
                  <div><dt><strong>Para reconsiderar</strong></dt><dd>{day(r.reconsider.date)} · {r.reconsider.condition} — {due ? <Badge tone="warn" mark="⚠">Toca revisar</Badge> : <Badge>Aún no</Badge>}</dd></div>
                </dl>
                {prev && <Compare a={rv} b={prev} />}
                {rv.decisions.length > 1 && <details><summary>Decisiones enlazadas ({rv.decisions.length})</summary><ol className="facts">{rv.decisions.map((d: J) => <li key={d.id}>{decisionLabel(d).text}{d.reason ? ` — ${d.reason}` : ""}</li>)}</ol></details>}
              </li>
            );
          })}</ol>
        )}
      </Section>
    </>
  );
}

function Compare({ a, b }: { a: J; b: J }) {
  const x = a.result, y = b.result;
  const rows: [string, string, string][] = [
    ["Acción", y.action_label, x.action_label],
    ["Efectivo invertible", money(y.cash.investable), money(x.cash.investable)],
    ["Comprometido", money(y.cash.committed_high), money(x.cash.committed_high)],
    ["Patrimonio", money(y.snapshot_summary.total), money(x.snapshot_summary.total)],
  ];
  return (
    <details>
      <summary>Comparar con la revisión anterior ({day(b.review_date)})</summary>
      <table className="compare">
        <thead><tr><th scope="col">Concepto</th><th scope="col" className="num">Antes</th><th scope="col" className="num">Ahora</th></tr></thead>
        <tbody>{rows.map(([k, p, q]) => <tr key={k}><th scope="row">{k}</th><td className="num">{p}</td><td className="num">{q}</td></tr>)}</tbody>
      </table>
    </details>
  );
}
