# TradingBot — revisión semanal del hogar (M1)

App **local y privada** para responder cada semana: *«Con el dinero disponible y lo ya invertido, ¿qué haríamos hoy y qué tendría que cambiar para hacer algo distinto?»* — y, al volver, *qué decidimos, qué cambió y si toca revisar*.
No ejecuta operaciones, no usa LLM, no envía datos a terceros. **La demo usa solo cifras ficticias.** No es asesoría financiera.

## Instalar y ejecutar (Python 3.11+, Node 20+)
**macOS / Linux**
```bash
scripts/setup.sh
scripts/run.sh          # http://127.0.0.1:8765
```
**Windows (PowerShell)**
```powershell
scripts\setup.ps1
scripts\run.ps1
```
Abre `http://127.0.0.1:8765`: la demo se siembra sola (semana 1: «Invertir CAD 200»). En «Revisión» → *Herramientas de la demo* → **Avanzar a la semana siguiente** (gasto adelantado, reserva CAD 1,300 → «Esperar por liquidez»). **Reiniciar demo** solo afecta al espacio Demo.
Desarrollo: `cd backend && .venv/bin/python -m app` y `cd frontend && TRADINGBOT_DEV=1 …` (ver `frontend/vite.config.ts`).

## Datos propios, CSV y respaldo
- Los datos viven fuera de Git: `~/.tradingbot` (Windows: `%LOCALAPPDATA%\TradingBot`) o `TRADINGBOT_DATA_DIR` (se rechaza si cae dentro del repo).
- CSV normalizado: `fixtures/sample_import.csv` o descarga la plantilla en Cartera → Importar CSV. Vista previa → confirmación atómica e idempotente. **No es un formato oficial de Wealthsimple** (verificación pendiente, ver `docs/sources.md`).
- Respaldo/restauración (detén el servidor antes): `python -m app.backup create --space own` y `python -m app.backup restore --file <respaldo> --to <ruta nueva>` desde `backend/`.

## Pruebas
```bash
cd backend && .venv/bin/python -m pytest -W ignore && .venv/bin/ruff check . ../scripts
cd frontend && npm run typecheck && npm run lint && npm run build
cd e2e && TB_PYTHON=../backend/.venv/bin/python npx playwright test --trace off   # (opcional) PW_CHROMIUM=/ruta/a/chromium
python3 scripts/check_repo_hygiene.py
```
## Documentación
`docs/discovery.md` (alcance, preguntas, mejoras) · `docs/architecture.md` (arquitectura y decisiones) · `docs/sources.md` · `docs/standards/` (registros GABAN: perfil, seguridad, marketing, controles, release, excepciones) · `fixtures/expected_demo.json` (resultados esperados congelados).

## Demo pública con clave (opcional, datos ficticios)
Solo para mostrar el flujo a otra persona. **Nunca con datos reales**: el espacio «Datos propios» queda desactivado.
Variables: `TRADINGBOT_PUBLIC_DEMO=1`, `TRADINGBOT_ACCESS_PASSWORD` (≥12 caracteres, como secreto del host), `TRADINGBOT_ALLOWED_HOSTS` (dominio público).
El `Dockerfile` la empaqueta; requiere HTTPS del host, **una sola instancia** y un volumen en `/data`. El estado de la demo es compartido (un solo SQLite).

## Despliegue automático de la demo (Fly.io)
Flujo de ramas: se desarrolla en ramas de trabajo (`claude/...`, `feat/...`), el CI corre en todas, y **`main` es la rama por defecto y la única que despliega**. Al llegar un commit a `main` con CI verde, el job `deploy-demo` redespliega la demo ficticia, espera a que `/api/health` responda y falla si no lo hace. También se puede lanzar a mano: GitHub → Actions → ci → Run workflow (rama `main`).

Se activa cuando el dueño crea un token **de esa app** y lo guarda como secreto del repo:
```bash
fly tokens create deploy -a tradingbot-ktfscg   # copia el valor
```
GitHub → Settings → Secrets and variables → Actions → New repository secret → `FLY_API_TOKEN`. Nunca pegues el token en el chat ni en el código. Cada despliegue reinicia los datos de la demo.
