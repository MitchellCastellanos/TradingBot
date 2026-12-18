import { useEffect, useRef, useState } from "react";
import { Bar, Ring } from "./charts";
import type { J } from "./api";

const usdc = (v: string | number) => `${Number(v).toFixed(2)} USDC`;

/** Chip de estado: color + ícono + texto (no depende solo del color). */
export function ExecutorChip({ ex, killed }: { ex: J | null; killed: boolean }) {
  if (!ex || !ex.connected) return <span className="xchip off"><span aria-hidden="true">○</span> Ejecutor no conectado</span>;
  if (killed) return <span className="xchip stop"><span aria-hidden="true">■</span> Detenido</span>;
  if (ex.live) return <span className="xchip live"><span aria-hidden="true">⚡</span> EN VIVO · dinero real</span>;
  return <span className="xchip sim"><span aria-hidden="true">⚗</span> SIMULACIÓN · no mueve dinero</span>;
}

/** Cuenta regresiva de la solicitud. Al llegar a 0 expira (equivale a RECHAZAR: no se opera). */
export function RequestCard({ ex, killed, onResolve }: { ex: J; killed: boolean; onResolve: (kind: "approved" | "rejected" | "expired") => void }) {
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
      <dl className="mini">
        <div><dt>Valor est.</dt><dd className="num">CAD {r.est_value_cad}</dd></div>
        <div><dt>Impacto de precio</dt><dd className="num">{r.price_impact_pct} %</dd></div>
        <div><dt>Costo</dt><dd className="num">{usdc(r.amount_usdc)}</dd></div>
      </dl>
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
  return (
    <div className="card">
      <div className="card-h"><h3><span aria-hidden="true">⚗</span> Estado del ejecutor (cripto)</h3></div>
      <p className="xmode"><ExecutorChip ex={ex} killed={killed} /></p>
      <p className="muted">Entradas: {ex.mode === "APPROVAL" ? "con tu aprobación" : "automáticas"} · Salidas: {ex.exit_mode === "AUTO" ? "automáticas" : "con aprobación"}</p>
      <div className="xrow">
        <figure className="ringfig">
          <Ring fraction={1}><strong className="num">{Number(ex.wallet_usdc).toFixed(2)}</strong><span className="hint">USDC</span></Ring>
          <figcaption>Máximo que puedes perder</figcaption>
        </figure>
        <div className="xlist">
          <dl className="limits">
            <dt>Por operación</dt><dd className="num">{usdc(L.per_trade_usdc)}</dd>
            <dt>Hoy</dt><dd className="num">{usdc(L.spent_today_usdc)} de {usdc(L.per_day_usdc)}</dd>
            <dt>Posiciones</dt><dd className="num">{L.open_positions} de {L.max_positions}</dd>
          </dl>
          <Bar value={Number(L.spent_today_usdc)} max={Number(L.per_day_usdc)} label="Gasto de hoy contra el tope diario" />
        </div>
      </div>
      <p className="hint">Es lo que depositaste en la billetera operativa: el único límite que no depende del código.</p>
      <button className="btn stop" onClick={onKill} aria-pressed={killed}>
        <span aria-hidden="true">⏻</span> {killed ? "Reanudar (quitar el freno)" : "Detener todo (kill switch)"}
      </button>
    </div>
  );
}
