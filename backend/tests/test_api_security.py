import logging
from pathlib import Path

from fastapi.testclient import TestClient

from app import db
from app.main import create_app

SAMPLE = (Path(__file__).resolve().parents[2] / "fixtures" / "sample_import.csv").read_text()


def test_host_not_allowed_rejected():
    with TestClient(create_app(static=False), base_url="http://evil.example.com") as c:
        assert c.get("/api/health").status_code == 400


def test_dns_rebinding_style_host_rejected():
    with TestClient(create_app(static=False), base_url="http://127.0.0.1.evil.com:8765") as c:
        assert c.get("/api/session").status_code == 400


def test_mutation_requires_csrf_and_allowed_origin(client):
    h = {"X-CSRF-Token": ""}
    assert client.post("/api/demo/advance", headers=h).status_code == 403            # sin token
    assert client.post("/api/demo/advance", headers={"Origin": "http://evil.example"}).status_code == 403  # origen ajeno
    assert client.post("/api/demo/advance", headers={"X-CSRF-Token": "x" * 43}).status_code == 403          # token falso
    assert client.post("/api/demo/advance", headers={"Origin": "http://localhost:8765"}).status_code == 200  # mismo origen
    assert client.get("/api/health", headers={"Sec-Fetch-Site": "cross-site"}).status_code == 403


def test_body_too_large_413(client):
    r = client.post("/api/demo/import/preview", content=b"a" * 500_000, headers={"Content-Type": "text/csv"})
    assert r.status_code == 413


def test_import_requires_csv_content_type_and_utf8(client):
    assert client.post("/api/demo/import/preview", json={"x": 1}).status_code == 415
    assert client.post("/api/demo/import/preview", content=b"\xff\xfe\x00", headers={"Content-Type": "text/csv"}).status_code == 422


def test_unknown_space_and_extra_fields_rejected(client):
    assert client.get("/api/admin/portfolio").status_code in (404, 422)
    assert client.get("/api/..%2f..%2fetc/portfolio").status_code in (404, 422)
    assert client.post("/api/demo/answers", json={"key": "commitments", "unknown": True, "role": "admin"}).status_code == 422


def test_isolation_between_demo_and_own_through_api(client):
    assert client.get("/api/demo/portfolio").json()["snapshot"]["total"] == "4000.00"
    own = client.get("/api/own/portfolio").json()
    assert own["snapshot"]["total"] == "0.00" and own["transactions"] == []
    p = client.post("/api/demo/import/preview?name=m.csv", content=SAMPLE.encode(), headers={"Content-Type": "text/csv"}).json()
    assert client.post("/api/demo/import/confirm", json={"preview_id": p["preview_id"]}).status_code == 200
    # el preview del Demo no existe en Datos propios (otro archivo de base de datos)
    assert client.post("/api/own/import/confirm", json={"preview_id": p["preview_id"]}).status_code == 422
    assert client.get("/api/own/portfolio").json()["transactions"] == []


def test_demo_reset_requires_phrase_and_does_not_touch_own(client):
    client.post("/api/own/manual/cash", json={"account": "Cuenta", "amount": "500", "date": "2026-12-01"})
    assert client.post("/api/demo/reset", json={"confirm": "si"}).status_code == 422
    assert client.post("/api/demo/reset", json={"confirm": "REINICIAR DEMO"}).status_code == 200
    assert client.get("/api/own/portfolio").json()["snapshot"]["cash_settled"] == "500.00"


def test_full_http_flow_week1_to_week2(client):
    r1 = client.post("/api/demo/reviews/open").json()
    assert r1["result"]["action"] == "invest" and client.post("/api/demo/reviews/open").json()["id"] == r1["id"]
    d = client.post(f"/api/demo/reviews/{r1['id']}/decisions", json={"kind": "simulate", "reason": ""})
    assert d.status_code == 200
    assert client.post(f"/api/demo/reviews/{r1['id']}/decisions", json={"kind": "discard", "reason": "x" * 600}).status_code == 422
    assert client.post("/api/demo/advance").status_code == 200
    assert client.post("/api/demo/advance").status_code == 422
    r2 = client.post("/api/demo/reviews/open").json()
    assert r2["result"]["action"] == "wait_liquidity" and r2["id"] != r1["id"]
    log = client.get("/api/demo/reviews").json()["reviews"]
    assert [x["id"] for x in log] == [r2["id"], r1["id"]] and log[1]["head_decision"]["kind"] == "simulate"
    sim = client.get("/api/demo/simulation").json()
    assert sim["entries"][0]["amount"] == "200.00" and "ficticia" in sim["kind"]


