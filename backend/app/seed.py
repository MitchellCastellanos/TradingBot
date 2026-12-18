"""Fixture DEMO (cifras 100 % ficticias). Resultados esperados congelados en fixtures/expected_demo.json."""
import json
import sqlite3
from decimal import Decimal

from . import db, ledger, reviews
from .db import now_utc

W0, W1, W2 = "2026-11-30", "2026-12-07", "2026-12-14"
Q = "2026-12-07T13:00:00Z"

POLICY = {"issuer_cap_pct": "0.25", "min_action_cad": "100", "max_action_fraction": "0.5", "est_cost_bps": "50",
          "tactical_budget_cad": "400", "scenario_pcts": {"adverse": "-0.15", "base": "0.03", "favorable": "0.10"},
          "freshness_days": {"stock": 5, "etf": 5, "crypto": 3}}

PROFILE = {"nota": "Perfil ficticio de demostración",
           "goals": [
               {"name": "Reserva y gastos próximos", "bucket": "spending", "horizon": "0–12 meses", "liquidity": "alta", "reference": "Efectivo",
                "instruments": "Efectivo", "max_size": "—", "concentration": "—", "tolerable_loss": "CAD 0", "emotional": "baja", "review_event": "Cambia una fecha de gasto"},
               {"name": "Patrimonio de largo plazo", "bucket": "long_term", "horizon": "10+ años", "liquidity": "media", "reference": "Mantener posiciones + efectivo",
                "instruments": "Acciones, ETFs", "max_size": "CAD 300 por semana", "concentration": "25 % por emisor", "tolerable_loss": "CAD 600", "emotional": "media", "review_event": "Emisor > 25 %"},
               {"name": "Capital táctico / cripto", "bucket": "tactical", "horizon": "1–3 años", "liquidity": "media", "reference": "Efectivo",
                "instruments": "Cripto spot", "max_size": "CAD 400 en total", "concentration": "—", "tolerable_loss": "CAD 400", "emotional": "alta", "review_event": "Presupuesto táctico agotado"}]}


def _instrument(conn: sqlite3.Connection, symbol: str, market: str, name: str, kind: str, mandate="long_term", issuer: str | None = None,
                currency: str = "CAD") -> int:
    r = conn.execute("SELECT id FROM instruments WHERE symbol=? AND market=? AND currency=?", (symbol, market, currency)).fetchone()
    if r:
        return int(r["id"])
    return int(conn.execute("INSERT INTO instruments(symbol,market,currency,name,kind,mandate,issuer) VALUES(?,?,?,?,?,?,?)",
                            (symbol, market, currency, name, kind, mandate, issuer)).lastrowid or 0)


def _price(conn: sqlite3.Connection, iid: int, price: str, day: str) -> None:
    conn.execute("INSERT OR REPLACE INTO prices(instrument_id,price,price_date,queried_at,source) VALUES(?,?,?,?,?)",
                 (iid, price, day, f"{day}T13:00:00Z", "fixture"))


