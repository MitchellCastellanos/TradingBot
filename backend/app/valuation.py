"""Valoración y snapshot. Fechas separadas: posición, precio, FX, consulta."""
import sqlite3
from datetime import date
from decimal import Decimal

from . import ledger
from .money import ZERO, D, s, sq

DEFAULT_FRESHNESS_DAYS = {"stock": 5, "etf": 5, "crypto": 3}


def latest_price(conn: sqlite3.Connection, instrument_id: int, as_of: str) -> sqlite3.Row | None:
    return conn.execute("SELECT * FROM prices WHERE instrument_id=? AND price_date<=? ORDER BY price_date DESC LIMIT 1",
                        (instrument_id, as_of)).fetchone()


def latest_fx(conn: sqlite3.Connection, base: str, quote: str, as_of: str) -> sqlite3.Row | None:
    return conn.execute("SELECT * FROM fx_rates WHERE base=? AND quote=? AND rate_date<=? ORDER BY rate_date DESC LIMIT 1",
                        (base, quote, as_of)).fetchone()


def age_days(d: str, as_of: str) -> int:
    return (date.fromisoformat(as_of) - date.fromisoformat(d)).days


def committed_total(conn: sqlite3.Connection, as_of: str) -> Decimal:
    rows = conn.execute("SELECT amount FROM commitments WHERE status='active' AND (due_date IS NULL OR due_date>=?)",
                        (as_of,)).fetchall()
    return sum((D(r["amount"]) for r in rows), ZERO)


def value_position(conn: sqlite3.Connection, p: dict, as_of: str, freshness: dict | None = None) -> dict:
    fresh = {**DEFAULT_FRESHNESS_DAYS, **(freshness or {})}
    inst = conn.execute("SELECT * FROM instruments WHERE id=?", (p["instrument_id"],)).fetchone()
    pr = latest_price(conn, p["instrument_id"], as_of)
    out = {"account_id": p["account_id"], "instrument_id": inst["id"], "symbol": inst["symbol"], "market": inst["market"],
           "currency": inst["currency"], "name": inst["name"], "kind": inst["kind"], "mandate": inst["mandate"],
           "issuer": inst["issuer"], "qty": sq(p["qty"]), "position_date": p["last_date"],
           "cost": s(p["cost"]) if p["cost_known"] else None, "cost_known": p["cost_known"],
           "realized": s(p["realized"]) if p["cost_known"] else None,
           "price": None, "price_date": None, "price_age_days": None, "queried_at": None,
           "fx_rate": None, "fx_date": None, "fx_age_days": None, "value": None, "unrealized": None,
           "stale": False, "missing": False}
    if pr is None:
        out["missing"] = True
        return out
    price = D(pr["price"])
    out.update(price=str(price), price_date=pr["price_date"], queried_at=pr["queried_at"],
               price_age_days=age_days(pr["price_date"], as_of))
    fx = Decimal(1)
    if inst["currency"] != "CAD":
        fr = latest_fx(conn, inst["currency"], "CAD", as_of)
        if fr is None:
            out["missing"] = True
            return out
        fx = D(fr["rate"])
        out.update(fx_rate=str(fx), fx_date=fr["rate_date"], fx_age_days=age_days(fr["rate_date"], as_of))
    val = p["qty"] * price * fx
    out["value"] = s(val)
    if p["cost_known"]:
        out["unrealized"] = s(val - p["cost"])
    limit = fresh[inst["kind"]]
    out["stale"] = out["price_age_days"] > limit or (out["fx_age_days"] or 0) > limit
    return out


def build_snapshot(conn: sqlite3.Connection, as_of: str, freshness: dict | None = None,
                   committed_override: Decimal | None = None) -> dict:
    """Patrimonio al `as_of`. Efectivo liquidado vs pendiente; comprometido; invertible = liquidado − comprometido (≥0)."""
    cash = ledger.cash_by_account(conn, as_of)
    settled = sum((c.settled for c in cash.values()), ZERO)
    pending = sum((c.pending for c in cash.values()), ZERO)
    committed = committed_total(conn, as_of) if committed_override is None else committed_override
    investable = max(settled - committed, ZERO)
    pos = [value_position(conn, p, as_of, freshness) for p in ledger.positions(conn, as_of)]
    pos_total = sum((D(p["value"]) for p in pos if p["value"] is not None), ZERO)
    total = settled + pending + pos_total
    return {
        "as_of": as_of,
        "cash_settled": s(settled), "cash_pending": s(pending), "committed": s(committed), "investable": s(investable),
        "positions_value": s(pos_total), "total": s(total),
        "positions": pos,
        "flags": {"stale": [p["symbol"] for p in pos if p["stale"]], "missing": [p["symbol"] for p in pos if p["missing"]],
                  "unknown_cost": [p["symbol"] for p in pos if not p["cost_known"]],
                  "partial": any(p["missing"] for p in pos)},
    }
