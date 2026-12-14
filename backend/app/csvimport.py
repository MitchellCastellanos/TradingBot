"""Importador CSV normalizado. El CSV es DATO, nunca instrucción. Vista previa → confirmación atómica e idempotente."""
import csv
import hashlib
import io
import json
import sqlite3
import uuid
from collections import Counter
from datetime import date, timedelta
from decimal import Decimal

from . import ledger, reviews
from .db import audit, now_utc
from .money import ZERO, D, s

MAX_BYTES = 262_144
MAX_ROWS = 2_000
MAX_FIELD = 200
MAX_OPEN_PREVIEWS = 20
COLUMNS = ["external_id", "owner", "account", "platform", "date", "settle_date", "type", "symbol", "market", "currency",
           "kind", "quantity", "amount", "fee", "link_id", "note"]
REQUIRED = {"owner", "account", "platform", "date", "type", "amount"}
TYPES = set(ledger.KINDS) - {"opening"} | {"opening"}
FORMULA_CHARS = ("=", "+", "-", "@", "\t", "\r")


TEMPLATE = (",".join(COLUMNS) + "\n"
            "EJ-001,Hogar,Cuenta principal,Plataforma ficticia,2026-01-05,2026-01-05,contribution,,,CAD,,,500.00,,,Aporte de ejemplo\n"
            "EJ-002,Hogar,Cuenta principal,Plataforma ficticia,2026-01-06,2026-01-08,buy,ETFX,TSX,CAD,etf,10,-250.00,0.00,,Compra de ejemplo (ficticia)\n")


class ImportError_(ValueError):
    pass


class Stale(ImportError_):
    pass


def _clean(v: str | None) -> str:
    v = (v or "").strip()
    return "".join(ch for ch in v if ch.isprintable())[:MAX_FIELD]


def parse(text: str) -> tuple[list[dict], list[str]]:
    if len(text.encode("utf-8")) > MAX_BYTES:
        raise ImportError_(f"Archivo demasiado grande (máx. {MAX_BYTES // 1024} KB).")
    if "\x00" in text:
        raise ImportError_("Archivo inválido: contiene bytes nulos.")
    text = text.lstrip("﻿")
    rdr = csv.DictReader(io.StringIO(text), strict=True)
    if not rdr.fieldnames:
        raise ImportError_("Archivo vacío o sin encabezado.")
    names = [(f or "").strip().lower() for f in rdr.fieldnames]
    missing = REQUIRED - set(names)
    if missing:
        raise ImportError_("Faltan columnas obligatorias: " + ", ".join(sorted(missing)))
    warnings = ["Columna ignorada: " + n for n in names if n not in COLUMNS]
    rdr.fieldnames = names
    rows = []
    try:
        for i, raw in enumerate(rdr, start=2):
            if len(rows) >= MAX_ROWS:
                raise ImportError_(f"Demasiadas filas (máx. {MAX_ROWS}).")
            rows.append({"line": i, **{c: _clean(raw.get(c)) for c in COLUMNS}})
    except csv.Error as e:
        raise ImportError_(f"CSV mal formado: {e}") from e
    if not rows:
        raise ImportError_("El archivo no tiene filas.")
    return rows, warnings


def _validate(r: dict, today: str) -> tuple[dict | None, str | None]:
    t = r["type"].lower()
    if t not in TYPES:
        return None, f"tipo no soportado: {r['type'] or '(vacío)'}"
    for f in ("owner", "account", "platform"):
        if not r[f]:
            return None, f"falta {f}"
    try:
        td = ledger.iso(r["date"])
        sd = ledger.iso(r["settle_date"] or r["date"])
        if date.fromisoformat(td) > date.fromisoformat(today) + timedelta(days=1):
            return None, "fecha futura"
        if sd < td:
            return None, "fecha de liquidación anterior a la operación"
        amount = D(r["amount"])
        qty = D(r["quantity"]) if r["quantity"] else ZERO
        fee = abs(D(r["fee"])) if r["fee"] else ZERO
    except (ValueError, ledger.LedgerError) as e:
        return None, str(e)
    if r["currency"] and r["currency"].upper() != "CAD":
        return None, "moneda no soportada en M1 (solo CAD)"
    if qty < 0 or fee < 0:
        return None, "cantidad o comisión negativa"
    exp = ledger.CASH_SIGN.get(t)
    if exp is not None and amount != 0 and (amount > 0) != (exp > 0):
        return None, f"el signo del monto no corresponde a «{t}»"
    if t in ("buy", "sell") and (not r["symbol"] or qty <= 0 or not r["market"]):
        return None, "compra/venta requiere símbolo, mercado y cantidad > 0"
    if t in ("transfer_in", "transfer_out") and not r["link_id"]:
        return None, "traslado sin link_id (no se puede conciliar)"
    if r["kind"] and r["kind"].lower() not in ("stock", "etf", "crypto"):
        return None, "kind inválido (stock, etf o crypto)"
    return {"type": t, "trade_date": td, "settle_date": sd, "amount": amount, "qty": qty, "fee": fee}, None


