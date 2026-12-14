"""Exposición por emisor: directa + look-through. El patrimonio no se duplica (un ETF sigue siendo una posición)."""
import sqlite3
from decimal import Decimal

from .money import ZERO, D, s


def issuer_exposure(conn: sqlite3.Connection, snap: dict) -> dict:
    total = D(snap["total"])
    acc: dict[str, dict] = {}
    notes: list[str] = []
    for p in snap["positions"]:
        if p["value"] is None:
            continue
        v = D(p["value"])
        if p["kind"] != "etf" and p["issuer"]:
            e = acc.setdefault(p["issuer"], {"direct": ZERO, "indirect": ZERO, "via": [], "partial": False})
            e["direct"] += v
        elif p["kind"] == "etf":
            meta = conn.execute("SELECT * FROM composition_meta WHERE etf_id=?", (p["instrument_id"],)).fetchone()
            comp = conn.execute("SELECT issuer, weight, as_of FROM etf_composition WHERE etf_id=? AND as_of=(SELECT MAX(as_of) FROM "
                                "etf_composition WHERE etf_id=? AND as_of<=?)", (p["instrument_id"], p["instrument_id"], snap["as_of"])).fetchall()
            coverage = D(meta["coverage"]) if meta else Decimal(0)
            if meta is None:
                notes.append(f"{p['symbol']}: sin composición; exposición indirecta desconocida")
            elif coverage < 1:
                notes.append(f"{p['symbol']}: composición parcial ({int(coverage * 100)} % del NAV); exposición indirecta es un mínimo")
            for c in comp:
                e = acc.setdefault(c["issuer"], {"direct": ZERO, "indirect": ZERO, "via": [], "partial": False})
                part = v * D(c["weight"])
                e["indirect"] += part
                e["via"].append({"symbol": p["symbol"], "value": s(part), "composition_as_of": c["as_of"]})
                if coverage < 1:
                    e["partial"] = True
    rows = []
    for issuer, e in acc.items():
        tot = e["direct"] + e["indirect"]
        rows.append({"issuer": issuer, "direct": s(e["direct"]), "indirect": s(e["indirect"]), "total": s(tot),
                     "pct_of_total": str((tot / total).quantize(Decimal("0.0001"))) if total else "0",
                     "partial": e["partial"], "via": e["via"]})
    rows.sort(key=lambda r: D(r["total"]), reverse=True)
    return {"total_nav": s(total), "issuers": rows, "notes": notes,
            "note_nav": "Patrimonio sin duplicar: la exposición indirecta es una vista, no se suma al total."}


def issuer_after_buy(conn: sqlite3.Connection, snap: dict, instrument_id: int, amount: Decimal, as_of: str) -> dict[str, Decimal]:
    """Exposición por emisor tras comprar `amount` del instrumento (el total no cambia: efectivo → posición)."""
    inst = conn.execute("SELECT * FROM instruments WHERE id=?", (instrument_id,)).fetchone()
    base = {r["issuer"]: D(r["total"]) for r in issuer_exposure(conn, snap)["issuers"]}
    if inst["kind"] != "etf":
        if inst["issuer"]:
            base[inst["issuer"]] = base.get(inst["issuer"], ZERO) + amount
        return base
    comp = conn.execute("SELECT issuer, weight FROM etf_composition WHERE etf_id=? AND as_of=(SELECT MAX(as_of) FROM "
                        "etf_composition WHERE etf_id=? AND as_of<=?)", (instrument_id, instrument_id, as_of)).fetchall()
    for c in comp:
        base[c["issuer"]] = base.get(c["issuer"], ZERO) + amount * D(c["weight"])
    return base
