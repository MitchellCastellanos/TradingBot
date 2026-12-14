"""Libro contable único. Efectos en efectivo firmados (CAD). Comisiones = filas `fee` separadas."""
import sqlite3
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from .db import now_utc
from .money import ZERO, D, s, sq

KINDS = ("opening", "contribution", "withdrawal", "buy", "sell", "dividend", "fee", "transfer_in", "transfer_out")
# signo esperado del efecto en efectivo por tipo (None = libre)
CASH_SIGN = {"contribution": 1, "withdrawal": -1, "buy": -1, "sell": 1, "dividend": 1, "fee": -1,
             "transfer_in": 1, "transfer_out": -1}
EXTERNAL = ("contribution", "withdrawal")


class LedgerError(ValueError):
    pass


def iso(d: str) -> str:
    try:
        return date.fromisoformat(d).isoformat()
    except ValueError as e:
        raise LedgerError(f"fecha inválida: {d!r}") from e


def add_tx(conn: sqlite3.Connection, *, account_id: int, kind: str, trade_date: str, amount: Decimal | str,
           settle_date: str | None = None, instrument_id: int | None = None, quantity: Decimal | str = "0",
           cost: Decimal | str | None = None, cost_known: bool = True, external_id: str | None = None,
           source: str = "manual", batch_id: int | None = None, link_id: str | None = None,
           parent_id: int | None = None, note: str | None = None, statement_date: str | None = None) -> int:
    if kind not in KINDS:
        raise LedgerError(f"tipo no válido: {kind}")
    amount, quantity = D(amount), D(quantity)
    sign = CASH_SIGN.get(kind)
    if sign is not None and amount != 0 and (amount > 0) != (sign > 0):
        raise LedgerError(f"{kind}: el signo del monto no coincide con el tipo")
    if kind in ("buy", "sell") and (instrument_id is None or quantity <= 0):
        raise LedgerError(f"{kind} requiere instrumento y cantidad positiva")
    if kind == "opening" and instrument_id is None and quantity != 0:
        raise LedgerError("apertura de efectivo no lleva cantidad")
    td = iso(trade_date)
    sd = iso(settle_date or trade_date)
    cur = conn.execute(
        "INSERT INTO transactions(account_id,kind,trade_date,settle_date,statement_date,instrument_id,quantity,amount,"
        "cost,cost_known,external_id,source,batch_id,link_id,parent_id,note,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (account_id, kind, td, sd, statement_date, instrument_id, sq(quantity), s(amount),
         None if cost is None else s(D(cost)), 1 if cost_known else 0, external_id, source, batch_id, link_id,
         parent_id, note, now_utc()))
    return int(cur.lastrowid or 0)


def reinvest(conn: sqlite3.Connection, *, account_id: int, trade_date: str, instrument_id: int,
             quantity: Decimal | str, amount: Decimal | str, link_id: str) -> tuple[int, int]:
    """Reinversión: dividendo + compra relacionados con el mismo dinero; sin aporte externo."""
    amt = abs(D(amount))
    d = add_tx(conn, account_id=account_id, kind="dividend", trade_date=trade_date, amount=amt,
               instrument_id=instrument_id, link_id=link_id, source="manual")
    b = add_tx(conn, account_id=account_id, kind="buy", trade_date=trade_date, amount=-amt, quantity=quantity,
               instrument_id=instrument_id, cost=amt, link_id=link_id, source="manual")
    return d, b


def transfer(conn: sqlite3.Connection, *, from_account: int, to_account: int, trade_date: str,
             amount: Decimal | str, link_id: str) -> tuple[int, int]:
    amt = abs(D(amount))
    o = add_tx(conn, account_id=from_account, kind="transfer_out", trade_date=trade_date, amount=-amt, link_id=link_id)
    i = add_tx(conn, account_id=to_account, kind="transfer_in", trade_date=trade_date, amount=amt, link_id=link_id)
    return o, i


def stamp(conn: sqlite3.Connection) -> str:
    n, m = conn.execute("SELECT COUNT(*), COALESCE(MAX(id),0) FROM transactions").fetchone()
    return f"{n}:{m}"


def rows_asof(conn: sqlite3.Connection, as_of: str) -> list[sqlite3.Row]:
    return conn.execute("SELECT * FROM transactions WHERE trade_date<=? ORDER BY trade_date,id", (as_of,)).fetchall()


@dataclass
class Cash:
    settled: Decimal = ZERO
    pending: Decimal = ZERO


