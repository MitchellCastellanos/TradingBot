import { useCallback, useEffect, useState, type ChangeEvent } from "react";
import { api, ApiError, sp, type J, type Space } from "../api";
import { day, money, pct, ratioPct, signed } from "../format";
import { Badge, Field, Figure, Loading, Notice, Section } from "../ui";

const KINDS: Record<string, string> = {
  opening: "Apertura", contribution: "Aporte", withdrawal: "Retiro", buy: "Compra", sell: "Venta", dividend: "Dividendo", fee: "Comisión",
  transfer_in: "Traslado (entrada)", transfer_out: "Traslado (salida)",
};
const SRC: Record<string, string> = { demo: "Demo", manual: "Manual", csv: "CSV" };

export default function Portfolio({ space, onChange }: { space: Space; onChange: (msg?: string) => void }) {
  const [data, setData] = useState<J | null>(null);
  const [panel, setPanel] = useState<"none" | "add" | "import">("none");
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setData(await api(`${sp(space)}/portfolio`)); } catch (e) { setErr(e instanceof ApiError ? e.message : "No se pudo cargar la cartera."); }
  }, [space]);
  useEffect(() => { void load(); }, [load]);
  const done = () => { void load(); onChange(); };

  if (err) return <Notice kind="error">{err}</Notice>;
  if (!data) return <Loading what="la cartera" />;
  const s = data.snapshot;
  const perf = data.performance;
  const empty = s.positions.length === 0 && s.cash_settled === "0.00" && data.transactions.length === 0;

  return (
    <>
      <h1>Cartera</h1>
      <p className="muted">Datos al {day(data.as_of)} · origen: {Object.entries(data.origin).map(([k, n]) => `${SRC[k] ?? k} (${n as number})`).join(", ") || "sin movimientos todavía"}.</p>
      <div className="btns">
        <button className="btn" aria-expanded={panel === "add"} onClick={() => setPanel(panel === "add" ? "none" : "add")}>Añadir</button>
        <button className="btn secondary" aria-expanded={panel === "import"} onClick={() => setPanel(panel === "import" ? "none" : "import")}>Importar CSV</button>
        <a className="btn secondary" style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }} href={`${sp(space)}/export/transactions.csv`}>Exportar movimientos (CSV)</a>
      </div>
      {panel === "add" && <AddPanel space={space} instruments={data.instruments} onDone={() => { setPanel("none"); done(); }} />}
      {panel === "import" && <ImportPanel space={space} onDone={() => { setPanel("none"); done(); }} />}

      {empty ? (
        <Section id="vacio" title="Todavía no hay datos aquí">
          <p>{space === "own" ? "Añade tu efectivo y tus posiciones manualmente, o importa un CSV normalizado. Empieza con la plantilla sintética para ver el formato." : "La demo se reinició sin datos."}</p>
          <a className="link" href="/api/import/template.csv">Descargar plantilla sintética (CSV)</a>
        </Section>
      ) : (
        <>
          <Section id="res" title="Aportes, resultado y cobertura">
            <dl className="figures">
              <Figure label="Patrimonio total" value={s.total} hint="Un ETF cuenta una sola vez" />
              <Figure label="Efectivo liquidado" value={s.cash_settled} hint={s.cash_pending !== "0.00" ? `${money(s.cash_pending)} por liquidar` : undefined} />
              <Figure label="Posiciones" value={s.positions_value} />
            </dl>
            {perf ? (
              <table className="compare">
                <caption>Desde {day(perf.since)}: el aporte no es rendimiento</caption>
                <tbody>
                  <tr><th scope="row">Saldo inicial</th><td className="num">{money(perf.start_value)}</td></tr>
                  <tr><th scope="row">+ Aportes externos</th><td className="num">{money(perf.contributions)}</td></tr>
                  <tr><th scope="row">− Retiros externos</th><td className="num">{money(perf.withdrawals)}</td></tr>
                  <tr><th scope="row">Saldo final</th><td className="num">{money(perf.end_value)}</td></tr>
                  <tr><th scope="row">Resultado de las inversiones</th><td className={`num ${Number(perf.result) >= 0 ? "pos" : "neg"}`}><strong>{signed(perf.result)}</strong> {perf.result_pct ? `(${pct(perf.result_pct, 2)})` : "(% omitido: faltan valuaciones)"}</td></tr>
                  <tr><th scope="row">Cobertura</th><td className="num">{perf.coverage}{perf.unreconciled_transfers ? ` · ${perf.unreconciled_transfers} traslado(s) sin conciliar` : ""}</td></tr>
                </tbody>
              </table>
            ) : <p className="muted">Aún no hay dos fechas para separar aportes de rendimiento.</p>}
            <p className="muted">Resultado = saldo final − saldo inicial − aportes + retiros. Análisis, no cálculo fiscal. Retorno ponderado por flujos (Modified Dietz) solo si hay valuaciones completas.</p>
          </Section>

          <Section id="cuentas" title="Cuentas y efectivo">
            <ul className="rows">{data.accounts.map((a: J) => (
              <li key={a.id} className="row"><span className="full">{a.name} <span className="muted">· {a.platform} · {a.owner}</span></span>
                <dl><div><dt>Liquidado</dt><dd>{money(a.cash_settled)}</dd></div><div><dt>Por liquidar</dt><dd>{money(a.cash_pending)}</dd></div></dl></li>))}</ul>
            {data.commitments.length > 0 && <p className="muted">Compromisos registrados: {data.commitments.map((c: J) => `${c.label} ${money(c.amount)}`).join(" · ")}</p>}
          </Section>

          <Section id="pos" title="Posiciones">
            {s.flags.stale.length > 0 && <Notice kind="warn" title="Cotización vencida">{s.flags.stale.join(", ")}: el valor puede estar desactualizado.</Notice>}
            {s.flags.missing.length > 0 && <Notice kind="warn" title="Falta cotización">{s.flags.missing.join(", ")}: el total es parcial.</Notice>}
            <ul className="rows">{s.positions.map((p: J) => (
              <li key={`${p.account_id}-${p.instrument_id}`} className="row">
                <span className="full">{p.symbol} <span className="muted">· {p.market} · {p.currency} · {p.name}</span> {p.stale && <Badge tone="warn" mark="⚠">Vencida</Badge>} {p.mandate === "tactical" && <Badge>Táctico</Badge>}</span>
                <dl>
                  <div><dt>Cantidad</dt><dd>{p.qty}</dd></div>
                  <div><dt>Valor</dt><dd>{p.value ? money(p.value) : "Sin cotización"}</dd></div>
                  <div><dt>Precio y fecha</dt><dd>{p.price ?? "—"} · {p.price_date ? `${day(p.price_date)} (${p.price_age_days} d)` : "—"}</dd></div>
                  <div><dt>FX</dt><dd>{p.fx_rate ? `${p.fx_rate} · ${day(p.fx_date)}` : "No aplica"}</dd></div>
                  <div><dt>Posición al</dt><dd>{day(p.position_date)}</dd></div>
                  <div><dt>Costo base</dt><dd>{p.cost_known ? money(p.cost) : "Desconocido"}</dd></div>
                  <div><dt>No realizado</dt><dd>{p.unrealized === null ? "Desconocido" : signed(p.unrealized)}</dd></div>
                </dl>
              </li>))}</ul>
          </Section>

          <Section id="exp" title="Exposición por emisor" lead="Directa + a través de ETFs (look-through). No suma al patrimonio: es otra vista del mismo dinero.">
            <ul className="rows">{data.exposure.issuers.map((i: J) => (
              <li key={i.issuer} className="row"><span className="full">{i.issuer} {i.partial && <Badge tone="warn" mark="⚠">Mínimo: composición parcial</Badge>}</span>
                <dl><div><dt>Directo</dt><dd>{money(i.direct)}</dd></div><div><dt>Vía ETFs</dt><dd>{money(i.indirect)}</dd></div><div><dt>Total</dt><dd>{money(i.total)}</dd></div><div><dt>% del patrimonio</dt><dd>{ratioPct(i.pct_of_total)}</dd></div></dl></li>))}</ul>
            {data.exposure.notes.map((n: string) => <p key={n} className="muted">{n}</p>)}
          </Section>

          <Section id="mov" title="Movimientos recientes">
            <ul className="rows">{data.transactions.map((t: J) => (
              <li key={t.id} className="row"><span className="full">{KINDS[t.kind]} <span className="muted">· {t.account}{t.symbol ? ` · ${t.symbol}` : ""}</span></span>
                <dl><div><dt>Fecha</dt><dd>{day(t.trade_date)}</dd></div><div><dt>Liquida</dt><dd>{day(t.settle_date)}</dd></div><div><dt>Efecto en efectivo</dt><dd>{signed(t.amount)}</dd></div><div><dt>Origen</dt><dd>{SRC[t.source] ?? t.source}</dd></div></dl></li>))}</ul>
          </Section>
        </>
      )}
    </>
  );
}

