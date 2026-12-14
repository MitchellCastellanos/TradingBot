import json
import sqlite3
import threading

import pytest

from app import db, ledger, reviews, seed, simulation
from app.money import D


def week1(c):
    return reviews.open_or_resume(c, "demo")


def test_week1_matches_frozen_expectations(demo, expected):
    r = week1(demo)["result"]
    e = expected["week1"]
    assert r["action"] == e["action"] and r["amount_cad"] == e["amount_cad"] and r["instrument"]["symbol"] == e["instrument"]
    assert r["costs"]["estimated_cad"] == e["est_cost"] and r["costs"]["balance_effect_cad"] == "-1.00"
    assert r["snapshot_summary"]["total"] == e["total"] and r["cash"]["investable"] == e["investable"]
    assert r["snapshot_summary"]["cash_settled"] == e["cash_settled"] and r["snapshot_summary"]["committed"] == e["committed"]
    assert any("CAD 300.00" in f and "No cuenta como rendimiento" in f for f in r["changes"]["facts"])
    assert r["changes"]["performance"]["result"] == e["result"] and r["changes"]["performance"]["contributions"] == e["contribution"]
    assert r["conditional"] is False and r["scenarios"] and r["main_risk"] and r["alternative"] and r["reconsider"]["date"]
    assert {s_["name"] for s_ in r["scenarios"]} == {"adverse", "base", "favorable"}


def test_week2_waits_for_liquidity_and_simulation_stays_intact(demo, expected):
    r1 = week1(demo)
    d = reviews.record_decision(demo, r1["id"], "simulate", "Probemos con CAD 200")
    sim_before = simulation.report(demo, "2026-12-07")
    stamp0 = ledger.stamp(demo)
    seed.advance_demo(demo)
    r2 = reviews.open_or_resume(demo, "demo")
    e = expected["week2"]
    res = r2["result"]
    assert res["action"] == e["action"] and res["amount_cad"] == e["amount_cad"] and res["action_label"] == "Esperar por liquidez"
    assert res["cash"]["investable"] == e["investable"] and res["snapshot_summary"]["committed"] == e["committed"]
    assert res["snapshot_summary"]["total"] == e["total"]
    perf = res["changes"]["performance"]
    assert perf["result"] == e["result"] and perf["contributions"] == e["contributions"] and perf["result_pct"] == e["result_pct"]
    assert res["exposure"]["issuers"][0]["total"] == e["acme_exposure"]
    # la semana anterior sigue intacta: veredicto original, decisión y simulación
    old = reviews.get_review(demo, r1["id"])
    assert old["result"]["action"] == "invest" and old["status"] == "current" and old["week_key"] != r2["week_key"]
    assert reviews.decisions_of(demo, r1["id"])[0]["id"] == d["id"]
    sim_after = simulation.report(demo, "2026-12-14")
    assert sim_after["entries"][0]["amount"] == sim_before["entries"][0]["amount"] == "200.00"
    assert ledger.stamp(demo) == stamp0  # el libro no cambió: no hubo ejecución real
    assert any("antes «Invertir», ahora «Esperar por liquidez»" in f for f in res["changes"]["facts"])