def seed_demo(conn: sqlite3.Connection) -> dict:
    conn.execute("BEGIN IMMEDIATE")
    try:
        main = conn.execute("INSERT INTO accounts(name,platform,owner,type) VALUES('Cuenta principal','Plataforma ficticia','Hogar (ficticio)','no_registrada')").lastrowid
        cry = conn.execute("INSERT INTO accounts(name,platform,owner,type) VALUES('Cripto manual','Entrada manual','Hogar (ficticio)','no_registrada')").lastrowid
        acme = _instrument(conn, "ACME", "TSX", "ACME Corp (ficticia)", "stock", issuer="ACME")
        etfa = _instrument(conn, "ETFA", "TSX", "ETF A ficticio", "etf")
        etfb = _instrument(conn, "ETFB", "TSX", "ETF B ficticio", "etf")
        etfc = _instrument(conn, "ETFC", "TSX", "ETF C ficticio (mercado amplio)", "etf")
        btc = _instrument(conn, "BTC", "Spot", "Bitcoin spot (manual)", "crypto", mandate="tactical")
        for iid, rows in ((etfa, {"ACME": "0.10", "BETA": "0.08"}), (etfb, {"ACME": "0.20", "DELTA": "0.10"}),
                          (etfc, {"ACME": "0.05", "BETA": "0.05", "EPSILON": "0.04"})):
            for iss, w in rows.items():
                conn.execute("INSERT INTO etf_composition(etf_id,issuer,weight,as_of) VALUES(?,?,?,?)", (iid, iss, w, W0))
            conn.execute("INSERT INTO composition_meta VALUES(?,?,?)", (iid, W0, "1"))
        for day in (W0, W1):
            for iid, p in ((acme, "15.00"), (etfa, "20.00"), (etfb, "7.00"), (etfc, "25.00"), (btc, "70000")):
                _price(conn, iid, p, day)
        # apertura 2026-11-30 (costo de BTC desconocido a propósito)
        ledger.add_tx(conn, account_id=main, kind="opening", trade_date=W0, amount="1050", note="Saldo inicial de efectivo", source="demo")
        ledger.add_tx(conn, account_id=main, kind="opening", trade_date=W0, amount="0", instrument_id=acme, quantity="40", cost="560", source="demo")
        ledger.add_tx(conn, account_id=main, kind="opening", trade_date=W0, amount="0", instrument_id=etfa, quantity="50", cost="950", source="demo")
        ledger.add_tx(conn, account_id=main, kind="opening", trade_date=W0, amount="0", instrument_id=etfb, quantity="100", cost="720", source="demo")
        ledger.add_tx(conn, account_id=cry, kind="opening", trade_date=W0, amount="0", instrument_id=btc, quantity="0.005", cost=None, cost_known=False, source="manual")
        ledger.add_tx(conn, account_id=main, kind="contribution", trade_date="2026-12-04", amount="300", note="Aporte semanal ficticio", source="demo")
        conn.execute("INSERT INTO commitments(label,amount,due_date,kind,created_at) VALUES('Reserva de emergencia','600',NULL,'reserve',?)", (now_utc(),))
        conn.execute("INSERT INTO commitments(label,amount,due_date,kind,created_at) VALUES('Seguro anual','300','2026-12-30','expense',?)", (now_utc(),))
        conn.execute("INSERT INTO policy_versions(version,status,limits_json,scope,proposed_by,confirmed_by,confirmed_at,created_at) VALUES(1,'confirmed',?,?,?,?,?,?)",
                     (json.dumps(POLICY), "Largo plazo + táctico (demo)", "Mitchell (ficticio)", "Gabriela (ficticia)", now_utc(), now_utc()))
        conn.execute("INSERT INTO profile_versions(data_json,saved_by,created_at) VALUES(?,?,?)", (json.dumps(PROFILE), "demo", now_utc()))
        conn.execute("INSERT INTO ideas(instrument_id,mandate,target_amount,thesis,review_event,created_at) VALUES(?,?,?,?,?,?)",
                     (etfc, "long_term", "200", "Diversificación amplia y de bajo costo para el fondo de largo plazo; baja el peso relativo de un solo emisor.",
                      "Reconsiderar si el efectivo invertible baja de CAD 200 o si la cotización vence.", now_utc()))
        conn.execute("INSERT OR REPLACE INTO settings VALUES('demo_today',?)", (W1,))
        conn.execute("INSERT OR REPLACE INTO settings VALUES('seeded','1')")
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    # snapshot de referencia (semana 0) para poder comparar la primera revisión
    g = reviews.gather(conn, W0)
    conn.execute("BEGIN IMMEDIATE")
    reviews._store_snapshot(conn, g, W0)
    db.audit(conn, "demo.seed")
    conn.execute("COMMIT")
    return {"today": W1}


def advance_demo(conn: sqlite3.Connection) -> dict:
    """Semana 2: gasto adelantado → reserva 1,300; precios nuevos; sin ejecución real."""
    cur = conn.execute("SELECT value FROM settings WHERE key='demo_today'").fetchone()
    if not cur or cur["value"] != W1:
        raise ValueError("La demo ya está en la semana 2 (o no está sembrada).")
    conn.execute("BEGIN IMMEDIATE")
    try:
        ids = {r["symbol"]: r["id"] for r in conn.execute("SELECT id,symbol FROM instruments")}
        for sym, p in (("ACME", "15.625"), ("ETFA", "20.40"), ("ETFB", "6.88"), ("ETFC", "25.20"), ("BTC", "73000")):
            _price(conn, ids[sym], p, W2)
        conn.execute("INSERT INTO commitments(label,amount,due_date,kind,created_at) VALUES('Matrícula (gasto adelantado)','400','2027-01-15','expense',?)", (now_utc(),))
        conn.execute("UPDATE settings SET value=? WHERE key='demo_today'", (W2,))
        db.audit(conn, "demo.advance")
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    return {"today": W2}


def reset_demo() -> None:
    # Bajo INIT_LOCK: una petición concurrente que abra la base nueva espera a que termine la siembra
    # (si no, dos siembras simultáneas chocaban con UNIQUE / "database is locked").
    with db.DEMO_LOCK, db.INIT_LOCK:
        p = db.db_path("demo")
        for suffix in ("", "-wal", "-shm"):
            f = p.with_name(p.name + suffix)
            if f.exists():
                f.unlink()
        conn = db.connect("demo")
        try:
            seed_demo(conn)
        finally:
            conn.close()


def decimal(x: str) -> Decimal:
    return Decimal(x)