function AddPanel({ space, instruments, onDone }: { space: Space; instruments: J[]; onDone: () => void }) {
  const [tab, setTab] = useState<"cash" | "pos" | "price">("cash");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState<Record<string, string>>({ date: today, price_date: today, kind: "crypto", account: "Efectivo manual", market: "Spot" });
  const set = (k: string) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async (path: string, body: J) => {
    try { await api(`${sp(space)}/${path}`, { method: "POST", json: body }); setMsg({ ok: true, text: "Guardado." }); setTimeout(onDone, 400); }
    catch (e) { setMsg({ ok: false, text: e instanceof ApiError ? e.message : "No se pudo guardar." }); }
  };
  return (
    <Section id="add" title="Añadir manualmente" lead="Sin credenciales ni números completos de cuenta. Solo CAD en M1.">
      <div className="tabs" role="group" aria-label="Qué añadir">
        {([["cash", "Efectivo"], ["pos", "Posición (cripto u otra)"], ["price", "Cotización"]] as const).map(([k, l]) => <button key={k} className="btn secondary" aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {tab === "cash" && (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void submit("manual/cash", { account: f.account, amount: f.amount, date: f.date }); }}>
          <div className="grid2"><Field label="Cuenta (nombre corto)"><input value={f.account ?? ""} onChange={set("account")} required maxLength={60} /></Field>
            <Field label="Saldo en efectivo (CAD)"><input inputMode="decimal" value={f.amount ?? ""} onChange={set("amount")} required /></Field></div>
          <Field label="Fecha del saldo"><input type="date" value={f.date} onChange={set("date")} required /></Field>
          <div className="btns"><button className="btn">Guardar efectivo</button></div>
        </form>
      )}
      {tab === "pos" && (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void submit("manual/position", { account: f.account, symbol: f.symbol, market: f.market, name: f.name || f.symbol, kind: f.kind, quantity: f.quantity, cost: f.cost || null, price: f.price, price_date: f.price_date, date: f.date }); }}>
          <div className="grid2"><Field label="Símbolo"><input value={f.symbol ?? ""} onChange={set("symbol")} required maxLength={20} /></Field>
            <Field label="Mercado" hint="Importa: el mismo símbolo en otro mercado es otro instrumento."><input value={f.market ?? ""} onChange={set("market")} required maxLength={20} /></Field></div>
          <div className="grid2"><Field label="Nombre"><input value={f.name ?? ""} onChange={set("name")} maxLength={80} /></Field>
            <Field label="Tipo"><select value={f.kind} onChange={set("kind")}><option value="crypto">Cripto spot</option><option value="stock">Acción</option><option value="etf">ETF</option></select></Field></div>
          <div className="grid2"><Field label="Cantidad"><input inputMode="decimal" value={f.quantity ?? ""} onChange={set("quantity")} required /></Field>
            <Field label="Costo total (CAD)" hint="Déjalo vacío si no lo sabes: quedará como «Desconocido»."><input inputMode="decimal" value={f.cost ?? ""} onChange={set("cost")} /></Field></div>
          <div className="grid2"><Field label="Precio unitario (CAD)"><input inputMode="decimal" value={f.price ?? ""} onChange={set("price")} required /></Field>
            <Field label="Fecha del precio"><input type="date" value={f.price_date} onChange={set("price_date")} required /></Field></div>
          <Field label="Cuenta (nombre corto)"><input value={f.account ?? ""} onChange={set("account")} required maxLength={60} /></Field>
          <div className="btns"><button className="btn">Guardar posición</button></div>
        </form>
      )}
      {tab === "price" && (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void submit("manual/price", { instrument_id: Number(f.instrument_id), price: f.price, price_date: f.price_date }); }}>
          <Field label="Instrumento"><select value={f.instrument_id ?? ""} onChange={set("instrument_id")} required><option value="" disabled>Elige…</option>{instruments.map((i) => <option key={i.id} value={i.id}>{i.symbol} · {i.market}</option>)}</select></Field>
          <div className="grid2"><Field label="Precio (CAD)"><input inputMode="decimal" value={f.price ?? ""} onChange={set("price")} required /></Field>
            <Field label="Fecha del precio"><input type="date" value={f.price_date} onChange={set("price_date")} required /></Field></div>
          <div className="btns"><button className="btn">Guardar cotización</button></div>
        </form>
      )}
      {msg && <Notice kind={msg.ok ? "ok" : "error"}>{msg.text}</Notice>}
    </Section>
  );
}