def test_policy_versions_and_confirmation_in_own(client):
    p = client.get("/api/own/policy").json()
    assert p["confirmed"] is None
    body = {"limits": {"issuer_cap_pct": "0.2", "min_action_cad": "50", "max_action_fraction": "0.5", "est_cost_bps": "30", "tactical_budget_cad": "0"},
            "scope": "Largo plazo", "proposed_by": "Mitchell"}
    assert client.post("/api/own/policy/propose", json=body).json()["version"] == 1
    assert client.post("/api/own/policy/1/confirm", json={"confirmed_by": "Gabriela"}).status_code == 200
    assert client.post("/api/own/policy/1/confirm", json={"confirmed_by": "Gabriela"}).status_code == 409
    bad = {**body, "limits": {**body["limits"], "issuer_cap_pct": "5"}}
    assert client.post("/api/own/policy/propose", json=bad).status_code == 422
    assert client.post("/api/own/policy/propose", json={**body, "limits": {**body["limits"], "issuer_cap_pct": "0.3"}}).json()["version"] == 2
    cur = client.get("/api/own/policy").json()
    assert cur["confirmed"]["version"] == 1 and cur["confirmed"]["confirmed_by"] == "Gabriela" and cur["draft"]["version"] == 2
    assert len(cur["history"]) == 2


def test_logs_contain_no_amounts_or_rows(client, caplog):
    caplog.set_level(logging.INFO, logger="tradingbot")
    client.post("/api/demo/import/preview?name=m.csv", content=SAMPLE.encode(), headers={"Content-Type": "text/csv"})
    client.get("/api/demo/portfolio")
    text = caplog.text + "".join(r["detail"] for r in db.connect("demo").execute("SELECT detail FROM audit_log"))
    for secret in ("4000", "4.20", "Plataforma ficticia", "Cuenta principal", "1350"):
        assert secret not in text


def test_unhandled_error_hides_details(client, monkeypatch):
    from app import reviews
    monkeypatch.setattr(reviews, "gather", lambda *a, **k: (_ for _ in ()).throw(KeyError("secreto-1234")))
    r = TestClient(create_app(static=False), base_url="http://localhost:8765", raise_server_exceptions=False)
    tok = r.get("/api/session").json()["csrf"]
    out = r.post("/api/demo/reviews/open", headers={"X-CSRF-Token": tok})
    assert out.status_code == 500 and "secreto" not in out.text


def test_security_headers_present(client):
    r = client.get("/api/health")
    assert r.headers["x-content-type-options"] == "nosniff" and r.headers["cache-control"] == "no-store"
    assert "default-src 'self'" in r.headers["content-security-policy"] and r.headers["x-frame-options"] == "DENY"


def test_own_db_file_permissions():
    c = db.connect("own")
    c.close()
    assert oct(db.db_path("own").stat().st_mode & 0o777) == "0o600" and oct(db.data_dir().stat().st_mode & 0o777) == "0o700"


def test_server_refuses_public_bind():
    import subprocess
    import sys
    out = subprocess.run([sys.executable, "-m", "app", "--host", "0.0.0.0"], capture_output=True, text=True, cwd=Path(__file__).resolve().parents[1])  # noqa: S603
    assert out.returncode != 0 and "loopback" in (out.stderr + out.stdout)


def test_first_start_concurrent_requests_do_not_race(client):
    import concurrent.futures as cf
    with cf.ThreadPoolExecutor(8) as ex:
        codes = list(ex.map(lambda _: client.get("/api/demo/portfolio").status_code, range(16)))
    assert set(codes) == {200}
    c = db.connect("demo")
    assert c.execute("SELECT COUNT(*) FROM accounts").fetchone()[0] == 2  # sembrado una sola vez
    c.close()