def test_open_is_idempotent_and_race_safe(demo):
    a = week1(demo)
    b = week1(demo)
    assert a["id"] == b["id"] and b["resumed"] is True
    ids: list[int] = []
    # carrera con conexiones distintas sobre el mismo archivo
    demo.execute("DELETE FROM reviews WHERE 0")  # no-op
    def worker():
        c = db.connect("demo")
        try:
            ids.append(reviews.open_or_resume(c, "demo")["id"])
        finally:
            c.close()
    ts = [threading.Thread(target=worker) for _ in range(4)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert set(ids) == {a["id"]}
    assert demo.execute("SELECT COUNT(*) FROM reviews").fetchone()[0] == 1


def test_original_verdict_is_immutable(demo):
    r = week1(demo)
    with pytest.raises(sqlite3.DatabaseError):
        demo.execute("UPDATE reviews SET result_json='{}' WHERE id=?", (r["id"],))
    with pytest.raises(sqlite3.DatabaseError):
        demo.execute("DELETE FROM reviews WHERE id=?", (r["id"],))
    d = reviews.record_decision(demo, r["id"], "pending", "")
    with pytest.raises(sqlite3.DatabaseError):
        demo.execute("UPDATE decisions SET kind='discard' WHERE id=?", (d["id"],))


def test_redo_only_when_inputs_change_and_links_versions(demo):
    r = week1(demo)
    with pytest.raises(reviews.Conflict):
        reviews.redo(demo, "demo", r["id"])
    demo.execute("INSERT INTO commitments(label,amount,due_date,kind,created_at) VALUES('Extra','100','2027-01-01','expense','t')")
    new = reviews.redo(demo, "demo", r["id"])
    assert new["version"] == 2 and new["supersedes_id"] == r["id"] and new["status"] == "current"
    assert reviews.get_review(demo, r["id"])["status"] == "superseded"
    assert reviews.get_review(demo, r["id"])["result"]["action"] == "invest"  # original preservado
    assert reviews.open_or_resume(demo, "demo")["id"] == new["id"]


def test_decisions_chain_double_submit_and_discard_reason(demo):
    r = week1(demo)
    with pytest.raises(reviews.ReviewError):
        reviews.record_decision(demo, r["id"], "discard", "")
    d1 = reviews.record_decision(demo, r["id"], "pending", "Esperemos")
    again = reviews.record_decision(demo, r["id"], "pending", "Esperemos")
    assert again.get("duplicate") and again["id"] == d1["id"]
    with pytest.raises(reviews.Conflict):
        reviews.record_decision(demo, r["id"], "discard", "Motivo largo", None)  # no enlaza con la vigente
    d2 = reviews.record_decision(demo, r["id"], "discard", "Preferimos esperar al bono", d1["id"])
    assert d2["supersedes_id"] == d1["id"]
    assert [d["kind"] for d in reviews.decisions_of(demo, r["id"])] == ["pending", "discard"]


def test_simulate_does_not_touch_ledger_and_is_idempotent(demo):
    r = week1(demo)
    st, n = ledger.stamp(demo), demo.execute("SELECT COUNT(*) FROM transactions").fetchone()[0]
    reviews.record_decision(demo, r["id"], "simulate", "")
    reviews.record_decision(demo, r["id"], "simulate", "")  # doble clic
    assert ledger.stamp(demo) == st and demo.execute("SELECT COUNT(*) FROM transactions").fetchone()[0] == n
    assert demo.execute("SELECT COUNT(*) FROM sim_entries").fetchone()[0] == 1


def test_cannot_simulate_a_wait_action(demo):
    seed.advance_demo(demo)
    r = reviews.open_or_resume(demo, "demo")
    with pytest.raises(reviews.ReviewError):
        reviews.record_decision(demo, r["id"], "simulate", "")


def test_external_execution_reconciles_without_duplicate_entries(demo):
    from app import csvimport
    r = week1(demo)
    d = reviews.record_decision(demo, r["id"], "choose", "Lo haremos en la plataforma")
    ex = reviews.record_execution(demo, d["id"], "2026-12-08", "Compré en la app", "200")
    assert ex["matched_txn_id"] is None
    assert demo.execute("SELECT COUNT(*) FROM transactions WHERE source<>'demo' AND source<>'manual'").fetchone()[0] == 0
    csv_text = (__import__("pathlib").Path(__file__).resolve().parents[2] / "fixtures" / "sample_import.csv").read_text()
    p = csvimport.preview(demo, csv_text, "x.csv", "2026-12-14")
    res = csvimport.confirm(demo, p["preview_id"])
    assert res["reconciled_executions"] == 1
    row = demo.execute("SELECT * FROM executions").fetchone()
    assert row["matched_txn_id"] is not None
    assert demo.execute("SELECT COUNT(*) FROM transactions WHERE kind='buy' AND instrument_id=(SELECT id FROM instruments WHERE symbol='ETFC')").fetchone()[0] == 1
    with pytest.raises(sqlite3.DatabaseError):
        demo.execute("UPDATE executions SET amount='1' WHERE id=?", (row["id"],))


# --- variantes con resultados esperados congelados -------------------------------------------------------------------
def test_variant_zero_contribution(demo, expected):
    demo.execute("DELETE FROM transactions WHERE kind='contribution'")
    r = week1(demo)["result"]
    assert r["action"] == expected["variants"]["zero_contribution"]["action"] and r["cash"]["investable"] == "150.00"
    assert r["changes"]["performance"]["contributions"] == "0.00" and r["main_risk"] and r["alternative"]  # el flujo se conserva


def test_variant_stale_price_is_conditional_wait(demo, expected):
    demo.execute("DELETE FROM prices WHERE instrument_id=(SELECT id FROM instruments WHERE symbol='ETFC')")
    demo.execute("INSERT INTO prices SELECT NULL,id,'25.00','2026-11-20','t','t' FROM instruments WHERE symbol='ETFC'")
    r = week1(demo)["result"]
    assert r["action"] == expected["variants"]["stale_price"]["action"] and "vencida" in r["reason"]


def test_variant_over_limit_reduces(demo, expected):
    demo.execute("UPDATE transactions SET quantity='60', cost='800' WHERE kind='opening' AND instrument_id=(SELECT id FROM instruments WHERE symbol='ACME')")
    r = week1(demo)["result"]
    assert r["action"] == expected["variants"]["over_limit"]["action"] and r["amount_cad"] != "0.00"
    assert D(r["exposure"]["issuers"][0]["pct_of_total"]) > D("0.25")


def test_variant_new_contribution_changes_decision_not_return(demo, expected):
    week1(demo)
    seed.advance_demo(demo)
    acc = demo.execute("SELECT id FROM accounts WHERE name='Cuenta principal'").fetchone()["id"]
    ledger.add_tx(demo, account_id=acc, kind="contribution", trade_date="2026-12-13", amount="400")
    r = reviews.open_or_resume(demo, "demo")["result"]
    v = expected["variants"]["new_contribution_week2"]
    assert r["action"] == v["action"] and r["cash"]["investable"] == "450.00"
    perf = r["changes"]["performance"]
    assert perf["contributions"] == "400.00" and perf["result"] == "48.00" == v["result"]  # aporte ≠ rendimiento


def test_unknown_commitments_is_conditional_with_question(own):
    acc = own.execute("INSERT INTO accounts(name,platform,owner) VALUES('A','P','O')").lastrowid
    ledger.add_tx(own, account_id=acc, kind="opening", trade_date="2026-01-01", amount="1000")
    r = reviews.open_or_resume(own, "own")["result"]
    assert r["conditional"] and {m["key"] for m in r["missing_inputs"]} >= {"commitments", "policy"}
    assert any(rg.get("unknown") for m in r["missing_inputs"] if m["key"] == "commitments" for rg in m["ranges"])  # permite «No lo sé»
    assert r["action"] == "wait_policy" and r["limits_applied"] is None  # sin política confirmada no se aplican límites


def test_range_answer_uses_worst_case_and_stays_conditional(own):
    acc = own.execute("INSERT INTO accounts(name,platform,owner) VALUES('A','P','O')").lastrowid
    ledger.add_tx(own, account_id=acc, kind="opening", trade_date="2026-01-01", amount="1000")
    own.execute("INSERT INTO answers(key,low,high,unknown,created_at) VALUES('commitments','500.00','800.00',0,'t')")
    own.execute("INSERT INTO policy_versions(version,status,limits_json,scope,proposed_by,confirmed_by,confirmed_at,created_at) VALUES(1,'confirmed','{}','x','a','b','t','t')")
    r = reviews.open_or_resume(own, "own")["result"]
    assert r["cash"]["investable"] == "200.00" and r["cash"]["investable_optimistic"] == "500.00" and r["conditional"]


def test_tactical_mandate_cannot_use_other_risk(demo):
    ids = {r["symbol"]: r["id"] for r in demo.execute("SELECT id,symbol FROM instruments")}
    demo.execute("UPDATE ideas SET instrument_id=?, mandate='tactical', target_amount='200'", (ids["BTC"],))
    r = week1(demo)["result"]
    # presupuesto táctico 400, ya usado 350: margen 50 < mínimo 100 => no actúa
    assert r["action"] != "invest" and any(t["rule"] == "R5" and t["fired"] for t in r["rule_trace"])


def test_engine_is_deterministic(demo):
    a = reviews._build(demo, "2026-12-07", "demo")[1]
    b = reviews._build(demo, "2026-12-07", "demo")[1]
    assert json.dumps(a, sort_keys=True) == json.dumps(b, sort_keys=True)


def test_simulation_limit_violation_fails_even_when_profitable(demo):
    r = week1(demo)
    reviews.record_decision(demo, r["id"], "simulate", "")
    # fuerza datos sintéticos: el emisor quedó sobre el límite tras la compra simulada y el activo subió
    demo.execute("DROP TRIGGER trg_sim_noupd")
    demo.execute("UPDATE sim_entries SET issuer_pct_after='27', cap_pct='25'")
    demo.execute("INSERT INTO prices(instrument_id,price,price_date,queried_at,source) SELECT instrument_id,'40.00','2027-02-15','t','t' FROM sim_entries")
    rep = simulation.report(demo, "2027-02-15")
    e = rep["entries"][0]
    assert D(e["net_return"]) > 0 and e["limit_violated"] and e["verdict"].startswith("Falla")
    assert rep["evidence"]["sufficient"] is False and "insuficiente" in rep["evidence"]["label"].lower()
    assert e["drawdown_pct"] is None and "Faltan valuaciones" in e["drawdown_note"]


def test_simulation_in_observation_until_horizon(demo):
    r = week1(demo)
    reviews.record_decision(demo, r["id"], "simulate", "")
    e = simulation.report(demo, "2026-12-14")["entries"][0]
    assert e["status"] == "En observación" and e["verdict"] == "En observación" and e["reference_return"] == "0.00"
