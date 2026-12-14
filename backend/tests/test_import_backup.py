import sqlite3
from pathlib import Path

import pytest

from app import backup, csvimport, db, ledger, reviews, seed
from app.money import D

FIX = Path(__file__).resolve().parents[2] / "fixtures"
SAMPLE = (FIX / "sample_import.csv").read_text()
TODAY = "2026-12-14"
HEAD = "external_id,owner,account,platform,date,settle_date,type,symbol,market,currency,kind,quantity,amount,fee,link_id,note\n"


def n_tx(c):
    return c.execute("SELECT COUNT(*) FROM transactions").fetchone()[0]


def test_preview_then_confirm_and_reimport_is_all_duplicates(demo):
    p = csvimport.preview(demo, SAMPLE, "muestra.csv", TODAY, "partial")
    assert p["summary"]["counts"] == {"new": 3} and "parcial" in p["summary"]["coverage"].lower()
    assert p["summary"]["date_range"] == ["2026-12-08", "2026-12-09"] and p["summary"]["by_account_type"]
    before = n_tx(demo)
    r = csvimport.confirm(demo, p["preview_id"])
    assert r["inserted"] == 3 and n_tx(demo) == before + 3
    p2 = csvimport.preview(demo, SAMPLE, "muestra.csv", TODAY)
    assert p2["summary"]["counts"] == {"duplicate": 3}
    csvimport.confirm(demo, p2["preview_id"])
    assert n_tx(demo) == before + 3  # nada duplicado


def test_double_submit_is_idempotent(demo):
    p = csvimport.preview(demo, SAMPLE, "m.csv", TODAY)
    a = csvimport.confirm(demo, p["preview_id"])
    b = csvimport.confirm(demo, p["preview_id"])
    assert b["already_applied"] is True and a["batch_id"] == b["batch_id"]
    assert demo.execute("SELECT COUNT(*) FROM import_batches").fetchone()[0] == 1


def test_stale_preview_is_rejected(demo):
    p = csvimport.preview(demo, SAMPLE, "m.csv", TODAY)
    acc = demo.execute("SELECT id FROM accounts LIMIT 1").fetchone()["id"]
    ledger.add_tx(demo, account_id=acc, kind="contribution", trade_date="2026-12-05", amount="10")
    with pytest.raises(csvimport.Stale):
        csvimport.confirm(demo, p["preview_id"])


def test_partial_failure_rolls_back_everything(demo):
    p = csvimport.preview(demo, SAMPLE, "m.csv", TODAY)
    before = n_tx(demo)
    with pytest.raises(RuntimeError):
        csvimport.confirm(demo, p["preview_id"], fail_after=2)
    assert n_tx(demo) == before and demo.execute("SELECT COUNT(*) FROM import_batches").fetchone()[0] == 0
    assert demo.execute("SELECT status FROM import_previews WHERE id=?", (p["preview_id"],)).fetchone()[0] == "open"
    assert csvimport.confirm(demo, p["preview_id"])["inserted"] == 3  # y se puede reintentar


def test_identical_legit_rows_without_id_are_not_merged(demo):
    row = ",Hogar,Cuenta nueva,P,2026-12-05,2026-12-05,contribution,,,CAD,,,50.00,,,Aporte\n"
    p = csvimport.preview(demo, HEAD + row + row, "dos.csv", TODAY)
    assert p["summary"]["counts"] == {"new": 2}
    csvimport.confirm(demo, p["preview_id"])
    assert demo.execute("SELECT COUNT(*) FROM transactions WHERE amount='50.00'").fetchone()[0] == 2
    # reimportar: 2 coinciden con 2 existentes -> ambas duplicadas; con 3 en el archivo, solo la tercera es nueva
    assert csvimport.preview(demo, HEAD + row + row, "x", TODAY)["summary"]["counts"] == {"duplicate": 2}
    assert csvimport.preview(demo, HEAD + row * 3, "x", TODAY)["summary"]["counts"] == {"duplicate": 2, "new": 1}


def test_match_with_manual_entry_is_ambiguous_and_needs_resolution(demo):
    acc = demo.execute("SELECT id FROM accounts WHERE name='Cuenta principal'").fetchone()["id"]
    ledger.add_tx(demo, account_id=acc, kind="contribution", trade_date="2026-12-05", amount="50", source="manual")
    row = ",Hogar (ficticio),Cuenta principal,Plataforma ficticia,2026-12-05,2026-12-05,contribution,,,CAD,,,50.00,,,Aporte\n"
    p = csvimport.preview(demo, HEAD + row, "x", TODAY)
    assert p["summary"]["counts"] == {"ambiguous": 1}
    with pytest.raises(csvimport.ImportError_):
        csvimport.confirm(demo, p["preview_id"])
    r = csvimport.confirm(demo, p["preview_id"], {"2": "skip"})
    assert r["inserted"] == 0


