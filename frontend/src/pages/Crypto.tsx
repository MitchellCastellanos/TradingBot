import { useCallback, useEffect, useState } from "react";
import { api, sp, type J, type Space } from "../api";
import { LimitsCard, RequestCard } from "../executor";
import { day } from "../format";
import { Loading, Notice } from "../ui";

export default function Crypto({ space, killed, onKill }: { space: Space; killed: boolean; onKill: () => void }) {
  const [ex, setEx] = useState<J | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => { void api(`${sp(space)}/executor`).then(setEx); }, [space]);
  const resolve = useCallback((k: "approved" | "rejected" | "expired") => {
    setNote(k === "approved" ? "Demo: aprobaste. En simulación no se movió dinero." : "No se operó (rechazada o vencida).");
  }, []);
  if (!ex) return <Loading what="el ejecutor" />;
  if (!ex.connected) return (<><h1>Cripto (ejecutor)</h1><Notice kind="info" title="No conectado">{ex.message}</Notice></>);
  return (
    <>
      <h1>Cripto (ejecutor)</h1>
      <Notice kind="info" title="Solo cripto en Solana">Las acciones y ETF siguen siendo manuales: tú ejecutas con la tarjeta de pasos. {ex.demo && "Esta pantalla muestra datos ficticios de demostración; no hay un ejecutor real conectado."}</Notice>
      <div className="grid-home two">
        <div className="col-x">{ex.request && <RequestCard ex={ex} killed={killed} onResolve={resolve} />}{note && <p role="status" className="notice ok"><span aria-hidden="true">✔</span><span>{note}</span></p>}</div>
        <div className="col-x"><LimitsCard ex={ex} killed={killed} onKill={onKill} />
          <div className="card"><h3>Reglas que se aplican</h3><ul className="facts">
            <li>Impacto de precio ≤ {ex.limits.price_impact_pct} % · deslizamiento ≤ {ex.limits.slippage_bps / 100} %</li>
            <li>Tomar ganancia +{ex.limits.take_profit_pct} % · stop loss −{ex.limits.stop_loss_pct} % · trailing {ex.limits.trail_pct} %</li>
            <li>La política de la billetera prohíbe todo lo que no sea el swap permitido.</li>
            <li>Si algo sale con resultado desconocido, el freno se activa solo.</li></ul></div></div>
      </div>
      <section className="card" aria-labelledby="diario"><h2 id="diario">Diario del ejecutor</h2>
        <ul className="rows">{ex.last_ops.map((o: J, i: number) => <li key={i} className="row"><span className="full">{o.symbol} · {o.kind === "stop_loss" ? "Stop loss" : o.kind === "buy" ? "Entrada" : o.kind}</span><span>{day(o.when)}</span><span className={`num ${o.pnl_usdc && Number(o.pnl_usdc) < 0 ? "neg" : ""}`}>{o.pnl_usdc ? `${o.pnl_usdc} USDC` : "—"}</span><span className="full">{o.note}</span></li>)}</ul>
        <p className="hint">Cada intercambio cripto puede ser una venta para el fisco; guarda el valor en CAD. Herramienta educativa; tú decides.</p>
      </section>
    </>
  );
}
