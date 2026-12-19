import { useEffect, useRef, useState } from "react";
import { Bar, Ring, Spark } from "./charts";
import { Icon } from "./icons";
import type { J } from "./api";

const usdc = (v: string | number) => `${Number(v).toFixed(2)} USDC`;

/** Chip de estado: color + ícono + texto (no depende solo del color). */
export function ExecutorChip({ ex, killed }: { ex: J | null; killed: boolean }) {
  if (!ex || !ex.connected) return <span className="xchip off"><span aria-hidden="true">○</span> Ejecutor no conectado</span>;
  if (ex.stale) return <span className="xchip off"><span aria-hidden="true">⚠</span> Sin señal de vida</span>;
  if (killed) return <span className="xchip stop"><span aria-hidden="true">■</span> Detenido</span>;
  if (ex.live) return <span className="xchip live"><span aria-hidden="true">⚡</span> EN VIVO · dinero real</span>;
  return <span className="xchip sim"><span aria-hidden="true">⚗</span> SIMULACIÓN<span className="sx"> · no mueve dinero</span></span>;
}

/** Cuenta regresiva de la solicitud. Al llegar a 0 expira (equivale a RECHAZAR: no se opera). */
/** Solicitud real: se aprueba en Telegram (canal seguro y autenticado); aquí solo se muestra. */
function RemoteRequest({ ex }: { ex: J }) {
  const r = ex.request;
  const [left, setLeft] = useState(() => Math.max(0, r.timeout_s - Math.floor((Date.now() - Date.parse(r.since)) / 1000)));
  useEffect(() => { const t = setInterval(() => setLeft((l) => Math.max(0, l - 1)), 1000); return () => clearInterval(t); }, []);
  return (
    <div className="card request">
      <div className="card-h"><h3><span aria-hidden="true">⚡</span> Solicitud pendiente (cripto)</h3>
        <span className="timer" role="timer" aria-label={`Quedan ${left} segundos`}>00:00:{String(left).padStart(2, "0")}</span></div>
      <p className="req-t">{r.summary}</p>
      <p className="notice info"><span aria-hidden="true">ℹ</span><span>Se aprueba o rechaza en <b>Telegram</b>. Si no respondes, no se opera.</span></p>
    </div>
  );
}

export function RequestCard(props: { ex: J; killed: boolean; onResolve: (kind: "approved" | "rejected" | "expired") => void }) {
  return props.ex.request.remote ? <RemoteRequest ex={props.ex} /> : <DemoRequest {...props} />;
}

function DemoRequest({ ex, killed, onResolve }: { ex: J; killed: boolean; onResolve: (kind: "approved" | "rejected" | "expired") => void }) {
  const r = ex.request;
  const total = r.timeout_s as number;
  const [left, setLeft] = useState(total);
  const done = useRef(false);
  useEffect(() => {
    if (killed) return;
    const t = setInterval(() => setLeft((l) => Math.max(0, l - 1)), 1000);
    return () => clearInterval(t);
  }, [killed]);
  useEffect(() => {
    if (left === 0 && !done.current) { done.current = true; onResolve("expired"); }
  }, [left, onResolve]);
  const fin = (k: "approved" | "rejected") => { if (!done.current) { done.current = true; onResolve(k); } };
  return (
    <div className="card request">
      <div className="card-h">
        <h3><span aria-hidden="true">⚡</span> Solicitud pendiente (cripto)</h3>
        <span className="timer" role="timer" aria-label={`Quedan ${left} segundos`}>00:00:{String(left).padStart(2, "0")}</span>
      </div>
      <p className="req-t">{r.side === "buy" ? "Comprar" : "Vender"} {usdc(r.amount_usdc)} de {r.symbol}</p>
      <p className="muted">{r.reason}</p>
      <div className="req-mid">
        {Array.isArray(r.spark) && <div className="req-spark"><span className="hint">Precio reciente (ficticio)</span><Spark values={r.spark.map(Number)} /></div>}
      <dl className="mini">
        <div><dt>Valor est.</dt><dd className="num">CAD {r.est_value_cad}</dd></div>
        <div><dt>Impacto</dt><dd className="num">{r.price_impact_pct} %</dd></div>
        <div><dt>Costo</dt><dd className="num">{usdc(r.amount_usdc)}</dd></div>
      </dl>
      </div>
      <details><summary>¿Qué pasa si…?</summary>
        <ul className="facts"><li><b>Apruebo:</b> se pide una cotización nueva, se revalida y, solo si sigue dentro de tus límites, se ejecuta{ex.live ? "" : " (en simulación no se mueve dinero)"}.</li>
          <li><b>Rechazo o no respondo:</b> no se hace nada y queda en el diario.</li></ul></details>
      <div className="btns">
        <button className="btn ok" disabled={killed || left === 0} onClick={() => fin("approved")}>✓ Aprobar</button>
        <button className="btn danger" disabled={killed || left === 0} onClick={() => fin("rejected")}>✕ Rechazar</button>
      </div>
      <p className="hint">Cuenta regresiva de {total} s. {killed ? "Detenido: no se puede aprobar." : "Si no respondes, no se opera."}</p>
    </div>
  );
}

