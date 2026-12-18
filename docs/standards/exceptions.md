# Excepciones y riesgos aceptados
Excepciones vigentes: EX-01 y EX-02 (abajo), ambas decididas por el usuario el 2026-12-18. (Un riesgo aceptado requiere dueño, alcance, compensación, caducidad y aprobación explícita; no sustituye gates.)

## Incidencias de la sesión (corregidas, FIXED)
- 2026-12-14 · Carrera de primer arranque (dos peticiones migrando/sembrando a la vez → 500). Corregida con lock de inicialización y verificación dentro de la transacción; prueba `test_first_start_concurrent_requests_do_not_race`.
- 2026-12-14 · Scroll lateral de 13 px en Bitácora móvil (insignias `nowrap`). Corregido; cubierto por e2e.
- 2026-12-14 · Mensaje de confirmación perdido al avanzar/reiniciar la demo (remontaje). Corregido con aviso global.

## Excepciones decididas por el usuario
- **EX-01 · 2026-12-18 · Dueño: Mitchell · IA con datos completos.** Se enmienda "M1 no usa LLM remoto / no enviar datos privados a modelos": la capa de IA futura podrá recibir datos completos del hogar. Compensación: nunca credenciales ni números completos de cuenta; clave de API solo en servidor; HTTPS; registrar qué se envía; revisar retención del proveedor; salida validada por el motor determinista. Caduca: al implementar la capa (reevaluar con pruebas negativas).
- **EX-02 · 2026-12-18 · Dueño: Mitchell · Ejecución automática en cripto.** Se enmienda "sin credenciales / sin servicios externos": el ejecutor usa claves de Jupiter/Privy/Helius/Telegram en variables de entorno. Compensación: DRY_RUN por defecto, doble seguro `ENABLE_LIVE`, política Privy DENY, tope = saldo fondeado, kill switch, aprobación por Telegram. Caduca: antes de la primera operación real (revisar con evidencia de DRY_RUN).
