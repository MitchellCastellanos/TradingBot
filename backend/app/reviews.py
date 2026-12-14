"""Revisión semanal: reúne insumos, llama al motor, persiste revisiones inmutables y decisiones enlazadas."""
import hashlib
import json
import sqlite3
from datetime import date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from . import ledger, valuation
from .db import audit, now_utc
from .engine import ACTION_LABELS, DEFAULT_LIMITS, ENGINE_VERSION, decide
from .exposure import issuer_exposure
from .money import ZERO, D, s, t

TZ = ZoneInfo("America/Toronto")


class ReviewError(ValueError):
    pass


class Conflict(ReviewError):
    pass


def today_for(conn: sqlite3.Connection, space: str) -> str:
    if space == "demo":
        r = conn.execute("SELECT value FROM settings WHERE key='demo_today'").fetchone()
        if r:
            return r["value"]
    return datetime.now(TZ).date().isoformat()


def week_key(d: str) -> str:
    y, w, _ = date.fromisoformat(d).isocalendar()
    return f"{y}-W{w:02d}"


def current_policy(conn: sqlite3.Connection) -> tuple[dict | None, int | None]:
    r = conn.execute("SELECT * FROM policy_versions WHERE status='confirmed' ORDER BY version DESC LIMIT 1").fetchone()
    if not r:
        return None, None
    return json.loads(r["limits_json"]), r["version"]


def _committed(conn: sqlite3.Connection, as_of: str, cash: Decimal) -> dict:
    n = conn.execute("SELECT COUNT(*) FROM commitments WHERE status='active'").fetchone()[0]
    if n:
        t = valuation.committed_total(conn, as_of)
        return {"known": True, "low": t, "high": t, "source": "registrado"}
    a = conn.execute("SELECT * FROM answers WHERE key='commitments' ORDER BY id DESC LIMIT 1").fetchone()
    if a and not a["unknown"]:
        return {"known": False, "low": D(a["low"]), "high": D(a["high"]), "source": "rango respondido"}
    return {"known": False, "low": ZERO, "high": max(cash, ZERO), "source": "desconocido (se asume lo peor)"}


def _idea(conn: sqlite3.Connection, as_of: str, limits: dict) -> dict | None:
    r = conn.execute("SELECT * FROM ideas WHERE status='active' ORDER BY id LIMIT 1").fetchone()
    if not r:
        return None
    inst = conn.execute("SELECT * FROM instruments WHERE id=?", (r["instrument_id"],)).fetchone()
    pr = valuation.latest_price(conn, inst["id"], as_of)
    fresh = {**DEFAULT_LIMITS["freshness_days"], **limits.get("freshness_days", {})}
    age = valuation.age_days(pr["price_date"], as_of) if pr else None
    if inst["kind"] == "etf":
        comp = conn.execute("SELECT issuer, weight FROM etf_composition WHERE etf_id=? AND as_of=(SELECT MAX(as_of) FROM "
                            "etf_composition WHERE etf_id=? AND as_of<=?)", (inst["id"], inst["id"], as_of)).fetchall()
        weights = {c["issuer"]: c["weight"] for c in comp}
    else:
        weights = {inst["issuer"]: "1"} if inst["issuer"] else {}
    return {"id": r["id"], "instrument_id": inst["id"], "mandate": r["mandate"], "target": r["target_amount"],
            "thesis": r["thesis"], "review_event": r["review_event"], "price_date": pr["price_date"] if pr else None,
            "price": pr["price"] if pr else None, "missing_price": pr is None,
            "stale": pr is not None and age > fresh[inst["kind"]], "fresh_days": fresh[inst["kind"]],
            "issuer_weights": weights,
            "instrument": {"id": inst["id"], "symbol": inst["symbol"], "market": inst["market"], "currency": inst["currency"],
                           "name": inst["name"], "kind": inst["kind"]}}