function ImportPanel({ space, onDone }: { space: Space; onDone: () => void }) {
  const [prev, setPrev] = useState<J | null>(null);
  const [res, setRes] = useState<Record<string, "add" | "skip">>({});
  const [coverage, setCoverage] = useState("unknown");
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setMsg(null); setPrev(null);
    if (!file) return;
    if (file.size > 262144) { setMsg({ kind: "error", text: "El archivo supera 256 KB. Divide el CSV." }); return; }
    try {
      const text = await file.text();
      setPrev(await api(`${sp(space)}/import/preview?name=${encodeURIComponent(file.name)}&coverage=${coverage}`, { csv: text }));
      setRes({});
    } catch (er) { setMsg({ kind: "error", text: er instanceof ApiError ? er.message : "No se pudo leer el archivo." }); }
  };
  const ambiguous = prev?.rows.filter((r: J) => r.status === "ambiguous") ?? [];
  const ready = ambiguous.every((r: J) => res[String(r.line)]);
  const confirm = async () => {
    setBusy(true);
    try {
      const r = await api(`${sp(space)}/import/confirm`, { json: { preview_id: prev.preview_id, resolutions: res } });
      setMsg({ kind: "ok", text: r.already_applied ? "Esta vista previa ya se había confirmado: no se duplicó nada." : `Importadas ${r.inserted} filas${r.reconciled_executions ? ` · ${r.reconciled_executions} ejecución(es) externa(s) conciliada(s)` : ""}.` });
      setPrev(null);
      setTimeout(onDone, 900);
    } catch (er) { setMsg({ kind: "error", text: er instanceof ApiError ? er.message : "No se pudo confirmar." }); } finally { setBusy(false); }
  };
  const STATUS: Record<string, [string, string]> = { new: ["Nueva", "ok"], duplicate: ["Duplicada", "neutral"], ambiguous: ["Ambigua", "warn"], invalid: ["Inválida", "bad"] };

  return (
    <Section id="imp" title="Importar CSV" lead="El archivo se lee como dato. Primero ves una vista previa; nada se guarda hasta confirmar.">
      <p className="muted">Formato normalizado (no es un formato oficial de Wealthsimple: esa verificación sigue pendiente). <a className="link" href="/api/import/template.csv">Plantilla sintética</a></p>
      <div className="grid2">
        <Field label="Archivo CSV (máx. 256 KB)"><input type="file" accept=".csv,text/csv" onChange={(e) => void onFile(e)} /></Field>
        <Field label="Cobertura del archivo"><select value={coverage} onChange={(e) => setCoverage(e.target.value)}><option value="unknown">No lo sé</option><option value="partial">Actividad parcial</option><option value="complete">Estado completo</option></select></Field>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {prev && (
        <>
          <h3>Vista previa</h3>
          <p>{Object.entries(prev.summary.counts).map(([k, n]) => `${STATUS[k]?.[0] ?? k}: ${n as number}`).join(" · ")}. {prev.summary.coverage}</p>
          {prev.summary.date_range && <p className="muted">Fechas: {day(prev.summary.date_range[0])} a {day(prev.summary.date_range[1])} · comisiones: {money(prev.summary.fees_total)}</p>}
          {Object.entries(prev.summary.projected_cash).length > 0 && <p className="muted">Saldo proyectado: {Object.entries(prev.summary.projected_cash).map(([a, v]) => `${a} ${money(v as string)}`).join(" · ")}</p>}
          {prev.summary.negative_cash.length > 0 && <Notice kind="warn" title="Saldo negativo proyectado">{prev.summary.negative_cash.join(", ")}: revisa si falta historial.</Notice>}
          <ul className="rows">{prev.rows.map((r: J) => (
            <li key={r.line} className="row"><span className="full">Fila {r.line} <Badge tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge> <span className="muted">{r.reason}</span></span>
              <dl><div><dt>Tipo</dt><dd>{r.type}</dd></div><div><dt>Fecha</dt><dd>{r.date}</dd></div><div><dt>Cuenta</dt><dd>{r.account}{r.account_is_new ? " (nueva)" : ""}</dd></div><div><dt>Monto</dt><dd>{r.amount}</dd></div></dl>
              {r.status === "ambiguous" && (
                <fieldset className="full"><legend className="field-label">¿Es el mismo movimiento?</legend>
                  <label><input type="radio" style={{ width: "auto", minHeight: 0 }} name={`r${r.line}`} checked={res[String(r.line)] === "skip"} onChange={() => setRes({ ...res, [String(r.line)]: "skip" })} /> Sí, omitir</label>{" "}
                  <label><input type="radio" style={{ width: "auto", minHeight: 0 }} name={`r${r.line}`} checked={res[String(r.line)] === "add"} onChange={() => setRes({ ...res, [String(r.line)]: "add" })} /> No, añadir</label>
                </fieldset>)}
            </li>))}</ul>
          <div className="btns"><button className="btn" disabled={busy || !ready || !(prev.summary.counts.new || ambiguous.length)} onClick={() => void confirm()}>Confirmar importación</button><button className="btn secondary" onClick={() => setPrev(null)}>Cancelar</button></div>
        </>
      )}
    </Section>
  );
}