export function LimitsCard({ ex, killed, onKill }: { ex: J; killed: boolean; onKill: () => void }) {
  const L = ex.limits;
  const wallet = ex.wallet_usdc === null || ex.wallet_usdc === undefined ? null : Number(ex.wallet_usdc);
  const perTrade = Number(L.per_trade_usdc), perDay = Number(L.per_day_usdc), spent = Number(L.spent_today_usdc);
  return (
    <div className="card">
      <div className="card-h"><h3><Icon name="flask" /> Estado del ejecutor <span className="muted">(cripto)</span></h3></div>
      <p className="xmode"><ExecutorChip ex={ex} killed={killed} /></p>
      {ex.message && <p className="notice warn" role="status"><span aria-hidden="true">⚠</span><span>{ex.message}</span></p>}
      {ex.strategy_enabled && <p className="muted">Estrategia activa: retroceso con rebote (reglas fijas, sin IA).</p>}
      <p className="muted">Entradas: {ex.mode === "APPROVAL" ? "con tu aprobación" : "automáticas"} · Salidas: {ex.exit_mode === "AUTO" ? "automáticas" : "con aprobación"}</p>
      <div className="xrow">
        <ul className="lim" aria-label="Límites de la billetera operativa">
          <li><div><span>Por operación</span><b className="num">{usdc(perTrade)}</b></div>
            <Bar value={perTrade} max={wallet && wallet > 0 ? wallet : Math.max(perDay, perTrade)} label="Tope por operación frente al saldo operativo" /></li>
          <li><div><span>Hoy</span><b className="num">{usdc(spent)} de {usdc(perDay)}</b></div>
            <Bar value={spent} max={perDay} label="Gasto de hoy contra el tope diario" /></li>
          <li><div><span>Posiciones</span><b className="num">{L.open_positions} de {L.max_positions}</b></div>
            <span className="dots" role="img" aria-label={`${L.open_positions} de ${L.max_positions} posiciones abiertas`}>
              {Array.from({ length: Number(L.max_positions) }, (_, i) => <i key={i} className={i < Number(L.open_positions) ? "on" : ""} />)}
            </span></li>
        </ul>
        <figure className="ringfig">
          <Ring fraction={1}><strong className="num">{wallet === null ? "—" : wallet.toFixed(2)}</strong><span className="hint">USDC</span></Ring>
          <figcaption>Máximo que puedes perder<small>Saldo operativo en la billetera</small></figcaption>
        </figure>
      </div>
      <p className="hint">Es lo que depositaste en la billetera operativa: el único límite que no depende del código.</p>
      <button className="btn stop" onClick={onKill} aria-pressed={killed}>
        <Icon name="power" /> {killed ? "Reanudar (quitar el freno)" : "Detener todo (kill switch)"}
      </button>
    </div>
  );
}
