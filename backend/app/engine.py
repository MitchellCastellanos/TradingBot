"""Motor de decisión semanal. Función pura: mismas entradas => mismo resultado. Sin LLM, sin cotizaciones en vivo.

Reglas (orden de evaluación; cada una deja rastro en `rule_trace`):
 R0 política: en Datos propios solo se aplican límites CONFIRMADOS y vigentes; sin ellos => conclusión condicional.
 R1 compromisos: sin dato (o con rango) => conclusión condicional con la peor cifra (reserva alta).
 R2 frescura: cotización vencida del candidato => esperar datos; de otras posiciones => condicional.
 R3 concentración: emisor sobre el límite (directo + look-through) => reducir hacia (límite − 1 pt).
 R4 liquidez: monto = mín(idea, invertible × fracción máx), redondeado hacia abajo a CAD 10; < mínimo => esperar por liquidez.
 R5 mandato: el capital táctico solo usa su presupuesto confirmado; no toma el riesgo de otro mandato.
 R6 límite tras compra: si la compra empujaría un emisor sobre el límite, se reduce o se descarta el monto.
 R7 sin idea elegible => mantener efectivo / sin acción (se admite no actuar).
"""
from datetime import date, timedelta
from decimal import ROUND_FLOOR, Decimal

from .money import ZERO, D, s
from .money import t as _t0

ENGINE_VERSION = "1.0.0"
TEN = Decimal(10)
BUFFER = Decimal("0.01")

DEFAULT_LIMITS = {
    "issuer_cap_pct": "0.25", "min_action_cad": "100", "max_action_fraction": "0.5", "est_cost_bps": "50",
    "tactical_budget_cad": "0", "scenario_pcts": {"adverse": "-0.15", "base": "0.03", "favorable": "0.10"},
    "freshness_days": {"stock": 5, "etf": 5, "crypto": 3},
}

ACTION_LABELS = {
    "invest": "Invertir", "invest_partial": "Invertir una parte", "hold": "Mantener efectivo (sin acción)",
    "reduce": "Reducir", "wait_liquidity": "Esperar por liquidez", "wait_data": "Esperar: faltan datos o están vencidos",
    "wait_policy": "Esperar: falta confirmar la política",
}


def _floor10(x: Decimal) -> Decimal:
    return (x / TEN).to_integral_value(rounding=ROUND_FLOOR) * TEN


def _t(d: Decimal) -> str:
    return _t0(d)


def _q(d: Decimal) -> str:
    return s(d)


