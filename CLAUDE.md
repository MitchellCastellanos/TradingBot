# TradingBot

Revisión semanal de inversiones del hogar (M1: local, privada, datos ficticios en la demo). README.md explica cómo ejecutarlo.

<!-- gaban:managed:start -->
## Estándares GABAN (sección administrada — no reemplaza otras instrucciones)
Registros: `docs/standards/` (`profile.md`, `security.md`, `marketing.md`, `controls.json`, `release.md`, `exceptions.md`).
- **Antes de cada cambio:** revisa su impacto en los controles afectados (SEC-*, UX-*, MKT-*, COM-*) y en los mapas de confianza/datos de `docs/standards/security.md`. Una ruta, proveedor, dato, dependencia o rol nuevo obliga a reevaluar.
- **Antes de abrir un PR:** pruebas negativas y positivas pasando, evidencia actualizada en `controls.json` (un control cambiado invalida su PASS anterior) y documentación al día.
- **Antes de cualquier release/publicación:** gate PUBLIC-REPO / PRODUCTION / PAID-ADS en `docs/standards/release.md`. Ninguno se da por GO sin evidencia; un YAML de CI no es enforcement hasta verificar las reglas de rama.
- Datos reales (SQLite, CSV, exportaciones, respaldos, logs) **nunca** en Git ni en capturas; solo fixtures ficticios. No enviar datos privados a modelos. M1 no usa LLM remoto.
<!-- gaban:managed:end -->

## Comandos
- Backend: `cd backend && .venv/bin/python -m pytest -W ignore` · `ruff check backend scripts`
- Frontend: `cd frontend && npm run typecheck && npm run lint && npm run build`
- E2E: `cd e2e && TB_PYTHON=../backend/.venv/bin/python npx playwright test --trace off`
- Higiene: `python3 scripts/check_repo_hygiene.py`
- Ejecutor cripto (TypeScript): `cd executor && npm test && npm run typecheck` (DRY_RUN por defecto; ver `executor/README.md`)