def _acct(conn: sqlite3.Connection, r: dict) -> int | None:
    a = conn.execute("SELECT id FROM accounts WHERE owner=? AND platform=? AND name=?", (r["owner"], r["platform"], r["account"])).fetchone()
    return a["id"] if a else None


def _inst(conn: sqlite3.Connection, r: dict) -> int | None:
    if not r["symbol"]:
        return None
    i = conn.execute("SELECT id FROM instruments WHERE symbol=? AND market=? AND currency='CAD'", (r["symbol"], r["market"])).fetchone()
    return i["id"] if i else None


def _fp(r: dict, n: dict) -> str:
    return "|".join([r["owner"], r["platform"], r["account"], n["trade_date"], n["type"], r["symbol"], r["market"], s(n["qty"]), s(n["amount"])])


def _ledger_fps(conn: sqlite3.Connection) -> tuple[Counter, dict]:
    cnt: Counter = Counter()
    src: dict[str, Counter] = {}
    for t in conn.execute("SELECT t.*, a.owner, a.platform, a.name AS acc, i.symbol, i.market FROM transactions t JOIN accounts a ON a.id=t.account_id "
                          "LEFT JOIN instruments i ON i.id=t.instrument_id WHERE t.kind<>'fee' OR t.parent_id IS NULL"):
        fp = "|".join([t["owner"], t["platform"], t["acc"], t["trade_date"], t["kind"], t["symbol"] or "", t["market"] or "",
                       s(D(t["quantity"])), s(D(t["amount"]))])
        cnt[fp] += 1
        src.setdefault(fp, Counter())[t["source"]] += 1
    return cnt, src


def preview(conn: sqlite3.Connection, text: str, source_name: str, today: str, coverage: str = "unknown") -> dict:
    rows, warnings = parse(text)
    cnt, src = _ledger_fps(conn)
    remaining = Counter(cnt)
    seen_ids: set[tuple] = set()
    out: list[dict] = []
    for r in rows:
        n, err = _validate(r, today)
        row = {"line": r["line"], "raw": r}
        if err:
            row.update(status="invalid", reason=err)
            out.append(row)
            continue
        fp = _fp(r, n)
        aid = _acct(conn, r)
        row["fp"] = fp
        row["account_is_new"] = aid is None
        if r["symbol"]:
            iid = _inst(conn, r)
            row["instrument_is_new"] = iid is None
            if iid is None and not r["kind"]:
                row.update(status="invalid", reason="instrumento nuevo: indica kind (stock, etf o crypto)")
                out.append(row)
                continue
        key = (aid, r["external_id"]) if r["external_id"] else None
        if key and key in seen_ids:
            row.update(status="invalid", reason="external_id repetido dentro del archivo")
        elif key and aid is not None and conn.execute("SELECT 1 FROM transactions WHERE account_id=? AND external_id=?", (aid, r["external_id"])).fetchone():
            same = conn.execute("SELECT trade_date,amount,kind FROM transactions WHERE account_id=? AND external_id=?", (aid, r["external_id"])).fetchone()
            if same["trade_date"] == n["trade_date"] and D(same["amount"]) == n["amount"] and same["kind"] == n["type"]:
                row.update(status="duplicate", reason="mismo ID ya importado")
            else:
                row.update(status="ambiguous", reason="el mismo ID existe con datos distintos")
        elif not r["external_id"] and remaining[fp] > 0:
            remaining[fp] -= 1
            only_csv = set(src.get(fp, {})) <= {"csv"}
            row.update(status="duplicate" if only_csv else "ambiguous",
                       reason="ya existe una fila idéntica importada" if only_csv else "coincide con un registro manual: ¿es el mismo movimiento?")
        else:
            row.update(status="new", reason="nueva")
        if key:
            seen_ids.add(key)
        row["n"] = {"type": n["type"], "trade_date": n["trade_date"], "settle_date": n["settle_date"], "amount": s(n["amount"]),
                    "qty": str(n["qty"]), "fee": s(n["fee"])}
        out.append(row)
    summary = _summarize(conn, out, warnings, coverage, today)
    # cuota acotada de vistas previas abiertas (SEC-05)
    conn.execute("DELETE FROM import_previews WHERE status='open' AND id NOT IN (SELECT id FROM import_previews WHERE status='open' ORDER BY created_at DESC LIMIT ?)",
                 (MAX_OPEN_PREVIEWS - 1,))
    pid = uuid.uuid4().hex
    conn.execute("INSERT INTO import_previews(id,created_at,content_sha,ledger_stamp,source_name,rows_json,summary_json) VALUES(?,?,?,?,?,?,?)",
                 (pid, now_utc(), hashlib.sha256(text.encode()).hexdigest(), ledger.stamp(conn), _clean(source_name) or "archivo.csv",
                  json.dumps(out), json.dumps(summary)))
    return {"preview_id": pid, "summary": summary, "rows": [_public(r) for r in out]}