def decide(*, review_date: str, snapshot: dict, exposure: dict, policy: dict | None, committed: dict,
           idea: dict | None, contribution_week: Decimal, tactical_value: Decimal, upcoming: list[dict]) -> dict:
    limits = {**DEFAULT_LIMITS, **(policy or {})}
    trace: list[dict] = []
    missing: list[dict] = []
    conditions: list[str] = []
    total = D(snapshot["total"])
    cash = D(snapshot["cash_settled"])
    cap = D(limits["issuer_cap_pct"])
    min_action = D(limits["min_action_cad"])
    frac = D(limits["max_action_fraction"])

    def rule(rid: str, fired: bool, detail: str) -> None:
        trace.append({"rule": rid, "fired": fired, "detail": detail})

    # R1 compromisos --------------------------------------------------------------------------------------------
    high = D(committed["high"])
    low = D(committed["low"])
    investable = max(cash - high, ZERO)
    investable_opt = max(cash - low, ZERO)
    if not committed["known"]:
        missing.append({"key": "commitments", "question": "¿Cuánto dinero ya está comprometido (gastos próximos y reserva) en los próximos meses?",
                        "why": "Define cuánto del efectivo se puede invertir sin tocar la reserva.",
                        "ranges": [{"label": "0–500", "low": "0", "high": "500"}, {"label": "500–1,000", "low": "500", "high": "1000"},
                                   {"label": "1,000–1,500", "low": "1000", "high": "1500"}, {"label": "No lo sé todavía", "unknown": True}]})
        conditions.append("falta el dinero comprometido: se usó la peor cifra")
    rule("R1", not committed["known"], f"comprometido {_t(low)}–{_t(high)}; invertible prudente {_t(investable)}")

    # R0 política -----------------------------------------------------------------------------------------------
    no_policy = policy is None
    if no_policy:
        missing.append({"key": "policy", "question": "¿Confirman un límite de concentración por emisor y un monto mínimo útil?",
                        "why": "Sin límites confirmados no se aplican reglas a datos propios.", "ranges": []})
        conditions.append("política sin confirmar")
    rule("R0", no_policy, "sin política confirmada" if no_policy else "límites confirmados vigentes")

    # frescura --------------------------------------------------------------------------------------------------
    stale_other = [p["symbol"] for p in snapshot["positions"] if p["stale"] and (not idea or p["instrument_id"] != idea["instrument_id"])]
    if stale_other:
        conditions.append("cotización vencida: " + ", ".join(stale_other))
    rule("R2", bool(stale_other), "posiciones con cotización vencida: " + (", ".join(stale_other) or "ninguna"))

    # exposiciones actuales -------------------------------------------------------------------------------------
    issuers = {r["issuer"]: D(r["total"]) for r in exposure["issuers"]}
    breach = [(i, v) for i, v in issuers.items() if total and v / total > cap]
    max_issuer = max(issuers.items(), key=lambda kv: kv[1]) if issuers else (None, ZERO)

    action, amount, instrument, reason = "hold", ZERO, None, ""
    wait_cond = ""
    risk = alt = ""
    est_cost = ZERO
    impact: dict = {}

    if no_policy:
        action, reason = "wait_policy", "No hay límites confirmados para aplicar a datos propios."
    elif breach:
        i, v = max(breach, key=lambda kv: kv[1])
        target = (cap - BUFFER) * total
        amount = _floor10(v - target) if v - target >= TEN else (v - target).quantize(Decimal("1"))
        amount = max(amount, TEN)
        action = "reduce"
        reason = f"{i} suma {_t(v)} ({(v / total * 100):.1f} % del patrimonio), sobre el límite de {int(cap * 100)} %."
        risk = "Concentración en un solo emisor, directa e indirecta por ETF."
        alt = "No actuar y revisar en una semana (no recomendado: el límite ya está excedido)."
        rule("R3", True, f"{i} {(v / total * 100):.1f} % > {int(cap * 100)} %: reducir ~{_t(amount)} hacia {int((cap - BUFFER) * 100)} %")
    else:
        rule("R3", False, "ningún emisor sobre el límite")
        if idea is None:
            action = "hold"
            reason = "No hay una idea elegible esta semana y la cartera está dentro de los límites; no actuar también es una decisión."
            if contribution_week == 0:
                reason += " Esta semana no hubo aporte nuevo."
            risk = "Mantener efectivo sin invertir tiene costo de oportunidad."
            alt = f"Invertir parte del efectivo invertible ({_t(investable)}) en una idea que cumpla el mandato."
            rule("R7", True, "sin idea elegible")
        else:
            inst = idea["instrument"]
            instrument = inst
            # R2 candidato vencido
            if idea["stale"] or idea["missing_price"]:
                action = "wait_data"
                reason = f"La cotización de {inst['symbol']} está vencida o falta (última: {idea['price_date'] or 'sin dato'})."
                risk = "Decidir con un precio viejo puede mover el monto y el costo real."
                alt = "Actualizar la cotización y rehacer el análisis."
                rule("R2c", True, "cotización del candidato vencida")
            else:
                rule("R2c", False, "cotización del candidato vigente")
                # R5 mandato táctico
                budget = D(limits["tactical_budget_cad"])
                allowed_cap = None
                if idea["mandate"] == "tactical":
                    room = budget - tactical_value
                    allowed_cap = max(room, ZERO)
                    rule("R5", True, f"mandato táctico: presupuesto {_t(budget)}, usado {_t(tactical_value)}, margen {_t(allowed_cap)}")
                else:
                    rule("R5", False, "mandato de largo plazo")
                allowed = min(D(idea["target"]), _floor10(investable * frac))
                if allowed_cap is not None:
                    allowed = min(allowed, _floor10(allowed_cap))
                # R6 límite tras compra
                weights = {k: D(v) for k, v in idea["issuer_weights"].items()}
                limited_by = None
                for i, w in weights.items():
                    if w <= 0:
                        continue
                    room = cap * total - issuers.get(i, ZERO)
                    max_amt = _floor10(room / w) if room > 0 else ZERO
                    if max_amt < allowed:
                        allowed, limited_by = max_amt, i
                rule("R6", limited_by is not None, f"límite por emisor reduce el monto ({limited_by})" if limited_by else "compra dentro del límite por emisor")
                rule("R4", True, f"invertible {_t(investable)} × {frac} → {_t(_floor10(investable * frac))}; mínimo útil {_t(min_action)}")
                if allowed < min_action:
                    action = "wait_liquidity" if limited_by is None else "hold"
                    amount = ZERO
                    if limited_by is None:
                        need = min_action / frac
                        reason = (f"El efectivo invertible ({_t(investable)}) no alcanza para una acción útil de al menos {_t(min_action)} "
                                  f"sin pasar de {int(frac * 100)} % del invertible.")
                        risk = "Forzar la compra obligaría a tocar la reserva o a gastos próximos."
                        alt = f"Esperar un aporte nuevo o menos dinero comprometido: se necesita invertible ≥ {_t(need)}."
                        wait_cond = f"el efectivo invertible llegue a CAD {_t(need)} (aporte nuevo o menos dinero comprometido)"
                    else:
                        reason = f"Comprar {inst['symbol']} llevaría a {limited_by} sobre su límite de {int(cap * 100)} %."
                        risk = "Concentración por emisor."
                        alt = "Elegir otra idea con menor peso en ese emisor."
                else:
                    amount = allowed
                    action = "invest" if allowed >= D(idea["target"]) else "invest_partial"
                    est_cost = (amount * D(limits["est_cost_bps"]) / Decimal(10000)).quantize(Decimal("0.01"))
                    reason = (f"Hay {_t(investable)} invertibles después de reservar {_t(high)}; la idea {inst['symbol']} "
                              f"respeta el mandato y el límite por emisor." + (" Se reduce el monto por el límite o la liquidez." if action == "invest_partial" else ""))
                    risk = f"Caída del precio de {inst['symbol']} en el corto plazo; el costo estimado ({_t(est_cost)}) reduce el saldo desde el primer día."
                    alt = "Dejar el dinero en efectivo una semana más y reconsiderar con una cotización nueva."
                    after = {i: issuers.get(i, ZERO) + amount * w for i, w in weights.items()}
                    impact = {
                        "before": {"cash_investable": _q(investable), "cash_settled": _q(cash), "reserve": _q(high),
                                   "issuer_pct": {i: f"{(issuers.get(i, ZERO) / total * 100):.2f}" for i in weights or issuers}},
                        "after": {"cash_investable": _q(investable - amount - est_cost), "cash_settled": _q(cash - amount - est_cost),
                                  "reserve": _q(high), "issuer_pct": {i: f"{(v / total * 100):.2f}" for i, v in after.items()}},
                        "balance_effect_cost": _q(-est_cost), "total_after": _q(total - est_cost),
                    }

    # escenarios y qué cambiaría ---------------------------------------------------------------------------------
    scenarios = []
    if amount > 0 and action in ("invest", "invest_partial"):
        for name, pct in limits["scenario_pcts"].items():
            p = D(pct)
            scenarios.append({"name": name, "pct": f"{p * 100:+.0f} %", "value_cad": _q(amount * (1 + p) - est_cost),
                              "delta_cad": _q(amount * p - est_cost)})
    would_change = []
    if idea is not None:
        would_change.append(f"Si el efectivo invertible baja de {_t(min_action / frac)} (hoy {_t(investable)}), la acción pasa a Esperar por liquidez.")
    nxt = next((u for u in upcoming if D(u["amount"]) > 0), None)
    if nxt:
        would_change.append(f"Si el gasto «{nxt['label']}» ({_t(D(nxt['amount']))}, vence {nxt['due_date'] or 'sin fecha'}) se adelanta o crece, "
                            f"el invertible baja a {_t(max(investable - D(nxt['amount']), ZERO))}.")
    if idea and idea.get("price_date"):
        exp = date.fromisoformat(idea["price_date"]) + timedelta(days=int(idea["fresh_days"]))
        would_change.append(f"La cotización de {idea['instrument']['symbol']} ({idea['price_date']}) vence el {exp.isoformat()}; después la conclusión queda condicional.")
    if max_issuer[0] and total:
        headroom = cap * total - max_issuer[1]
        would_change.append(f"Si {max_issuer[0]} crece más de {_t(max(headroom, ZERO))} (hoy {(max_issuer[1] / total * 100):.1f} % vs límite {int(cap * 100)} %), la prioridad pasa a reducir.")

    next_review = (date.fromisoformat(review_date) + timedelta(days=7)).isoformat()
    reconsider = {"date": next_review, "condition": (idea or {}).get("review_event") or "Cambio material en liquidez, gastos o cotizaciones."}
    if action in ("wait_liquidity", "wait_data", "wait_policy"):
        reconsider["condition"] = wait_cond or alt or reconsider["condition"]

    conditional = bool(conditions) or bool(missing)
    return {
        "engine_version": ENGINE_VERSION, "review_date": review_date,
        "action": action, "action_label": ACTION_LABELS[action], "amount_cad": _q(amount), "instrument": instrument,
        "reason": reason, "main_risk": risk, "alternative": alt, "reconsider": reconsider,
        "scenarios": scenarios, "costs": {"estimated_cad": _q(est_cost), "balance_effect_cad": _q(-est_cost)},
        "scenario_note": "Supuestos ilustrativos, no predicciones ni promesas de rentabilidad.",
        "impact": impact, "conditional": conditional, "conditions": conditions, "missing_inputs": missing,
        "would_change": would_change, "rule_trace": trace,
        "cash": {"settled": _q(cash), "committed_low": _q(low), "committed_high": _q(high), "investable": _q(investable),
                 "investable_optimistic": _q(investable_opt)},
        "limits_applied": {k: limits[k] for k in ("issuer_cap_pct", "min_action_cad", "max_action_fraction", "est_cost_bps")} if not no_policy else None,
    }
