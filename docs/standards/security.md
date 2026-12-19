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

## Ejecutor automático de cripto (nuevo, 2026-12-18) — `executor/`
Reevaluación por proveedor/dato/ruta/credencial nuevos. Alcance: solo Solana (USDC ⇄ tokens permitidos); acciones/ETF siguen manuales.
| Frontera | Riesgo | Control (prueba) |
|---|---|---|
| Ejecutor ↔ Jupiter (`api.jup.ag`) | orden manipulada, ruta no permitida, precio movido | solo ruta Metis, priceImpact/slippage/expiración validados, orden fresca tras aprobar con tope de deriva, `/execute` sin reintento (`risk.test.ts`, `engine.test.ts`) |
| Ejecutor ↔ Privy | firma indebida, clave expuesta | wallet con dueño + política DENY por defecto (programas Jupiter/System/Token/ATA/ComputeBudget); clave de autorización solo en variable de entorno, jamás en repo (`privy.test.ts`) |
| Ejecutor ↔ Telegram | aprobación suplantada | nonce de un solo uso, chat.id y from.id = `TELEGRAM_CHAT_ID`, timeout 30 s (`telegram.test.ts`) |
| Ejecutor ↔ Helius | RPC no confiable | solo lectura/confirmación; sin webhooks públicos (`misc.test.ts`) |
| Señales → ejecutor | inyección | carpeta local (0700), JSON estricto (zod), ≤10 KB, id idempotente |
Credenciales: variables de entorno (nunca en Git; `.gitignore` + `check_repo_hygiene.py`); logs sin montos ni secretos. **Tope real de fondos = saldo de la wallet operativa.** Kill switch (`/kill`) y resultado desconocido ⇒ kill automático. Diario SQLite en `~/.tradingbot/executor` (fuera del repo). Pendiente de verificar con servicios reales: ver `executor/README.md`.
Decisión del usuario (2026-12-18, enmienda de "Sin LLM"): la futura capa de IA podrá ver datos completos (nunca credenciales/números de cuenta/frases de recuperación); su salida solo propone, el motor determinista y las políticas deciden. Ver `exceptions.md`.

### Rutas nuevas (2026-12-18)
`GET /api/{space}/history` (snapshots, solo lectura) y `GET /api/{space}/executor` (solo lectura): en Demo devuelve un guion ficticio sin secretos (`test_executor_view_is_demo_fixture_and_never_leaks_secrets`); en Datos propios dice "no conectado". El botón "Detener todo" de la demo es solo de interfaz; con el ejecutor real deberá escribir su kill switch (reevaluar entonces). Las peticiones al espacio demo se serializan con el reinicio (`DEMO_LOCK`) para evitar carreras que producían 500.

### Ejecutor ↔ app y estrategia (2026-12-18)
| Frontera | Riesgo | Control (prueba) |
|---|---|---|
| App ← `status.json` | archivo manipulado/enorme/obsoleto | límite 256 KB, solo números/enum validados, `stale` a los 30 s, sin secretos (`test_executor_status_stale_corrupt_and_hostile`, `strategy.test.ts`) |
| App → `control.json` | pausa/reanudación no autorizada | ruta POST con CSRF + Origin, cuerpo estricto, 0600, solo compras, el ejecutor decide y registra (`test_executor_control_…`) |
| Estrategia → señal | operar a ciegas / en desplome | historial mínimo, ventana, caída máxima, rebote, impacto de precio de la muestra, una señal por hora y token, pasa por riesgo+aprobación (`strategy.test.ts`) |
Pendiente: aprobar desde la web (hoy solo Telegram) y prueba real de la estrategia con precios vivos en DRY_RUN.

### Despliegue de la demo (2026-12-18)
Job `deploy-demo` (CI): solo tras pruebas verdes, solo rama por defecto (`main`), solo push o ejecución manual, con verificación de `/api/health` posterior, token de despliegue limitado a la app `tradingbot-ktfscg` guardado como secreto del repo (no en Git); sin secreto se omite. Instala `flyctl` desde fly.io (sin acciones de terceros; sin fijar versión: riesgo de suministro aceptado para una demo ficticia). Nunca despliega datos reales: el contenedor siembra solo la demo.