def _public(r: dict) -> dict:
    return {"line": r["line"], "status": r["status"], "reason": r["reason"], "type": r["raw"]["type"], "date": r["raw"]["date"],
            "account": r["raw"]["account"], "symbol": r["raw"]["symbol"], "quantity": r["raw"]["quantity"], "amount": r["raw"]["amount"],
            "account_is_new": r.get("account_is_new", False), "instrument_is_new": r.get("instrument_is_new", False)}


def _summarize(conn: sqlite3.Connection, rows: list[dict], warnings: list[str], coverage: str, today: str) -> dict:
    by_status = Counter(r["status"] for r in rows)
    new = [r for r in rows if r["status"] in ("new", "ambiguous")]
    by_acct_type: dict[str, dict] = {}
    proj: dict[str, Decimal] = {}
    for r in new:
        k = f"{r['raw']['account']} · {r['n']['type']}"
        e = by_acct_type.setdefault(k, {"count": 0, "amount": ZERO})
        e["count"] += 1
        e["amount"] += D(r["n"]["amount"])
        a = r["raw"]["account"]
        proj[a] = proj.get(a, ZERO) + D(r["n"]["amount"]) - D(r["n"]["fee"])
    cash = ledger.cash_by_account(conn, today)
    names = {a["name"]: a["id"] for a in conn.execute("SELECT id,name FROM accounts")}
    projected = {a: s(v + (cash[names[a]].settled if a in names and names[a] in cash else ZERO)) for a, v in proj.items()}
    dates = sorted(r["n"]["trade_date"] for r in new)
    costs = sum((D(r["n"]["fee"]) for r in new), ZERO)
    return {"counts": dict(by_status), "by_account_type": {k: {"count": v["count"], "amount": s(v["amount"])} for k, v in by_acct_type.items()},
            "date_range": [dates[0], dates[-1]] if dates else None, "fees_total": s(costs), "projected_cash": projected,
            "negative_cash": [a for a, v in projected.items() if D(v) < 0],
            "coverage": {"unknown": "Cobertura desconocida: no se sabe si el archivo es completo.", "partial": "Actividad parcial: puede faltar historial.",
                         "complete": "Estado completo declarado por el usuario."}.get(coverage, "Cobertura desconocida."),
            "warnings": warnings}


