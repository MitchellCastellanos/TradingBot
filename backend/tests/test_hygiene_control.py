"""Fixture de control: uno que FALLA y uno que PASA (demuestra que el chequeo discrimina)."""
import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("hygiene", ROOT / "scripts" / "check_repo_hygiene.py")
hy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(hy)


def test_failing_fixture_is_detected(tmp_path):
    (tmp_path / "leak.py").write_text('API_KEY = "' + "A1b2C3d4" * 4 + '"\n')
    (tmp_path / "real.db").write_bytes(b"x")
    (tmp_path / "card.txt").write_text("4111 1111 1111 1111\n")  # hygiene:allow
    found = hy.scan(tmp_path)
    assert len(found) == 3 and all("A1b2" not in f for f in found)  # nunca imprime el valor


def test_passing_fixture_is_clean(tmp_path):
    (tmp_path / "ok.py").write_text('x = "valor ficticio"\n')
    (tmp_path / "datos.csv").write_text("a,b\n1,2\n")
    assert hy.scan(tmp_path) == []


def test_repository_itself_is_clean():
    assert hy.scan(ROOT) == []
