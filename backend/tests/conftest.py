import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import db, seed
from app.main import create_app

FIX = Path(__file__).resolve().parents[2] / "fixtures"


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("TRADINGBOT_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("TRADINGBOT_PORT", "8765")
    monkeypatch.delenv("TRADINGBOT_DEV", raising=False)
    return tmp_path / "data"


@pytest.fixture
def expected():
    return json.loads((FIX / "expected_demo.json").read_text())


@pytest.fixture
def demo():
    c = db.connect("demo")
    seed.seed_demo(c)
    yield c
    c.close()


@pytest.fixture
def own():
    c = db.connect("own")
    yield c
    c.close()


@pytest.fixture
def client():
    with TestClient(create_app(static=False), base_url="http://localhost:8765") as c:
        tok = c.get("/api/session").json()["csrf"]
        c.headers.update({"X-CSRF-Token": tok})
        yield c
