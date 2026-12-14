# Release y gates (GABAN)
Revisión técnica GABAN ≠ certificación ni aprobación del dueño. Commit evaluado: ver `controls.json` (`commit_evidence`). Entorno: contenedor cloud (Linux, Python 3.13, Node 22, Chromium/Playwright 1.63).

| Gate | Estado | Razón |
|---|---|---|
| **LOCAL-DEMO** | **GO** (demo local con datos ficticios) | pytest 64/64, ruff, tsc, eslint, build, e2e 6/6 (axe 0 violaciones), higiene PASS |
| **PUBLIC-REPO** | **NO-GO** (no solicitado) | Licencia sin elegir (SEC-29), historial remoto sin revisar, reglas de rama no verificadas (NEEDS-ACCESS), sin aprobación del dueño. Se activa al pedir hacer público el repo |
| **PRODUCTION** | **Fuera de alcance** | No hay despliegue. Se activaría con cualquier exposición en red o datos reales de terceros: exige identidad/autorización, revisión *High Risk* independiente, ASVS, respaldo cifrado |
| **PAID-ADS** | **N/A** | Sin campañas, conversiones ni destino público |

## Checklist PUBLIC-REPO (pendiente)
Licencia elegida por el dueño · revisión de historial remoto · reglas de rama + checks requeridos (CI es *configuración preparada*, no enforcement hasta verificarlo) · README veraz · contacto de seguridad · permisos de PI.

## Futuro release
Dueño: Mitchell. Rollback: `git revert` + restaurar respaldo previo. Smoke test: `python -m app` → `/api/health` → abrir revisión Demo → «Esperar por liquidez» tras avanzar semana.

## Evidencia de aceptación (A01–A08)
| ID | Estado | Evidencia |
|---|---|---|
| A01 | PASS | `test_week1_matches_frozen_expectations`, `test_unknown_commitments_is_conditional_with_question`, `test_variant_zero_contribution`; e2e semana 1 |
| A02 | PASS | `test_decisions_chain_…`, `test_week2_waits_for_liquidity_and_simulation_stays_intact`; e2e bitácora |
| A03 | PASS | `test_ledger.py` (compra/venta/reinversión/retiro/traslado/comisión/apertura; +48 separado; costo desconocido) |
| A04 | PASS | `test_issuer_exposure_840…`, `test_partial_composition_marked`, `test_same_ticker_other_market…`, `test_stale_and_missing_price_flags` |
| A05 | PASS | `test_import_backup.py` (preview, reimport, doble submit, idénticas, fallo parcial) + `test_external_execution_reconciles…` |
| A06 | PASS | `test_simulation_limit_violation_fails_even_when_profitable`, `…in_observation…`; evidencia insuficiente visible |
| A07 | PARTIAL | e2e 375/1440, axe, teclado, zoom 200 %, capturas; falta revisión manual con lector de pantalla |
| A08 | PARTIAL | aislamiento, persistencia, restauración y controles PASS; ver controls.json (21 PARTIAL, 2 NEEDS-INPUT, 1 NOT-VERIFIED) |
Aceptación real de Gabriela, compatibilidad de un CSV real y publicación: evidencia propia, **no** cubierta aquí.
