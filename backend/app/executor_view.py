"""Vista de solo lectura del ejecutor cripto para la interfaz.

M1/demo: NO hay ejecutor real conectado. El espacio demo devuelve un guion FICTICIO
(simulación, sin dinero) para mostrar la pantalla; el espacio propio dice que no está conectado.
Cuando el ejecutor real se integre, esta función leerá su diario (SQLite, 0600, fuera del repo)
sin escribir en él; jamás expone claves ni identificadores de billetera.
"""

import json
import os
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any

from . import db

DEMO_EXECUTOR = {
    "connected": True,
    "demo": True,
    "live": False,
    "mode": "APPROVAL",
    "exit_mode": "AUTO",
    "killed": False,
    "wallet_usdc": "120.00",
    "limits": {"per_trade_usdc": "25.00", "per_day_usdc": "50.00", "max_positions": 3, "spent_today_usdc": "0.00",
               "open_positions": 1, "price_impact_pct": "1", "slippage_bps": 100, "take_profit_pct": "20",
               "stop_loss_pct": "10", "trail_pct": "5"},
    "request": {"id": "demo-req-1", "side": "buy", "symbol": "SOL", "amount_usdc": "25.00", "est_value_cad": "33.40",
                "price_impact_pct": "0.1", "reason": "Retroceso técnico (oportunista): el precio bajó a su zona de soporte y cumple tus límites.",
                "timeout_s": 30,
                "spark": [31.2, 31.0, 30.6, 30.9, 30.4, 30.1, 30.5, 30.8, 31.0, 31.3]},
    "last_ops": [
        {"when": "2026-12-12", "kind": "stop_loss", "symbol": "SOL", "pnl_usdc": "-2.40", "note": "Stop loss −10 % ejecutado automáticamente.",
         "spark": [10.0, 10.3, 10.1, 9.8, 9.4, 9.1, 9.0, 9.0]},
        {"when": "2026-12-09", "kind": "buy", "symbol": "SOL", "pnl_usdc": None, "note": "Entrada aprobada por ti (USDC 25.00)."},
    ],
}

NOT_CONNECTED = {"connected": False, "demo": False, "live": False,
                 "message": "El ejecutor cripto no está conectado a esta app. Actívalo siguiendo executor/README.md (empieza en simulación)."}


STALE_AFTER_S = 30
MAX_STATUS_BYTES = 256 * 1024


def executor_dir() -> Path:
    return db.data_dir() / "executor"


def _num(v: Any, default: str = "0") -> str:
    """Solo números en texto (defensa: el archivo lo escribe otro proceso)."""
    try:
        return str(Decimal(str(v)))
    except (InvalidOperation, ValueError):
        return default


def real_status() -> dict:
    f = executor_dir() / "status.json"
    try:
        if not f.exists() or f.stat().st_size > MAX_STATUS_BYTES:
            return NOT_CONNECTED
        raw = json.loads(f.read_text(encoding="utf-8"))
        updated = datetime.fromisoformat(str(raw["updated"]).replace("Z", "+00:00"))
    except (OSError, ValueError, KeyError, TypeError):
        return {**NOT_CONNECTED, "message": "El estado del ejecutor no se pudo leer (archivo ausente o dañado)."}
    age = (datetime.now(UTC) - updated).total_seconds()
    lim = raw.get("limits") or {}
    pend = raw.get("pending")
    out = {
        "connected": True, "demo": False, "stale": age > STALE_AFTER_S,
        "live": bool(raw.get("live")), "mode": raw.get("mode") if raw.get("mode") in ("APPROVAL", "AUTO") else "APPROVAL",
        "exit_mode": raw.get("exit_mode") if raw.get("exit_mode") in ("AUTO", "APPROVAL") else "AUTO",
        "killed": bool(raw.get("killed")), "strategy_enabled": bool(raw.get("strategy_enabled")),
        "wallet_usdc": None if raw.get("wallet_usdc") is None else _num(raw["wallet_usdc"]),
        "limits": {
            "per_trade_usdc": _num(lim.get("per_trade_usdc")), "per_day_usdc": _num(lim.get("per_day_usdc")),
            "max_positions": int(_num(lim.get("max_positions"))), "spent_today_usdc": _num(lim.get("spent_today_usdc")),
            "open_positions": int(_num(lim.get("open_positions"))), "price_impact_pct": _num(lim.get("price_impact_pct")),
            "slippage_bps": int(_num(lim.get("slippage_bps"))), "take_profit_pct": _num(lim.get("take_profit_pct")),
            "stop_loss_pct": _num(lim.get("stop_loss_pct")), "trail_pct": _num(lim.get("trail_pct")),
        },
        "request": None if not isinstance(pend, dict) else {
            "remote": True, "summary": str(pend.get("summary", ""))[:400], "since": str(pend.get("since", ""))[:40],
            "timeout_s": int(_num(pend.get("timeout_s"), "30")),
        },
        "last_ops": [
            {"when": str(t.get("ts", ""))[:10], "kind": str(t.get("side", "")), "symbol": "", "state": str(t.get("state", "")),
             "pnl_usdc": None if t.get("pnl") is None else _num(t["pnl"]), "note": str(t.get("reason", ""))[:200]}
            for t in (raw.get("recent") or [])[:10] if isinstance(t, dict)
        ],
    }
    if out["stale"]:
        out["message"] = "El ejecutor no da señales de vida hace más de 30 s (¿está detenido?). Lo que ves puede estar desactualizado."
    return out


def executor_view(space: str) -> dict:
    return DEMO_EXECUTOR if space == "demo" else real_status()


def request_kill(killed: bool) -> None:
    """Pide al ejecutor pausar/reanudar COMPRAS escribiendo control.json (él decide y lo aplica). Sin ejecutor, no hace nada."""
    d = executor_dir()
    if not (d / "status.json").exists():
        raise FileNotFoundError("ejecutor no conectado")
    tmp = d / f"control.{os.getpid()}.tmp"
    tmp.write_text(json.dumps({"killed": killed, "ts": datetime.now(UTC).isoformat()}), encoding="utf-8")
    if os.name == "posix":
        os.chmod(tmp, 0o600)
    os.replace(tmp, d / "control.json")
