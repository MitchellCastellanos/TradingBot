import type { ReactNode } from "react";
import { money } from "./format";

export function Section({ id, title, step, children, lead }: { id: string; title: string; step?: number; children: ReactNode; lead?: string }) {
  return (
    <section aria-labelledby={id} className="section">
      <h2 id={id}>
        {step ? <span className="step" aria-hidden="true">{step}</span> : null}
        {title}
      </h2>
      {lead ? <p className="lead">{lead}</p> : null}
      {children}
    </section>
  );
}

export function Figure({ label, value, hint, tone }: { label: string; value: string | null; hint?: string; tone?: "ok" | "bad" | "plain" }) {
  return (
    <div className={`figure ${tone ?? ""}`}>
      <dt>{label}</dt>
      <dd className="num">{money(value)}</dd>
      {hint ? <dd className="hint">{hint}</dd> : null}
    </div>
  );
}

export function Badge({ children, tone = "neutral", mark }: { children: ReactNode; tone?: string; mark?: string }) {
  return (
    <span className={`badge ${tone}`}>
      {mark ? <span aria-hidden="true">{mark} </span> : null}
      {children}
    </span>
  );
}

export function Notice({ kind = "info", title, children }: { kind?: "info" | "warn" | "error" | "ok"; title?: string; children: ReactNode }) {
  const role = kind === "error" ? "alert" : "status";
  const mark = { info: "ℹ", warn: "⚠", error: "✖", ok: "✔" }[kind];
  return (
    <div className={`notice ${kind}`} role={role}>
      <span className="mark" aria-hidden="true">{mark}</span>
      <div>
        {title ? <strong>{title}. </strong> : null}
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint ? <span className="hint">{hint}</span> : null}
    </label>
  );
}

export function Loading({ what }: { what: string }) {
  return <p role="status" className="muted">Cargando {what}…</p>;
}