def confirm(conn: sqlite3.Connection, preview_id: str, resolutions: dict[str, str] | None = None, fail_after: int | None = None) -> dict:
    """Atómico e idempotente. `fail_after` solo lo usan las pruebas para simular un fallo parcial."""
    resolutions = resolutions or {}
    conn.execute("BEGIN IMMEDIATE")
    try:
        p = conn.execute("SELECT * FROM import_previews WHERE id=?", (preview_id,)).fetchone()
        if not p:
            raise ImportError_("Vista previa no encontrada o vencida.")
        if p["status"] == "confirmed":
            conn.execute("ROLLBACK")
            return {**json.loads(p["result_json"]), "already_applied": True}
        if p["ledger_stamp"] != ledger.stamp(conn):
            raise Stale("La vista previa quedó obsoleta: el libro cambió después. Vuelve a generar la vista previa.")
        rows = json.loads(p["rows_json"])
        todo = []
        for r in rows:
            if r["status"] == "new":
                todo.append(r)
            elif r["status"] == "ambiguous":
                res = resolutions.get(str(r["line"]))
                if res not in ("add", "skip"):
                    raise ImportError_(f"Fila {r['line']} ambigua: elige «añadir» u «omitir».")
                if res == "add":
                    todo.append(r)
        batch = conn.execute("INSERT INTO import_batches(preview_id,created_at,row_count,source_name) VALUES(?,?,?,?)",
                             (preview_id, now_utc(), len(todo), p["source_name"])).lastrowid
        inserted = 0
        for r in todo:
            raw, n = r["raw"], r["n"]
            aid = _acct(conn, raw) or int(conn.execute("INSERT INTO accounts(name,platform,owner,type) VALUES(?,?,?,'no_registrada')",
                                                       (raw["account"], raw["platform"], raw["owner"])).lastrowid or 0)
            iid = _inst(conn, raw)
            if raw["symbol"] and iid is None:
                iid = int(conn.execute("INSERT INTO instruments(symbol,market,currency,name,kind,mandate) VALUES(?,?,'CAD',?,?,?)",
                                       (raw["symbol"], raw["market"], raw["symbol"], raw["kind"].lower(),
                                        "tactical" if raw["kind"].lower() == "crypto" else "long_term")).lastrowid or 0)
            amount, qty, fee = D(n["amount"]), D(n["qty"]), D(n["fee"])
            tid = ledger.add_tx(conn, account_id=aid, kind=n["type"], trade_date=n["trade_date"], settle_date=n["settle_date"], amount=amount,
                                instrument_id=iid, quantity=qty, cost=(-amount if n["type"] == "buy" else None),
                                cost_known=n["type"] != "opening", external_id=raw["external_id"] or None, source="csv", batch_id=batch,
                                link_id=raw["link_id"] or None, note=raw["note"] or None)
            if fee > 0:
                ledger.add_tx(conn, account_id=aid, kind="fee", trade_date=n["trade_date"], settle_date=n["settle_date"], amount=-fee,
                              source="csv", batch_id=batch, parent_id=tid)
            inserted += 1
            if fail_after is not None and inserted >= fail_after:
                raise RuntimeError("fallo simulado")
        matched = reviews.reconcile(conn)
        result = {"inserted": inserted, "skipped": len(rows) - inserted, "batch_id": batch, "reconciled_executions": matched, "already_applied": False}
        conn.execute("UPDATE import_previews SET status='confirmed', result_json=? WHERE id=?", (json.dumps(result), preview_id))
        audit(conn, "import.confirm", f"rows={inserted}")
        conn.execute("COMMIT")
        return result
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise


def safe_cell(v: object) -> str:
    t = "" if v is None else str(v)
    return "'" + t if t.startswith(FORMULA_CHARS) else t


def export_csv(conn: sqlite3.Connection) -> str:
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(["id", "owner", "account", "platform", "date", "settle_date", "type", "symbol", "market", "quantity", "amount", "source", "external_id", "note"])
    for t in conn.execute("SELECT t.*, a.owner, a.platform, a.name AS acc, i.symbol, i.market FROM transactions t JOIN accounts a ON a.id=t.account_id "
                          "LEFT JOIN instruments i ON i.id=t.instrument_id ORDER BY t.trade_date, t.id"):
        w.writerow([safe_cell(x) for x in (t["id"], t["owner"], t["acc"], t["platform"], t["trade_date"], t["settle_date"], t["kind"], t["symbol"],
                                           t["market"], t["quantity"], t["amount"], t["source"], t["external_id"], t["note"])])
    return buf.getvalue()