def gather(conn: sqlite3.Connection, review_date: str) -> dict:
    policy, pver = current_policy(conn)
    limits = {**DEFAULT_LIMITS, **(policy or {})}
    base = valuation.build_snapshot(conn, review_date, limits.get("freshness_days"))
    cash = D(base["cash_settled"])
    committed = _committed(conn, review_date, cash)
    snap = valuation.build_snapshot(conn, review_date, limits.get("freshness_days"), committed_override=committed["high"])
    expo = issuer_exposure(conn, snap)
    prev = conn.execute("SELECT * FROM snapshots WHERE snapshot_date<? ORDER BY snapshot_date DESC, id DESC LIMIT 1", (review_date,)).fetchone()
    start = prev["snapshot_date"] if prev else (date.fromisoformat(review_date) - timedelta(days=7)).isoformat()
    flows = ledger.external_flows(conn, start, review_date)
    tactical = sum((D(p["value"]) for p in snap["positions"] if p["mandate"] == "tactical" and p["value"]), ZERO)
    upcoming = [{"label": r["label"], "amount": r["amount"], "due_date": r["due_date"]} for r in conn.execute(
        "SELECT * FROM commitments WHERE status='active' AND kind='expense' AND (due_date IS NULL OR due_date>=?) "
        "ORDER BY due_date IS NULL, due_date LIMIT 3", (review_date,))]
    return {"policy": policy, "policy_version": pver, "committed": committed, "snapshot": snap, "exposure": expo,
            "idea": _idea(conn, review_date, limits), "flows": flows, "tactical": tactical, "prev": prev, "start": start,
            "upcoming": upcoming}


def _hash_inputs(g: dict) -> str:
    snap = g["snapshot"]
    core = {"policy_version": g["policy_version"], "committed": [s(g["committed"]["low"]), s(g["committed"]["high"]), g["committed"]["known"]],
            "positions": [[p["symbol"], p["market"], p["qty"], p["price"], p["price_date"]] for p in snap["positions"]],
            "cash": [snap["cash_settled"], snap["cash_pending"]],
            "idea": g["idea"] and [g["idea"]["id"], g["idea"]["price_date"], g["idea"]["target"]],
            "contrib": s(g["flows"]["contributions"]), "engine": ENGINE_VERSION}
    return hashlib.sha256(json.dumps(core, sort_keys=True).encode()).hexdigest()


def _changes(conn: sqlite3.Connection, g: dict, result: dict, review_date: str) -> dict:
    prev = g["prev"]
    facts: list[tuple[int, str]] = []
    perf = None
    if prev:
        v0, v1 = D(prev["total"]), D(g["snapshot"]["total"])
        fl = g["flows"]
        res = ledger.result_cad(v0, v1, fl["contributions"], fl["withdrawals"])
        pct = None if g["snapshot"]["flags"]["partial"] else ledger.modified_dietz(v0, v1, fl["items"], prev["snapshot_date"], review_date)
        perf = {"since": prev["snapshot_date"], "start_value": s(v0), "end_value": s(v1), "contributions": s(fl["contributions"]),
                "withdrawals": s(fl["withdrawals"]), "result": s(res), "result_pct": None if pct is None else f"{pct * 100:.2f}",
                "coverage": "parcial: faltan valuaciones" if g["snapshot"]["flags"]["partial"] else "completa",
                "unreconciled_transfers": fl["unreconciled"]}
        if fl["contributions"] > 0:
            facts.append((90, f"Entró un aporte de CAD {t(fl['contributions'])}. No cuenta como rendimiento."))
        if fl["withdrawals"] > 0:
            facts.append((90, f"Salió un retiro de CAD {t(fl['withdrawals'])}."))
        c0 = D(json.loads(prev["payload_json"]).get("committed", prev["committed"]))
        c1 = g["committed"]["high"]
        if c1 != c0:
            facts.append((100, f"El dinero comprometido pasó de CAD {t(c0)} a CAD {t(c1)}; el efectivo invertible pasó de CAD {t(D(prev['investable']))} a CAD {t(D(g['snapshot']['investable']))}."))
        if res != 0:
            sign = "+" if res > 0 else "−"
            facts.append((85, f"Resultado de las inversiones: {sign}CAD {t(abs(res))} aparte de aportes y retiros."))
        p_iss = json.loads(prev["payload_json"]).get("top_issuer")
        top = g["exposure"]["issuers"][0] if g["exposure"]["issuers"] else None
        if p_iss and top and top["issuer"] == p_iss["issuer"]:
            d_pt = (D(top["pct_of_total"]) - D(p_iss["pct"])) * 100
            if abs(d_pt) >= Decimal("0.3"):
                facts.append((70, f"El peso de {top['issuer']} cambió {d_pt:+.1f} pts (hoy {D(top['pct_of_total']) * 100:.1f} %)."))
    last_rev = conn.execute("SELECT * FROM reviews WHERE review_date<? AND status='current' ORDER BY review_date DESC LIMIT 1", (review_date,)).fetchone()
    if last_rev:
        prev_res = json.loads(last_rev["result_json"])
        if prev_res["action"] != result["action"]:
            facts.append((110, f"La postura cambió: antes «{ACTION_LABELS[prev_res['action']]}», ahora «{result['action_label']}»."))
    if g["snapshot"]["flags"]["stale"]:
        facts.append((80, "Hay cotizaciones vencidas: " + ", ".join(g["snapshot"]["flags"]["stale"]) + "."))
    facts.sort(key=lambda f: -f[0])
    top3 = [f[1] for f in facts[:3]]
    return {"facts": top3 or ["Sin cambios materiales desde la revisión anterior."], "material": bool(top3),
            "compared_with": prev["snapshot_date"] if prev else None, "performance": perf}