def cash_by_account(conn: sqlite3.Connection, as_of: str) -> dict[int, Cash]:
    out: dict[int, Cash] = {}
    for r in rows_asof(conn, as_of):
        c = out.setdefault(r["account_id"], Cash())
        amt = D(r["amount"])
        if r["settle_date"] <= as_of:
            c.settled += amt
        else:
            c.pending += amt
    return out


def positions(conn: sqlite3.Connection, as_of: str) -> list[dict]:
    """Costo promedio por (cuenta, instrumento). Costo desconocido => unrealized desconocido."""
    book: dict[tuple[int, int], dict] = {}
    fees: dict[int, Decimal] = {}
    rows = rows_asof(conn, as_of)
    for r in rows:
        if r["kind"] == "fee" and r["parent_id"]:
            fees[r["parent_id"]] = fees.get(r["parent_id"], ZERO) + (-D(r["amount"]))
    for r in rows:
        if r["instrument_id"] is None or r["kind"] not in ("opening", "buy", "sell"):
            continue
        k = (r["account_id"], r["instrument_id"])
        p = book.setdefault(k, {"account_id": k[0], "instrument_id": k[1], "qty": ZERO, "cost": ZERO,
                                "cost_known": True, "realized": ZERO, "last_date": r["trade_date"]})
        q = D(r["quantity"])
        p["last_date"] = r["trade_date"]
        if r["kind"] in ("opening", "buy"):
            p["qty"] += q
            if r["cost"] is None or not r["cost_known"]:
                p["cost_known"] = False
            else:
                p["cost"] += D(r["cost"]) + fees.get(r["id"], ZERO)
        else:  # sell
            if q > p["qty"]:
                raise LedgerError("venta mayor que la posición")
            avg = (p["cost"] / p["qty"]) if p["qty"] else ZERO
            proceeds = D(r["amount"]) - fees.get(r["id"], ZERO)
            if p["cost_known"]:
                p["realized"] += proceeds - avg * q
            p["cost"] -= avg * q
            p["qty"] -= q
    return [p for p in book.values() if p["qty"] != 0]


def external_flows(conn: sqlite3.Connection, start_excl: str, end_incl: str) -> dict:
    """Flujos externos en (start, end]. Un traslado conciliado (ambos extremos) NO es flujo externo."""
    rows = conn.execute("SELECT * FROM transactions WHERE trade_date>? AND trade_date<=? ORDER BY trade_date,id",
                        (start_excl, end_incl)).fetchall()
    contrib = withdraw = unrec_in = unrec_out = ZERO
    unreconciled = 0
    items = []
    for r in rows:
        a = D(r["amount"])
        if r["kind"] == "contribution":
            contrib += a
            items.append((r["trade_date"], a))
        elif r["kind"] == "withdrawal":
            withdraw += -a
            items.append((r["trade_date"], a))
        elif r["kind"] in ("transfer_in", "transfer_out"):
            pair = conn.execute("SELECT COUNT(*) FROM transactions WHERE link_id=? AND kind IN ('transfer_in','transfer_out')",
                                (r["link_id"],)).fetchone()[0] if r["link_id"] else 0
            if pair < 2:
                unreconciled += 1
                items.append((r["trade_date"], a))
                if a > 0:
                    unrec_in += a
                else:
                    unrec_out += -a
    return {"contributions": contrib + unrec_in, "withdrawals": withdraw + unrec_out, "unreconciled": unreconciled,
            "items": items}


def result_cad(v_start: Decimal, v_end: Decimal, contributions: Decimal, withdrawals: Decimal) -> Decimal:
    """Resultado = saldo final − saldo inicial − aportes externos + retiros externos."""
    return v_end - v_start - contributions + withdrawals


def modified_dietz(v_start: Decimal, v_end: Decimal, items: list[tuple[str, Decimal]], start: str, end: str) -> Decimal | None:
    """Retorno con flujos ponderados por tiempo. None si el denominador no es defendible."""
    d0, d1 = date.fromisoformat(start), date.fromisoformat(end)
    span = (d1 - d0).days
    if span <= 0:
        return None
    net = sum((a for _, a in items), ZERO)
    wsum = ZERO
    for dt, a in items:
        w = Decimal((d1 - date.fromisoformat(dt)).days) / Decimal(span)
        wsum += a * w
    denom = v_start + wsum
    if denom <= 0:
        return None
    return (v_end - v_start - net) / denom
