"""Cartera simulada (prospectiva, ficticia). Nunca escribe en `transactions`.

Referencia provisional (a confirmar antes de usarla fuera de la demo): conserva las mismas posiciones y mantiene el
capital disponible como efectivo durante la ventana de revisión, con los mismos aportes, retiros y compromisos.
"""
import json
import sqlite3
from datetime import date, timedelta

from . import valuation
from .db import now_utc
from .engine import ENGINE_VERSION
from .money import ZERO, D, s

HORIZON_DAYS = 28
MIN_DECISIONS_FOR_EVIDENCE = 10
MIN_WEEKS_FOR_EVIDENCE = 26
VALID_DAYS = 14
REFERENCE = ("Referencia: mantener las mismas posiciones y dejar el capital como efectivo, con los mismos aportes, "
             "retiros y compromisos. Comparador sencillo, provisional.")


def create_entry(conn: sqlite3.Connection, decision_id: int, review: dict) -> int:
    res = review["result"]
    inst = res["instrument"]
    amount = D(res["amount_cad"])
    pr = valuation.latest_price(conn, inst["id"], review["review_date"])
    if pr is None:
        raise ValueError("sin precio para simular")
    iss = res["impact"].get("after", {}).get("issuer_pct", {})
    worst = max((D(v) for v in iss.values()), default=ZERO)
    cap = D(res["limits_applied"]["issuer_cap_pct"]) * 100 if res.get("limits_applied") else None
    assumptions = {"scenarios": res["scenarios"], "est_cost_bps": res["limits_applied"]["est_cost_bps"] if res.get("limits_applied") else None,
                   "reference": REFERENCE, "kind": "prospectiva_ficticia", "price_date": pr["price_date"]}
    valid_until = (date.fromisoformat(review["review_date"]) + timedelta(days=VALID_DAYS)).isoformat()
    cur = conn.execute(
        "INSERT INTO sim_entries(decision_id,review_id,instrument_id,entry_date,amount,entry_price,est_cost,assumptions_json,engine_version,"
        "valid_until,conditions_json,issuer_pct_after,cap_pct,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (decision_id, review["id"], inst["id"], review["review_date"], s(amount), pr["price"], res["costs"]["estimated_cad"],
         json.dumps(assumptions), ENGINE_VERSION, valid_until, json.dumps(res["reconsider"]), str(worst),
         None if cap is None else str(cap), now_utc()))
    return int(cur.lastrowid or 0)


def report(conn: sqlite3.Connection, as_of: str) -> dict:
    entries = []
    total_net = ZERO
    for e in conn.execute("SELECT * FROM sim_entries ORDER BY id"):
        inst = conn.execute("SELECT * FROM instruments WHERE id=?", (e["instrument_id"],)).fetchone()
        amount, cost, p0 = D(e["amount"]), D(e["est_cost"]), D(e["entry_price"])
        qty = amount / p0
        pr = valuation.latest_price(conn, e["instrument_id"], as_of)
        value = qty * D(pr["price"]) if pr else None
        net = None if value is None else value - amount - cost
        # valuaciones disponibles desde la entrada -> drawdown solo con >= 3 puntos
        pts = [D(r["price"]) * qty for r in conn.execute(
            "SELECT price FROM prices WHERE instrument_id=? AND price_date>=? AND price_date<=? ORDER BY price_date",
            (e["instrument_id"], e["entry_date"], as_of))]
        dd = None
        if len(pts) >= 3:
            peak, worst = pts[0], ZERO
            for v in pts:
                peak = max(peak, v)
                worst = min(worst, (v - peak) / peak)
            dd = f"{worst * 100:.2f}"
        days = (date.fromisoformat(as_of) - date.fromisoformat(e["entry_date"])).days
        head = conn.execute("SELECT * FROM decisions WHERE review_id=? ORDER BY id DESC LIMIT 1", (e["review_id"],)).fetchone()
        violated = e["cap_pct"] is not None and D(e["issuer_pct_after"]) > D(e["cap_pct"])
        in_obs = days < HORIZON_DAYS
        if violated:
            verdict = "Falla: viola el límite de concentración (aunque cierre con ganancia)"
        elif in_obs:
            verdict = "En observación"
        elif net is None:
            verdict = "Sin datos para evaluar"
        elif net <= 0:
            verdict = "No superó la referencia (efectivo)"
        else:
            verdict = "Superó la referencia; sin evidencia suficiente de habilidad"
        if net is not None:
            total_net += net
        entries.append({
            "id": e["id"], "decision_id": e["decision_id"], "review_id": e["review_id"], "instrument": f"{inst['symbol']} · {inst['market']}",
            "entry_date": e["entry_date"], "amount": e["amount"], "est_cost": e["est_cost"], "entry_price": e["entry_price"],
            "current_price": pr["price"] if pr else None, "price_date": pr["price_date"] if pr else None,
            "value_now": None if value is None else s(value), "net_return": None if net is None else s(net),
            "reference_return": "0.00", "difference_vs_reference": None if net is None else s(net),
            "drawdown_pct": dd, "drawdown_note": None if dd else "Faltan valuaciones (se necesitan al menos 3).",
            "limit_pct_after": s(D(e["issuer_pct_after"])) if e["issuer_pct_after"] else None, "limit_cap_pct": e["cap_pct"],
            "limit_violated": violated, "status": "En observación" if in_obs else "Horizonte cumplido", "verdict": verdict,
            "valid_until": e["valid_until"], "data_valid": as_of <= e["valid_until"], "conditions": json.loads(e["conditions_json"]),
            "assumptions": json.loads(e["assumptions_json"]), "engine_version": e["engine_version"],
            "later_decision": head["kind"] if head and head["kind"] != "simulate" else None,
        })
    n_weeks = conn.execute("SELECT COUNT(DISTINCT week_key) FROM reviews").fetchone()[0]
    evidence_ok = len(entries) >= MIN_DECISIONS_FOR_EVIDENCE and n_weeks >= MIN_WEEKS_FOR_EVIDENCE
    return {
        "kind": "Prospectiva (ficticia): no es dinero real ni un resultado histórico",
        "reference": REFERENCE, "entries": entries, "net_total": s(total_net),
        "uncertainty": "Con pocas observaciones el resultado es ruido: un movimiento de pocos días no distingue habilidad de suerte.",
        "observation": f"{len(entries)} decisión(es) simulada(s) en {n_weeks} semana(s) de revisión.",
        "evidence": {"sufficient": evidence_ok, "label": "Evidencia suficiente" if evidence_ok else "Evidencia insuficiente para atribuir habilidad",
                     "needs": f"Al menos {MIN_DECISIONS_FOR_EVIDENCE} decisiones simuladas y {MIN_WEEKS_FOR_EVIDENCE} semanas, con la misma referencia."},
        "historical": "Los resultados históricos (backtests) están en el roadmap y se mantienen separados de esta simulación prospectiva.",
    }