def _build(conn: sqlite3.Connection, review_date: str, space: str) -> tuple[dict, dict, str]:
    g = gather(conn, review_date)
    result = decide(review_date=review_date, snapshot=g["snapshot"], exposure=g["exposure"], policy=g["policy"] if g["policy"] is not None else None,
                    committed=g["committed"], idea=g["idea"], contribution_week=g["flows"]["contributions"],
                    tactical_value=g["tactical"], upcoming=g["upcoming"])
    result["space"] = space
    result["changes"] = _changes(conn, g, result, review_date)
    result["snapshot_summary"] = {k: g["snapshot"][k] for k in ("cash_settled", "cash_pending", "committed", "investable", "positions_value", "total")}
    result["freshness"] = {"positions_as_of": review_date, "prices": [
        {"symbol": p["symbol"], "price_date": p["price_date"], "age_days": p["price_age_days"], "stale": p["stale"], "fx_date": p["fx_date"]}
        for p in g["snapshot"]["positions"]], "flags": g["snapshot"]["flags"]}
    result["committed_source"] = g["committed"]["source"]
    result["exposure"] = g["exposure"]
    result["thesis"] = (g["idea"] or {}).get("thesis")
    result["idea_ref"] = (g["idea"] or {}).get("id")
    return g, result, _hash_inputs(g)


def _row(r: sqlite3.Row) -> dict:
    d = dict(r)
    d["result"] = json.loads(d.pop("result_json"))
    d.pop("inputs_json", None)
    return d


def open_or_resume(conn: sqlite3.Connection, space: str) -> dict:
    today = today_for(conn, space)
    wk = week_key(today)
    cur = conn.execute("SELECT * FROM reviews WHERE week_key=? AND status='current'", (wk,)).fetchone()
    if cur:
        out = _row(cur)
        out["resumed"] = True
        return out
    conn.execute("BEGIN IMMEDIATE")
    try:
        cur = conn.execute("SELECT * FROM reviews WHERE week_key=? AND status='current'", (wk,)).fetchone()
        if cur:
            conn.execute("COMMIT")
            out = _row(cur)
            out["resumed"] = True
            return out
        g, result, h = _build(conn, today, space)
        sid = _store_snapshot(conn, g, today)
        ver = (conn.execute("SELECT COALESCE(MAX(version),0) FROM reviews WHERE week_key=?", (wk,)).fetchone()[0]) + 1
        rid = conn.execute(
            "INSERT INTO reviews(week_key,version,supersedes_id,review_date,snapshot_id,inputs_hash,inputs_json,result_json,engine_version,policy_version,status,created_at) "
            "VALUES(?,?,NULL,?,?,?,?,?,?,?,'current',?)",
            (wk, ver, today, sid, h, json.dumps({"hash": h}), json.dumps(result), ENGINE_VERSION, g["policy_version"], now_utc())).lastrowid
        audit(conn, "review.open", f"week={wk}")
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    out = _row(conn.execute("SELECT * FROM reviews WHERE id=?", (rid,)).fetchone())
    out["resumed"] = False
    return out


