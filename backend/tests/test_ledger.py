from decimal import Decimal

import pytest

from app import ledger, seed, valuation
from app.exposure import issuer_exposure
from app.money import D, s


def _acc(c, name="A"):
    return c.execute("INSERT INTO accounts(name,platform,owner) VALUES(?,?,?)", (name, "P", "O")).lastrowid


def _inst(c, sym, market="TSX", cur="CAD", kind="etf", issuer=None):
    return seed._instrument(c, sym, market, sym, kind, issuer=issuer, currency=cur)


def test_unit_result_48_separate_from_contributions(own):
    a = _acc(own)
    ledger.add_tx(own, account_id=a, kind="contribution", trade_date="2026-01-02", amount="1200")
    v1 = D("1248")
    res = ledger.result_cad(D(0), v1, D(1200), D(0))
    assert res == D(48)
    r = ledger.modified_dietz(D(0), v1, [("2026-01-02", D(1200))], "2026-01-01", "2026-01-31")
    assert r is not None and r > 0


def test_return_omitted_when_denominator_not_defensible():
    assert ledger.modified_dietz(D(0), D(100), [], "2026-01-01", "2026-01-31") is None
    assert ledger.modified_dietz(D(100), D(110), [], "2026-01-01", "2026-01-01") is None


def test_sign_validation(own):
    a = _acc(own)
    with pytest.raises(ledger.LedgerError):
        ledger.add_tx(own, account_id=a, kind="contribution", trade_date="2026-01-02", amount="-5")
    with pytest.raises(ledger.LedgerError):
        ledger.add_tx(own, account_id=a, kind="buy", trade_date="2026-01-02", amount="-5", quantity="0")


def test_buy_sell_fee_dividend_reinvest_withdraw_balance(own):
    a, i = _acc(own), _inst(own, "XYZ")
    ledger.add_tx(own, account_id=a, kind="opening", trade_date="2026-01-01", amount="100")
    ledger.add_tx(own, account_id=a, kind="contribution", trade_date="2026-01-02", amount="900")
    b = ledger.add_tx(own, account_id=a, kind="buy", trade_date="2026-01-03", amount="-500", quantity="10", instrument_id=i, cost="500")
    ledger.add_tx(own, account_id=a, kind="fee", trade_date="2026-01-03", amount="-2", parent_id=b)  # comisión separada
    ledger.reinvest(own, account_id=a, trade_date="2026-01-10", instrument_id=i, quantity="0.5", amount="5", link_id="R1")
    ledger.add_tx(own, account_id=a, kind="sell", trade_date="2026-01-15", settle_date="2026-01-17", amount="300", quantity="5", instrument_id=i)
    ledger.add_tx(own, account_id=a, kind="withdrawal", trade_date="2026-01-16", amount="-50")
    cash = ledger.cash_by_account(own, "2026-01-16")[a]
    # 100+900-500-2 +5-5 (reinversión neta 0) -50 = 448 liquidado; la venta (300) está pendiente hasta el 17
    assert cash.settled == D("448") and cash.pending == D("300")
    assert ledger.cash_by_account(own, "2026-01-17")[a].settled == D("748")
    # la reinversión no es aporte externo
    fl = ledger.external_flows(own, "2025-12-31", "2026-01-31")
    assert fl["contributions"] == D(900) and fl["withdrawals"] == D(50)
    pos = ledger.positions(own, "2026-01-31")[0]
    assert pos["qty"] == D("5.5")
    assert pos["cost"] == (D("502") + D("5")) - ((D("507") / D("10.5")) * 5) and pos["cost_known"]


def test_internal_transfer_not_external_flow_and_unlinked_flagged(own):
    a, b = _acc(own, "A"), _acc(own, "B")
    ledger.transfer(own, from_account=a, to_account=b, trade_date="2026-02-01", amount="100", link_id="T1")
    fl = ledger.external_flows(own, "2026-01-01", "2026-02-28")
    assert fl["contributions"] == 0 and fl["withdrawals"] == 0 and fl["unreconciled"] == 0
    ledger.add_tx(own, account_id=a, kind="transfer_out", trade_date="2026-02-02", amount="-40", link_id="LOOSE")
    fl = ledger.external_flows(own, "2026-01-01", "2026-02-28")
    assert fl["unreconciled"] == 1 and fl["withdrawals"] == D(40)


