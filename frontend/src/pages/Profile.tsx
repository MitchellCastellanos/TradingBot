import { useCallback, useEffect, useState } from "react";
import { api, ApiError, sp, type J, type Space } from "../api";
import { day, money } from "../format";
import { Badge, Field, Loading, Notice, Section } from "../ui";

const BUCKET: Record<string, string> = { spending: "Gasto próximo", long_term: "Largo plazo", tactical: "Táctico / cripto" };
const GOAL_FIELDS: [string, string][] = [
  ["horizon", "Horizonte"], ["liquidity", "Liquidez"], ["reference", "Referencia"], ["instruments", "Instrumentos permitidos"], ["max_size", "Tamaño máximo"],
  ["concentration", "Concentración permitida"], ["tolerable_loss", "Pérdida financiera tolerable"], ["emotional", "Tolerancia emocional"], ["review_event", "Evento de revisión"],
];

export default function Profile({ space, onChange }: { space: Space; onChange: (msg?: string) => void }) {
  const [profile, setProfile] = useState<J | null>(null);
  const [policy, setPolicy] = useState<J | null>(null);
  const [commit, setCommit] = useState<J | null>(null);
  const [ideas, setIdeas] = useState<J[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({ issuer_cap_pct: "0.25", min_action_cad: "100", max_action_fraction: "0.5", est_cost_bps: "50", tactical_budget_cad: "0", scope: "Largo plazo", proposed_by: "" });
  const [who, setWho] = useState("");
  const [cm, setCm] = useState({ label: "", amount: "", due_date: "", kind: "expense" });
  const [idea, setIdea] = useState({ symbol: "", market: "TSX", mandate: "long_term", target_amount: "", thesis: "", review_event: "" });

  const load = useCallback(async () => {
    const [p, pol, port, id] = await Promise.all([api(`${sp(space)}/profile`), api(`${sp(space)}/policy`), api(`${sp(space)}/portfolio`), api(`${sp(space)}/ideas`)]);
    setProfile(p.profile ?? { goals: [] });
    setPolicy(pol);
    setCommit(port.commitments);
    setIdeas(id.ideas);
  }, [space]);
  useEffect(() => { void load(); }, [load]);
  const guard = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); setMsg({ ok: true, text: ok }); await load(); onChange(); } catch (e) { setMsg({ ok: false, text: e instanceof ApiError ? e.message : "No se pudo guardar." }); }
  };
  if (!profile || !policy || !commit) return <Loading what="el perfil" />;
  const goals: J[] = profile.goals;
  const upd = (i: number, k: string, v: string) => setProfile({ ...profile, goals: goals.map((g, j) => (j === i ? { ...g, [k]: v } : g)) });
  const conf = policy.confirmed;

  return (
    <>
      <h1>Perfil y política</h1>
      {space === "demo" && <Notice kind="info">En Demo las confirmaciones son ficticias.</Notice>}
      {msg && <Notice kind={msg.ok ? "ok" : "error"}>{msg.text}</Notice>}

      <Section id="obj" title="Perfil por objetivo" lead="Breve y editable. Distingue dinero para gasto próximo, largo plazo y capital táctico. «No lo sé todavía» es una respuesta válida.">
        {goals.length === 0 && <p>Aún no hay objetivos. Los cambios se guardan como versiones.</p>}
        {goals.map((g, i) => (
          <details key={g.name} open={i === 1}>
            <summary>{g.name} <Badge>{BUCKET[g.bucket]}</Badge></summary>
            <div className="grid2" style={{ marginTop: ".5rem" }}>
              {GOAL_FIELDS.map(([k, l]) => <Field key={k} label={l}><input value={g[k] ?? ""} onChange={(e) => upd(i, k, e.target.value)} placeholder="No lo sé todavía" maxLength={120} /></Field>)}
            </div>
          </details>
        ))}
        <div className="btns"><button className="btn" onClick={() => void guard(() => api(`${sp(space)}/profile`, { method: "PUT", json: { data: profile, saved_by: "usuario" } }), "Perfil guardado como una versión nueva.")}>Guardar perfil</button></div>
      </Section>

      <Section id="comp" title="Dinero comprometido" lead="Gastos con fecha y reserva. Es lo que la revisión no toca al calcular el efectivo invertible.">
        <ul className="rows">{commit.map((c: J) => (
          <li key={c.id} className="row"><span className="full">{c.label} <Badge>{c.kind === "reserve" ? "Reserva" : "Gasto"}</Badge></span>
            <dl><div><dt>Monto</dt><dd>{money(c.amount)}</dd></div><div><dt>Fecha</dt><dd>{c.due_date ? day(c.due_date) : "Sin fecha"}</dd></div></dl>
            <button className="link" onClick={() => void guard(() => api(`${sp(space)}/commitments/${c.id}/cancel`, { method: "POST", json: {} }), "Compromiso cancelado.")}>Cancelar «{c.label}»</button></li>))}</ul>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void guard(() => api(`${sp(space)}/commitments`, { json: { ...cm, due_date: cm.due_date || null } }), "Compromiso añadido."); }}>
          <div className="grid2"><Field label="Concepto"><input value={cm.label} onChange={(e) => setCm({ ...cm, label: e.target.value })} required maxLength={80} /></Field>
            <Field label="Monto (CAD)"><input inputMode="decimal" value={cm.amount} onChange={(e) => setCm({ ...cm, amount: e.target.value })} required /></Field></div>
          <div className="grid2"><Field label="Fecha (opcional)"><input type="date" value={cm.due_date} onChange={(e) => setCm({ ...cm, due_date: e.target.value })} /></Field>
            <Field label="Tipo"><select value={cm.kind} onChange={(e) => setCm({ ...cm, kind: e.target.value })}><option value="expense">Gasto próximo</option><option value="reserve">Reserva</option></select></Field></div>
          <div className="btns"><button className="btn secondary">Añadir compromiso</button></div>
        </form>
      </Section>

      <Section id="pol" title="Política de inversión (borrador y confirmada)" lead="Solo los límites confirmados y vigentes se aplican a decisiones con datos propios.">
        {conf ? (
          <p><Badge tone="ok" mark="✔">Confirmada v{conf.version}</Badge> por {conf.confirmed_by} el {conf.confirmed_at?.slice(0, 10)} · ámbito: {conf.scope}. Emisor ≤ {Number(conf.limits.issuer_cap_pct) * 100} % · acción mínima {money(conf.limits.min_action_cad)} · máx. {Number(conf.limits.max_action_fraction) * 100} % del invertible · costo estimado {conf.limits.est_cost_bps} pb · presupuesto táctico {money(conf.limits.tactical_budget_cad)}.</p>
        ) : <Notice kind="warn" title="Sin política confirmada">Hasta confirmar límites, la revisión de Datos propios queda en espera explicada.</Notice>}
        {policy.draft && (
          <div className="notice info"><span className="mark" aria-hidden="true">✎</span><div>
            <strong>Borrador v{policy.draft.version}</strong> propuesto por {policy.draft.proposed_by}: emisor ≤ {Number(policy.draft.limits.issuer_cap_pct) * 100} %, mínimo {money(policy.draft.limits.min_action_cad)}.
            <form className="stack" onSubmit={(e) => { e.preventDefault(); void guard(() => api(`${sp(space)}/policy/${policy.draft.version}/confirm`, { json: { confirmed_by: who } }), `Versión ${policy.draft.version} confirmada.`); }}>
              <Field label="Quién confirma"><input value={who} onChange={(e) => setWho(e.target.value)} required maxLength={60} /></Field>
              <div className="btns"><button className="btn">Confirmar versión {policy.draft.version}</button></div>
            </form></div></div>
        )}
        <details>
          <summary>Proponer una versión nueva</summary>
          <form className="stack" onSubmit={(e) => { e.preventDefault(); const { scope, proposed_by, ...limits } = draft; void guard(() => api(`${sp(space)}/policy/propose`, { json: { limits, scope, proposed_by } }), "Borrador propuesto: queda pendiente de confirmar."); }}>
            <div className="grid2">
              <Field label="Máx. por emisor (0–1)" hint="0.25 = 25 %"><input inputMode="decimal" value={draft.issuer_cap_pct} onChange={(e) => setDraft({ ...draft, issuer_cap_pct: e.target.value })} required /></Field>
              <Field label="Acción mínima útil (CAD)"><input inputMode="decimal" value={draft.min_action_cad} onChange={(e) => setDraft({ ...draft, min_action_cad: e.target.value })} required /></Field>
              <Field label="Máx. fracción del invertible por semana (0–1)"><input inputMode="decimal" value={draft.max_action_fraction} onChange={(e) => setDraft({ ...draft, max_action_fraction: e.target.value })} required /></Field>
              <Field label="Costo estimado (puntos base)"><input inputMode="decimal" value={draft.est_cost_bps} onChange={(e) => setDraft({ ...draft, est_cost_bps: e.target.value })} required /></Field>
              <Field label="Presupuesto táctico (CAD)"><input inputMode="decimal" value={draft.tactical_budget_cad} onChange={(e) => setDraft({ ...draft, tactical_budget_cad: e.target.value })} required /></Field>
              <Field label="Ámbito"><input value={draft.scope} onChange={(e) => setDraft({ ...draft, scope: e.target.value })} required maxLength={120} /></Field>
            </div>
            <Field label="Quién propone"><input value={draft.proposed_by} onChange={(e) => setDraft({ ...draft, proposed_by: e.target.value })} required maxLength={60} /></Field>
            <div className="btns"><button className="btn secondary">Proponer borrador</button></div>
          </form>
        </details>
        <details><summary>Historial de versiones ({policy.history.length})</summary>
          <ol className="facts">{policy.history.map((h: J) => <li key={h.version}>v{h.version} · {h.status === "confirmed" ? `confirmada por ${h.confirmed_by}` : "propuesta"} · {h.scope}</li>)}</ol></details>
      </Section>

      <Section id="ideas" title="Ideas candidatas" lead="Lo que la revisión puede evaluar. Una idea nueva no es una recomendación vigente hasta que pasa las reglas.">
        <ul className="rows">{ideas.map((i) => <li key={i.id} className="row"><span className="full">{i.symbol} · {i.market} — {money(i.target_amount)} <Badge>{BUCKET[i.mandate]}</Badge></span><span className="full" style={{ fontWeight: 400 }}>{i.thesis}</span></li>)}</ul>
        <details><summary>Añadir idea</summary>
          <form className="stack" onSubmit={(e) => { e.preventDefault(); void guard(() => api(`${sp(space)}/ideas`, { json: idea }), "Idea añadida."); }}>
            <div className="grid2"><Field label="Símbolo"><input value={idea.symbol} onChange={(e) => setIdea({ ...idea, symbol: e.target.value })} required maxLength={20} /></Field>
              <Field label="Mercado"><input value={idea.market} onChange={(e) => setIdea({ ...idea, market: e.target.value })} required maxLength={20} /></Field>
              <Field label="Monto objetivo (CAD)"><input inputMode="decimal" value={idea.target_amount} onChange={(e) => setIdea({ ...idea, target_amount: e.target.value })} required /></Field>
              <Field label="Mandato"><select value={idea.mandate} onChange={(e) => setIdea({ ...idea, mandate: e.target.value })}><option value="long_term">Largo plazo</option><option value="tactical">Táctico</option></select></Field></div>
            <Field label="Tesis (por qué)"><input value={idea.thesis} onChange={(e) => setIdea({ ...idea, thesis: e.target.value })} required maxLength={400} /></Field>
            <Field label="Qué haría cambiar de opinión"><input value={idea.review_event} onChange={(e) => setIdea({ ...idea, review_event: e.target.value })} required maxLength={200} /></Field>
            <div className="btns"><button className="btn secondary">Añadir idea</button></div>
          </form></details>
      </Section>
    </>
  );
}