def test_static_path_traversal_cannot_read_outside_dist(tmp_path, monkeypatch):
    from app import main
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<html>app</html>")
    (tmp_path / "secret.txt").write_text("no-debe-salir")
    monkeypatch.setattr(main, "DIST", dist)
    with TestClient(main.create_app(static=True), base_url="http://localhost:8765") as c:
        for p in ("/..%2fsecret.txt", "/%2e%2e/secret.txt", "/../secret.txt", "/assets/..%2f..%2fsecret.txt"):
            r = c.get(p)
            assert "no-debe-salir" not in r.text
        assert c.get("/").text == "<html>app</html>"


# --- demo pública (clave, hosts, sin Datos propios) ---------------------------------------------------------------
import base64  # noqa: E402


def _pub(monkeypatch):
    monkeypatch.setenv("TRADINGBOT_PUBLIC_DEMO", "1")
    monkeypatch.setenv("TRADINGBOT_ACCESS_PASSWORD", "clave-ficticia-123")
    monkeypatch.setenv("TRADINGBOT_ALLOWED_HOSTS", "demo.example.com")
    return TestClient(create_app(static=False), base_url="https://demo.example.com")


def _auth(pw):
    return {"Authorization": "Basic " + base64.b64encode(f"gaby:{pw}".encode()).decode()}


def test_public_demo_requires_password(monkeypatch):
    c = _pub(monkeypatch)
    assert c.get("/api/session").status_code == 401
    assert c.get("/api/session", headers=_auth("incorrecta-xxxx")).status_code == 401
    r = c.get("/api/session", headers=_auth("clave-ficticia-123"))
    assert r.status_code == 200 and r.json()["demo_only"] is True
    assert c.get("/api/health").status_code == 200


def test_public_demo_blocks_own_space_and_foreign_host(monkeypatch):
    c = _pub(monkeypatch)
    h = _auth("clave-ficticia-123")
    assert c.get("/api/own/portfolio", headers=h).status_code == 404
    assert c.get("/api/demo/portfolio", headers=h).status_code == 200
    bad = TestClient(create_app(static=False), base_url="https://evil.example.org")
    assert bad.get("/api/session", headers=h).status_code == 400


def test_public_demo_post_needs_csrf_and_same_origin(monkeypatch):
    c = _pub(monkeypatch)
    h = _auth("clave-ficticia-123")
    assert c.post("/api/demo/reviews/open", headers=h).status_code == 403
    tok = c.get("/api/session", headers=h).json()["csrf"]
    assert c.post("/api/demo/reviews/open", headers={**h, "X-CSRF-Token": tok, "Origin": "https://evil.example.org"}).status_code == 403
    assert c.post("/api/demo/reviews/open", headers={**h, "X-CSRF-Token": tok, "Origin": "https://demo.example.com"}).status_code == 200


def test_public_demo_refuses_weak_config(monkeypatch):
    import pytest

    from app import security
    monkeypatch.setenv("TRADINGBOT_PUBLIC_DEMO", "1")
    monkeypatch.setenv("TRADINGBOT_ACCESS_PASSWORD", "corta")
    with pytest.raises(SystemExit):
        security.check_public_config()


def test_default_mode_unchanged(monkeypatch):
    c = TestClient(create_app(static=False), base_url="http://localhost:8765")
    assert c.get("/api/session").json()["demo_only"] is False


def test_executor_view_is_demo_fixture_and_never_leaks_secrets(client):
    d = client.get("/api/demo/executor").json()
    assert d["demo"] is True and d["live"] is False and d["killed"] is False
    text = str(d).lower()
    for bad in ("secret", "authorization", "private", "api_key", "wallet_id", "token"):
        assert bad not in text
    own = client.get("/api/own/executor").json()
    assert own["connected"] is False and own["live"] is False


def test_history_returns_one_point_per_date(client):
    pts = client.get("/api/demo/history").json()["points"]
    assert len({p["date"] for p in pts}) == len(pts)
    assert all("total" in p for p in pts)


