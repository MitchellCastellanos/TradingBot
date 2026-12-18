"""Almacenamiento SQLite por ámbito. Un archivo por espacio => aislamiento Demo / Datos propios (SEC-09)."""
import os
import sqlite3
import sys
import threading
from datetime import UTC, datetime
from pathlib import Path

SPACES = ("demo", "own")
DEMO_LOCK = threading.Lock()  # un solo uso a la vez del espacio demo frente al reinicio (borra archivos WAL)
INIT_LOCK = threading.RLock()  # serializa migración/siembra de una base nueva (primer arranque concurrente)
MIGRATIONS = Path(__file__).parent / "migrations"
REPO_ROOT = Path(__file__).resolve().parents[2]


class DataDirError(RuntimeError):
    pass


def default_data_dir() -> Path:
    if os.environ.get("TRADINGBOT_DATA_DIR"):
        return Path(os.environ["TRADINGBOT_DATA_DIR"])
    if sys.platform == "win32":
        return Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "TradingBot"
    return Path.home() / ".tradingbot"


def data_dir() -> Path:
    d = default_data_dir().expanduser().resolve()
    if d == REPO_ROOT or REPO_ROOT in d.parents:
        raise DataDirError("El directorio de datos no puede estar dentro del repositorio Git.")
    d.mkdir(parents=True, exist_ok=True)
    if os.name == "posix":
        os.chmod(d, 0o700)
    return d


def db_path(space: str) -> Path:
    if space not in SPACES:
        raise ValueError("ámbito no válido")
    return data_dir() / f"{space}.db"


def now_utc() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def connect(space: str) -> sqlite3.Connection:
    p = db_path(space)
    new = not p.exists()
    conn = sqlite3.connect(p, isolation_level=None, timeout=10, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA busy_timeout=5000")
    if new and os.name == "posix":
        os.chmod(p, 0o600)
    with INIT_LOCK:
        migrate(conn)
    return conn


def migrate(conn: sqlite3.Connection) -> None:
    conn.execute("CREATE TABLE IF NOT EXISTS schema_migrations(name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)")
    done = {r[0] for r in conn.execute("SELECT name FROM schema_migrations")}
    for f in sorted(MIGRATIONS.glob("*.sql")):
        if f.name in done:
            continue
        conn.execute("BEGIN IMMEDIATE")
        try:
            if conn.execute("SELECT 1 FROM schema_migrations WHERE name=?", (f.name,)).fetchone():
                conn.execute("ROLLBACK")
                continue
            for stmt in _split(f.read_text(encoding="utf-8")):
                conn.execute(stmt)
            conn.execute("INSERT INTO schema_migrations VALUES(?,?)", (f.name, now_utc()))
            conn.execute("COMMIT")
        except Exception:
            conn.execute("ROLLBACK")
            raise


def _split(script: str) -> list[str]:
    """Divide por ';' respetando bloques BEGIN..END de triggers."""
    out, buf, in_trig = [], [], False
    for line in script.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("--"):
            continue
        buf.append(line)
        if stripped.upper().startswith("CREATE TRIGGER") or " BEGIN " in f" {stripped.upper()} ":
            in_trig = in_trig or stripped.upper().startswith("CREATE TRIGGER")
        if in_trig:
            if stripped.upper().endswith("END;"):
                out.append("\n".join(buf))
                buf, in_trig = [], False
        elif stripped.endswith(";"):
            out.append("\n".join(buf))
            buf = []
    if buf:
        out.append("\n".join(buf))
    return out


def audit(conn: sqlite3.Connection, action: str, detail: str = "") -> None:
    """Auditoría de acciones sensibles. Sin cifras, filas crudas ni secretos (SEC-13)."""
    conn.execute("INSERT INTO audit_log(ts, action, detail) VALUES(?,?,?)", (now_utc(), action, detail[:200]))
