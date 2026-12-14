# Seguridad (GABAN security-readiness v2.0)
Este archivo es **privado en espíritu**: no incluye detalles explotables; los registros por control están en `controls.json`.

## Supuesto de usuario/dispositivo (SEC-02)
Un solo usuario en un dispositivo de confianza; proceso en loopback; **sin autenticación**. Un bind público, preview o uso en red con datos reales requiere otro diseño (identidad/autorización) y autorización explícita; `python -m app` rechaza hosts no-loopback.

## Fronteras de confianza y controles
| Frontera | Riesgo | Control (prueba) |
|---|---|---|
| Navegador ↔ API | CSRF, rebinding, origen ajeno | Host allowlist, Origin, `Sec-Fetch-Site`, token CSRF, sin CORS, CSP/XFO/nosniff/no-store (`test_api_security.py`) |
| API ↔ SQLite | inyección, corrupción, carreras | SQL parametrizado, `BEGIN IMMEDIATE`, triggers de inmutabilidad, migraciones transaccionales, lock de primer arranque |
| CSV ↔ importador | archivos grandes/maliciosos, fórmulas, duplicados | ≤256 kB/2000 filas, tipos estrictos, CSV=dato, exportación con escape de fórmulas, confirmación atómica/idempotente/stale (`test_import_backup.py`) |
| Demo / Datos propios / Simulación | mezcla de datos | un archivo SQLite por espacio; reset solo Demo con frase; simulación en tablas propias que nunca tocan `transactions` |
| GitHub / artefactos | fuga de datos reales | `.gitignore`, `check_repo_hygiene.py` (falla/pasa), CI sin secretos ni acciones de terceros |

## Datos (SEC-10)
Inventario: movimientos, posiciones, compromisos, perfil, política, decisiones. Propósito: revisión familiar. Destinatarios: ninguno. Retención: hasta que el usuario borre (el reset borra solo Demo; para Datos propios: eliminar `own.db`). Exportación: CSV seguro. Ubicación: `~/.tradingbot` o `%LOCALAPPDATA%\TradingBot` (0700/0600), **rechazada si cae dentro del repo**. Sin credenciales, códigos, números completos de cuenta ni frases de recuperación.

## Recuperación (SEC-11/30)
Detener el servidor → `python -m app.backup create --space own` (API de backup de SQLite, 0600, `integrity_check`) → restaurar con `restore --file … --to <ruta nueva>` y mover el archivo manualmente (no se sobrescribe en silencio). **RPO esperado ≤ 1 semana** (respaldo tras cada revisión); **RTO ≤ 1 hora**. Simulacro aislado con datos ficticios: 2026-12-14 (ver controls.json). Respaldos sin cifrar: guardarlos solo en un disco cifrado del usuario.

## Incidente (SEC-18/27) — responsable: Mitchell
1) Dejar de usar la app y detener el proceso. 2) Si hubo exposición de archivos: rotar cualquier credencial relacionada (M1 no guarda ninguna) y mover/borrar copias. 3) Respaldar el estado actual para análisis. 4) Decidir con Gabriela si hay obligación de notificar (Loi 25 si hay terceros afectados; hoy uso doméstico). 5) Restaurar desde respaldo y registrar la causa en `exceptions.md`.

## Suministro (SEC-07/24)
`package-lock.json` (frontend/e2e), `requirements.txt` + `requirements.lock` (sin hashes: pendiente). `npm audit` y `pip-audit` limpios el 2026-12-14. CI sin acciones de terceros. **SBOM**: no requerido por ahora (app local no distribuida; decisión provisional). TypeScript fijado a 6.0.x por compatibilidad de `typescript-eslint`.

## Sin LLM (SEC-19 N/A)
El motor es determinista; textos de CSV nunca se interpretan como instrucciones. Si se añade IA: tratar contenido externo como dato, cálculos y permisos en código, sin datos privados a modelos remotos.