def test_demo_reset_concurrent_with_reads_does_not_race(client):
    import threading
    errs: list[str] = []

    def reads():
        for _ in range(15):
            r = client.get("/api/demo/portfolio")
            if r.status_code != 200:
                errs.append(f"read {r.status_code}")

    def resets():
        for _ in range(5):
            r = client.post("/api/demo/reset", json={"confirm": "REINICIAR DEMO"}, headers={"X-CSRF-Token": client.get("/api/session").json()["csrf"]})
            if r.status_code != 200:
                errs.append(f"reset {r.status_code}")

    ts = [threading.Thread(target=reads), threading.Thread(target=reads), threading.Thread(target=resets)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert errs == []


# --- ejecutor real: contrato status.json / control.json (el ejemplo lo genera el código TypeScript del ejecutor) ---
def _fresh_status(data_dir, **over):
    import json
    from datetime import UTC, datetime
    raw = json.loads((Path(__file__).resolve().parents[2] / "fixtures" / "executor_status_sample.json").read_text())
    raw["updated"] = datetime.now(UTC).isoformat()
    raw.update(over)
    d = data_dir / "executor"
    d.mkdir(parents=True, exist_ok=True)
    (d / "status.json").write_text(json.dumps(raw))
    return d


def test_executor_own_not_connected_without_status(client):
    assert client.get("/api/own/executor").json()["connected"] is False


def test_executor_own_reads_status_contract(client):
    _fresh_status(db.data_dir())
    d = client.get("/api/own/executor").json()
    assert d["connected"] is True and d["demo"] is False and d["stale"] is False
    assert d["live"] is False and d["killed"] is False and d["wallet_usdc"] == "120.00"
    assert d["limits"]["per_trade_usdc"] == "25.000000" and d["limits"]["max_positions"] == 3
    assert d["request"]["remote"] is True and d["request"]["timeout_s"] == 30 and "Comprar" in d["request"]["summary"]
    assert d["last_ops"][0]["state"] == "DRY_RUN_OK"


def test_executor_status_stale_corrupt_and_hostile(client):
    import json
    d = _fresh_status(db.data_dir(), updated="2020-01-01T00:00:00+00:00")
    out = client.get("/api/own/executor").json()
    assert out["connected"] is True and out["stale"] is True and "señales de vida" in out["message"]
    (d / "status.json").write_text("{no json")
    assert client.get("/api/own/executor").json()["connected"] is False
    _fresh_status(db.data_dir(), limits={"per_trade_usdc": "<script>", "max_positions": "x"}, mode="HACK")
    out = client.get("/api/own/executor").json()
    assert out["mode"] == "APPROVAL" and out["limits"]["per_trade_usdc"] == "0" and out["limits"]["max_positions"] == 0
    (d / "status.json").write_text(json.dumps({"updated": "2099-01-01T00:00:00+00:00", "x": "a" * 300_000}))
    assert client.get("/api/own/executor").json()["connected"] is False  # demasiado grande


def test_executor_control_writes_request_and_demo_is_visual_only(client):
    import json
    csrf = {"X-CSRF-Token": client.get("/api/session").json()["csrf"], "Origin": "http://localhost:8765"}
    assert client.post("/api/demo/executor/control", json={"killed": True}, headers=csrf).status_code == 409
    assert client.post("/api/own/executor/control", json={"killed": True}, headers=csrf).status_code == 409  # sin ejecutor
    d = _fresh_status(db.data_dir())
    assert client.post("/api/own/executor/control", json={"killed": "true"}, headers=csrf).status_code == 422  # estricto
    assert client.post("/api/own/executor/control", json={"killed": True, "extra": 1}, headers=csrf).status_code == 422
    assert client.post("/api/own/executor/control", json={"killed": True}, headers={"X-CSRF-Token": "", "Origin": "http://localhost:8765"}).status_code == 403  # sin CSRF
    r = client.post("/api/own/executor/control", json={"killed": True}, headers=csrf)
    assert r.status_code == 200
    c = json.loads((d / "control.json").read_text())
    assert c["killed"] is True and c["ts"]
    import os
    if os.name == "posix":
        assert (d / "control.json").stat().st_mode & 0o777 == 0o600


def test_public_demo_health_probe_accepts_platform_host_but_nothing_else(monkeypatch):
    monkeypatch.setenv("TRADINGBOT_PUBLIC_DEMO", "1")
    monkeypatch.setenv("TRADINGBOT_ACCESS_PASSWORD", "una-clave-larga-123")
    monkeypatch.setenv("TRADINGBOT_ALLOWED_HOSTS", "demo.example.org")
    with TestClient(create_app(static=False), base_url="http://172.19.0.2:8080") as c:   # Host como el del health check de Fly
        assert c.get("/api/health").json() == {"ok": True}
        assert c.get("/api/session").status_code == 400            # cualquier otra ruta sigue exigiendo Host válido
        assert c.post("/api/health").status_code in (400, 405)     # solo GET
