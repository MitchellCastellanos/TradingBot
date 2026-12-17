"""Arranque local: `python -m app` (loopback por defecto; rechaza hosts públicos)."""
import argparse
import logging
import os

import uvicorn

from . import db, security


def main() -> None:
    ap = argparse.ArgumentParser(description="TradingBot M1 (local)")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=int(os.environ.get("TRADINGBOT_PORT", "8765")))
    a = ap.parse_args()
    security.check_public_config()
    if a.host not in ("127.0.0.1", "localhost", "::1") and not security.public_demo():
        raise SystemExit("Rechazado: M1 solo opera en loopback. Exponerlo en red requiere otro diseño (identidad/autorización) y autorización explícita.")
    os.environ["TRADINGBOT_PORT"] = str(a.port)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    print(f"Datos en: {db.data_dir()}  ·  http://127.0.0.1:{a.port}")
    uvicorn.run("app.main:app", host=a.host, port=a.port, log_level="warning")


if __name__ == "__main__":
    main()