def _store_snapshot(conn: sqlite3.Connection, g: dict, as_of: str) -> int:
    snap = g["snapshot"]
    top = g["exposure"]["issuers"][0] if g["exposure"]["issuers"] else None
    payload = {"committed": s(g["committed"]["high"]), "top_issuer": top and {"issuer": top["issuer"], "pct": top["pct_of_total"]},
               "positions": [[p["symbol"], p["qty"], p["price"], p["price_date"]] for p in snap["positions"]]}
    return int(conn.execute("INSERT INTO snapshots(snapshot_date,total,cash_settled,committed,investable,payload_json,created_at) VALUES(?,?,?,?,?,?,?)",
                            (as_of, snap["total"], snap["cash_settled"], snap["committed"], snap["investable"], json.dumps(payload), now_utc())).lastrowid or 0)


def redo(conn: sqlite3.Connection, space: str, review_id: int) -> dict:
    today = today_for(conn, space)
    wk = week_key(today)
    cur = conn.execute("SELECT * FROM reviews WHERE id=?", (review_id,)).fetchone()
    if not cur or cur["status"] != "current" or cur["week_key"] != wk:
        raise Conflict("Solo se rehace la revisión vigente de esta semana.")
    conn.execute("BEGIN IMMEDIATE")
    try:
        g, result, h = _build(conn, today, space)
        if h == cur["inputs_hash"]:
            conn.execute("ROLLBACK")
            raise Conflict("Sin cambios materiales en los insumos: no se crea otra revisión.")
        sid = _store_snapshot(conn, g, today)
        conn.execute("UPDATE reviews SET status='superseded' WHERE id=?", (review_id,))
        rid = conn.execute(
            "INSERT INTO reviews(week_key,version,supersedes_id,review_date,snapshot_id,inputs_hash,inputs_json,result_json,engine_version,policy_version,status,created_at) "
            "VALUES(?,?,?,?,?,?,?,?,?,?,'current',?)",
            (wk, cur["version"] + 1, review_id, today, sid, h, json.dumps({"hash": h}), json.dumps(result), ENGINE_VERSION,
             g["policy_version"], now_utc())).lastrowid
        audit(conn, "review.redo", f"week={wk}")
        conn.execute("COMMIT")
    except Conflict:
        raise
    except Exception:
        conn.execute("ROLLBACK")
        raise
    return _row(conn.execute("SELECT * FROM reviews WHERE id=?", (rid,)).fetchone())


def get_review(conn: sqlite3.Connection, review_id: int) -> dict:
    r = conn.execute("SELECT * FROM reviews WHERE id=?", (review_id,)).fetchone()
    if not r:
        raise ReviewError("revisión no encontrada")
    return _row(r)


# --- decisiones ---------------------------------------------------------------------------------------------------
def decisions_of(conn: sqlite3.Connection, review_id: int) -> list[dict]:
    rows = [dict(r) for r in conn.execute("SELECT * FROM decisions WHERE review_id=? ORDER BY id", (review_id,))]
    for d in rows:
        d["executions"] = [dict(e) for e in conn.execute("SELECT * FROM executions WHERE decision_id=? ORDER BY id", (d["id"],))]
    return rows