def test_invalid_rows_reported_not_inserted(demo):
    bad = (HEAD + ",O,A,P,2026-13-40,,contribution,,,CAD,,,10,,,x\n" + ",O,A,P,2026-12-01,,contribution,,,CAD,,,-10,,,signo\n"
           + ",O,A,P,2026-12-01,,buy,ZZZ,TSX,CAD,,5,-10,,,sin kind\n" + ",O,A,P,2026-12-01,,contribution,,,USD,,,10,,,usd\n"
           + ",O,A,P,2099-01-01,,contribution,,,CAD,,,10,,,futura\n" + ",O,A,P,2026-12-01,,transfer_out,,,CAD,,,-10,,,sin link\n"
           + ",O,A,P,2026-12-01,,magia,,,CAD,,,10,,,tipo\n")
    p = csvimport.preview(demo, bad, "x", TODAY)
    assert p["summary"]["counts"] == {"invalid": 7}
    before = n_tx(demo)
    assert csvimport.confirm(demo, p["preview_id"])["inserted"] == 0 and n_tx(demo) == before


def test_file_limits_and_garbage(demo):
    with pytest.raises(csvimport.ImportError_):
        csvimport.preview(demo, "a" * (csvimport.MAX_BYTES + 1), "x", TODAY)
    with pytest.raises(csvimport.ImportError_):
        csvimport.preview(demo, HEAD + ",O,A,P,2026-12-01,,contribution,,,CAD,,,10,,,x\n" * (csvimport.MAX_ROWS + 1), "x", TODAY)
    with pytest.raises(csvimport.ImportError_):
        csvimport.preview(demo, "foo,bar\n1,2\n", "x", TODAY)
    with pytest.raises(csvimport.ImportError_):
        csvimport.preview(demo, "date,type\x00\n", "x", TODAY)
    with pytest.raises(csvimport.ImportError_):
        csvimport.preview(demo, HEAD, "x", TODAY)


def test_formulas_are_data_and_export_is_safe(demo):
    row = ',O,A,P,2026-12-01,,contribution,,,CAD,,,10.00,,,"=HYPERLINK(""http://x"")"\n'
    p = csvimport.preview(demo, HEAD + row, "x", TODAY)
    csvimport.confirm(demo, p["preview_id"])
    out = csvimport.export_csv(demo)
    assert "'=HYPERLINK" in out and ",=HYPERLINK" not in out
    assert csvimport.safe_cell("-1+2") == "'-1+2" and csvimport.safe_cell("normal") == "normal"


def test_preview_quota_is_bounded(demo):
    for _ in range(csvimport.MAX_OPEN_PREVIEWS + 5):
        csvimport.preview(demo, SAMPLE, "x", TODAY)
    assert demo.execute("SELECT COUNT(*) FROM import_previews WHERE status='open'").fetchone()[0] <= csvimport.MAX_OPEN_PREVIEWS


def test_import_creates_instrument_with_kind(own):
    row = ",Gaby,Cuenta,P,2026-12-01,,buy,NEW,TSX,CAD,etf,2,-20.00,0.50,,compra\n"
    p = csvimport.preview(own, HEAD + row, "x", TODAY)
    assert p["rows"][0]["instrument_is_new"] and p["rows"][0]["account_is_new"]
    csvimport.confirm(own, p["preview_id"])
    assert own.execute("SELECT kind FROM instruments WHERE symbol='NEW'").fetchone()[0] == "etf"
    fee = own.execute("SELECT amount, parent_id FROM transactions WHERE kind='fee'").fetchone()
    assert fee["amount"] == "-0.50" and fee["parent_id"]
    pos = ledger.positions(own, "2026-12-07")[0]
    assert pos["cost"] == D("20.50")  # la comisión integra el costo una sola vez


def test_backup_and_isolated_restore(demo, tmp_path):
    r = reviews.open_or_resume(demo, "demo")
    reviews.record_decision(demo, r["id"], "pending", "Esperar")
    out = backup.create("demo")
    assert out.exists() and (oct(out.stat().st_mode & 0o777) == "0o600")
    target = tmp_path / "restore_check" / "restored.db"
    target.parent.mkdir()
    backup.restore(out, target)
    c = sqlite3.connect(target)
    assert c.execute("SELECT COUNT(*) FROM reviews").fetchone()[0] == 1 and c.execute("SELECT COUNT(*) FROM decisions").fetchone()[0] == 1
    assert c.execute("SELECT COUNT(*) FROM transactions").fetchone()[0] == n_tx(demo)
    c.close()
    with pytest.raises(SystemExit):
        backup.restore(out, target)  # no sobrescribe en silencio
    bad = tmp_path / "bad.db"
    bad.write_bytes(b"not a database" * 100)
    with pytest.raises((SystemExit, sqlite3.DatabaseError)):
        backup.restore(bad, tmp_path / "x.db")


def test_demo_and_own_are_separate_files_and_reset_only_touches_demo(demo, own):
    acc = own.execute("INSERT INTO accounts(name,platform,owner) VALUES('Real','P','Yo')").lastrowid
    ledger.add_tx(own, account_id=acc, kind="opening", trade_date="2026-12-01", amount="123.45")
    assert db.db_path("demo") != db.db_path("own")
    seed.reset_demo()
    c = db.connect("own")
    assert c.execute("SELECT COUNT(*) FROM transactions").fetchone()[0] == 1
    d = db.connect("demo")
    assert d.execute("SELECT COUNT(*) FROM transactions WHERE source='demo' OR source='manual'").fetchone()[0] > 0
    c.close()
    d.close()


def test_data_dir_inside_repo_is_refused(monkeypatch):
    monkeypatch.setenv("TRADINGBOT_DATA_DIR", str(db.REPO_ROOT / "data"))
    with pytest.raises(db.DataDirError):
        db.data_dir()
