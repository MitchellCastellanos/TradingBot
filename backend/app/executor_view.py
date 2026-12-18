"""Vista de solo lectura del ejecutor cripto para la interfaz.

M1/demo: NO hay ejecutor real conectado. El espacio demo devuelve un guion FICTICIO
(simulación, sin dinero) para mostrar la pantalla; el espacio propio dice que no está conectado.
Cuando el ejecutor real se integre, esta función leerá su diario (SQLite, 0600, fuera del repo)
sin escribir en él; jamás expone claves ni identificadores de billetera.
"""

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
                "timeout_s": 30},
    "last_ops": [
        {"when": "2026-12-12", "kind": "stop_loss", "symbol": "SOL", "pnl_usdc": "-2.40", "note": "Stop loss −10 % ejecutado automáticamente."},
        {"when": "2026-12-09", "kind": "buy", "symbol": "SOL", "pnl_usdc": None, "note": "Entrada aprobada por ti (USDC 25.00)."},
    ],
}

NOT_CONNECTED = {"connected": False, "demo": False, "live": False,
                 "message": "El ejecutor cripto no está conectado a esta app. Actívalo siguiendo executor/README.md (empieza en simulación)."}


def executor_view(space: str) -> dict:
    return DEMO_EXECUTOR if space == "demo" else NOT_CONNECTED