def record_decision(conn: sqlite3.Connection, review_id: int, kind: str, reason: str, supersedes_id: int | None = None) -> dict:
    from . import simulation
    rv = get_review(conn, review_id)
    reason = (reason or "").strip()
    if kind == "discard" and len(reason) < 3:
        raise ReviewError("Descartar requiere un motivo.")
    if len(reason) > 500:
        raise ReviewError("Motivo demasiado largo (máx. 500).")
    conn.execute("BEGIN IMMEDIATE")
    try:
        head = conn.execute("SELECT * FROM decisions WHERE review_id=? ORDER BY id DESC LIMIT 1", (review_id,)).fetchone()
        if head and head["kind"] == kind and head["reason"] == reason:
            conn.execute("ROLLBACK")  # doble envío: idempotente
            return {**dict(head), "duplicate": True}
        if head and supersedes_id != head["id"]:
            raise Conflict("La decisión debe enlazar con la decisión vigente de esta revisión.")
        if not head and supersedes_id is not None:
            raise Conflict("No hay decisión previa que reemplazar.")
        if kind == "simulate":
            res = rv["result"]
            if res["action"] not in ("invest", "invest_partial") or D(res["amount_cad"]) <= 0 or not res.get("instrument"):
                raise ReviewError("Esta revisión no tiene una acción simulable (solo se simula una acción de inversión vigente).")
        did = conn.execute("INSERT INTO decisions(review_id,kind,reason,supersedes_id,created_at) VALUES(?,?,?,?,?)",
                           (review_id, kind, reason, supersedes_id, now_utc())).lastrowid
        if kind == "simulate":
            simulation.create_entry(conn, did, rv)
        audit(conn, "decision." + kind, f"review={review_id}")
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    return dict(conn.execute("SELECT * FROM decisions WHERE id=?", (did,)).fetchone())


def record_execution(conn: sqlite3.Connection, decision_id: int, executed_on: str, reason: str, amount: str) -> dict:
    d = conn.execute("SELECT * FROM decisions WHERE id=?", (decision_id,)).fetchone()
    if not d:
        raise ReviewError("decisión no encontrada")
    head = conn.execute("SELECT id FROM decisions WHERE review_id=? ORDER BY id DESC LIMIT 1", (d["review_id"],)).fetchone()
    if head["id"] != decision_id or d["kind"] == "discard":
        raise Conflict("Solo se confirma una ejecución externa sobre la decisión vigente y no descartada.")
    amt = D(amount)
    if amt <= 0:
        raise ReviewError("monto inválido")
    ledger.iso(executed_on)
    if not reason.strip():
        raise ReviewError("La confirmación externa requiere un motivo.")
    rv = get_review(conn, d["review_id"])
    inst = (rv["result"].get("instrument") or {}).get("id")
    dup = conn.execute("SELECT id FROM executions WHERE decision_id=? AND executed_on=? AND amount=?", (decision_id, executed_on, s(amt))).fetchone()
    if dup:
        return {"id": dup["id"], "duplicate": True}
    eid = conn.execute("INSERT INTO executions(decision_id,executed_on,reason,instrument_id,amount,created_at) VALUES(?,?,?,?,?,?)",
                       (decision_id, executed_on, reason.strip()[:500], inst, s(amt), now_utc())).lastrowid
    audit(conn, "execution.confirm", f"decision={decision_id}")
    reconcile(conn)
    return dict(conn.execute("SELECT * FROM executions WHERE id=?", (eid,)).fetchone())


def reconcile(conn: sqlite3.Connection) -> int:
    """Une confirmaciones externas con el CSV que llegue. No crea asientos: el CSV es la única evidencia contable."""
    n = 0
    for e in conn.execute("SELECT * FROM executions WHERE matched_txn_id IS NULL").fetchall():
        amt = D(e["amount"])
        tol = max(Decimal(1), amt * Decimal("0.02"))
        lo = (date.fromisoformat(e["executed_on"]) - timedelta(days=5)).isoformat()
        hi = (date.fromisoformat(e["executed_on"]) + timedelta(days=5)).isoformat()
        for tx in conn.execute("SELECT * FROM transactions WHERE kind IN ('buy','sell') AND source='csv' AND trade_date BETWEEN ? AND ? "
                              "AND (? IS NULL OR instrument_id=?) AND id NOT IN (SELECT matched_txn_id FROM executions WHERE matched_txn_id IS NOT NULL)",
                              (lo, hi, e["instrument_id"], e["instrument_id"])).fetchall():
            if abs(abs(D(tx["amount"])) - amt) <= tol:
                conn.execute("UPDATE executions SET matched_txn_id=? WHERE id=?", (tx["id"], e["id"]))
                n += 1
                break
    return n


def log(conn: sqlite3.Connection) -> list[dict]:
    out = []
    for r in conn.execute("SELECT * FROM reviews ORDER BY review_date DESC, version DESC"):
        d = _row(r)
        d["decisions"] = decisions_of(conn, r["id"])
        head = d["decisions"][-1] if d["decisions"] else None
        d["head_decision"] = head
        out.append(d)
    return out