def test_unknown_cost_stays_unknown(demo):
    snap = valuation.build_snapshot(demo, "2026-12-07")
    btc = next(p for p in snap["positions"] if p["symbol"] == "BTC")
    assert btc["cost"] is None and btc["unrealized"] is None and "BTC" in snap["flags"]["unknown_cost"]
    acme = next(p for p in snap["positions"] if p["symbol"] == "ACME")
    assert acme["unrealized"] == "40.00"


def test_same_ticker_other_market_keeps_identity(own):
    a = _acc(own)
    i1, i2 = _inst(own, "MPLE", "TSX", "CAD"), _inst(own, "MPLE", "NYSE", "USD")
    assert i1 != i2
    ledger.add_tx(own, account_id=a, kind="opening", trade_date="2026-01-01", amount="0", instrument_id=i1, quantity="10", cost="100")
    ledger.add_tx(own, account_id=a, kind="opening", trade_date="2026-01-01", amount="0", instrument_id=i2, quantity="10", cost="100")
    own.execute("INSERT INTO prices VALUES(NULL,?,?,?,?,?)", (i1, "11", "2026-01-05", "t", "t"))
    own.execute("INSERT INTO prices VALUES(NULL,?,?,?,?,?)", (i2, "11", "2026-01-05", "t", "t"))
    own.execute("INSERT INTO fx_rates VALUES(NULL,'USD','CAD','1.30','2026-01-03','t','t')")
    snap = valuation.build_snapshot(own, "2026-01-05")
    vals = {p["market"]: p for p in snap["positions"]}
    assert vals["TSX"]["value"] == "110.00" and vals["NYSE"]["value"] == "143.00"
    assert vals["NYSE"]["fx_age_days"] == 2 and vals["NYSE"]["price_age_days"] == 0  # antigüedades propias


def test_stale_and_missing_price_flags(own):
    a, i = _acc(own), _inst(own, "OLD")
    ledger.add_tx(own, account_id=a, kind="opening", trade_date="2026-01-01", amount="0", instrument_id=i, quantity="1", cost="10")
    snap = valuation.build_snapshot(own, "2026-01-10")
    assert snap["positions"][0]["missing"] and snap["flags"]["partial"]
    own.execute("INSERT INTO prices VALUES(NULL,?,?,?,?,?)", (i, "10", "2026-01-01", "t", "t"))
    snap = valuation.build_snapshot(own, "2026-01-10")
    assert snap["positions"][0]["stale"] and snap["flags"]["stale"] == ["OLD"]


def test_issuer_exposure_840_without_duplicating_nav(demo, expected):
    snap = valuation.build_snapshot(demo, "2026-12-07")
    ex = issuer_exposure(demo, snap)
    acme = ex["issuers"][0]
    assert acme["issuer"] == "ACME" and acme["total"] == expected["week1"]["acme_exposure"]
    assert acme["direct"] == "600.00" and acme["indirect"] == "240.00" and acme["pct_of_total"] == expected["week1"]["acme_pct"]
    assert snap["total"] == "4000.00" and ex["total_nav"] == "4000.00"


def test_partial_composition_marked(demo):
    demo.execute("UPDATE composition_meta SET coverage='0.6' WHERE etf_id=(SELECT id FROM instruments WHERE symbol='ETFB')")
    ex = issuer_exposure(demo, valuation.build_snapshot(demo, "2026-12-07"))
    assert ex["issuers"][0]["partial"] and any("parcial" in n for n in ex["notes"])


def test_money_rejects_float():
    with pytest.raises(TypeError):
        D(1.1)
    assert s(Decimal("2.345")) == "2.35"
