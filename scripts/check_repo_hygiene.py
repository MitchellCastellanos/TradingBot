#!/usr/bin/env python3
"""Control SEC-01/SEC-17/SEC-29: ningún secreto, base de datos ni dato real en archivos rastreados.

Uso: python scripts/check_repo_hygiene.py [raíz]   (sale con 1 si hay hallazgos; no imprime el valor del hallazgo)
"""
import re
import subprocess
import sys
from pathlib import Path

PATTERNS = {
    "clave privada": re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    "token GitHub": re.compile(r"\bgh[pousr]_[A-Za-z0-9]{30,}\b"),
    "clave AWS": re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    "token API genérico": re.compile(r"(?i)\b(api[_-]?key|secret|token|password)\b\s*[:=]\s*['\"][A-Za-z0-9/+_\-]{20,}['\"]"),
    "número de cuenta/tarjeta largo": re.compile(r"\b\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}\b"),
    "email personal": re.compile(r"\b[\w.+-]+@(gmail|hotmail|outlook|yahoo)\.com\b", re.I),
}
FORBIDDEN_SUFFIX = (".db", ".sqlite", ".sqlite3", ".db-wal", ".db-shm", ".pem", ".key", ".p12")
SKIP_DIRS = {"node_modules", ".git", "dist", ".venv", "__pycache__"}
SELF = "check_repo_hygiene.py"
ALLOW_MARK = "hygiene:allow"  # solo para ejemplos sintéticos documentados


def files(root: Path) -> list[Path]:
    try:
        out = subprocess.run(["git", "-C", str(root), "ls-files", "-co", "--exclude-standard"], capture_output=True, text=True, check=True)  # noqa: S603, S607
        return [root / f for f in out.stdout.splitlines() if f]
    except (subprocess.CalledProcessError, FileNotFoundError):
        return [p for p in root.rglob("*") if p.is_file() and not (set(p.parts) & SKIP_DIRS)]


def scan(root: Path) -> list[str]:
    findings = []
    for p in files(root):
        rel = p.relative_to(root).as_posix()
        if p.name == SELF or not p.is_file():
            continue
        if p.suffix.lower() in FORBIDDEN_SUFFIX:
            findings.append(f"{rel}: archivo prohibido ({p.suffix})")
            continue
        if p.stat().st_size > 2_000_000 or p.suffix.lower() in (".png", ".jpg", ".ico", ".woff2"):
            continue
        try:
            text = p.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        for i, line in enumerate(text.splitlines(), 1):
            if ALLOW_MARK in line:
                continue
            for name, rx in PATTERNS.items():
                if rx.search(line):
                    findings.append(f"{rel}:{i}: {name}")
    return findings


if __name__ == "__main__":
    base = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1]
    res = scan(base)
    for f in res:
        print("FAIL", f)
    print(f"hygiene: {'FAIL' if res else 'PASS'} ({len(res)} hallazgos)")
    sys.exit(1 if res else 0)
