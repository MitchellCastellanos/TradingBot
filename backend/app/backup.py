"""Respaldo y restauración consistentes (API de backup de SQLite). Detén el servidor antes de restaurar.

RPO esperado (piloto familiar): ≤ 1 semana (respaldo manual tras cada revisión). RTO esperado: ≤ 1 hora.
"""
import argparse
import os
import sqlite3
import sys
from datetime import UTC, datetime
from pathlib import Path

from . import db


def _check(path: Path) -> None:
    c = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    try:
        if c.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise SystemExit("Respaldo corrupto: integrity_check falló.")
        if not c.execute("SELECT 1 FROM sqlite_master WHERE name='schema_migrations'").fetchone():
            raise SystemExit("Archivo no válido: no es una base de TradingBot.")
    finally:
        c.close()


def create(space: str, dest: Path | None = None) -> Path:
    src = db.db_path(space)
    if not src.exists():
        raise SystemExit(f"No existe la base «{space}».")
    out_dir = dest or (db.data_dir() / "backups")
    out_dir.mkdir(parents=True, exist_ok=True)
    if os.name == "posix":
        os.chmod(out_dir, 0o700)
    out = out_dir / f"{space}-{datetime.now(UTC).strftime('%Y%m%dT%H%M%SZ')}.db"
    s = sqlite3.connect(src)
    d = sqlite3.connect(out)
    try:
        s.backup(d)
    finally:
        d.close()
        s.close()
    if os.name == "posix":
        os.chmod(out, 0o600)
    _check(out)
    return out


def restore(backup: Path, target: Path) -> Path:
    """Restaura a `target` (p. ej. una ruta aislada de prueba). Nunca sobrescribe sin que `target` no exista o sea reemplazado explícitamente."""
    _check(backup)
    if target.exists():
        raise SystemExit(f"{target} ya existe: muévelo o elige otra ruta (no se sobrescribe en silencio).")
    s = sqlite3.connect(f"file:{backup}?mode=ro", uri=True)
    d = sqlite3.connect(target)
    try:
        s.backup(d)
    finally:
        d.close()
        s.close()
    if os.name == "posix":
        os.chmod(target, 0o600)
    _check(target)
    return target


def main() -> None:
    ap = argparse.ArgumentParser(prog="python -m app.backup")
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("create")
    c.add_argument("--space", choices=db.SPACES, required=True)
    r = sub.add_parser("restore")
    r.add_argument("--file", type=Path, required=True)
    r.add_argument("--to", type=Path, required=True, help="ruta destino (no debe existir)")
    a = ap.parse_args()
    print(create(a.space) if a.cmd == "create" else restore(a.file, a.to))


if __name__ == "__main__":
    sys.exit(main())
