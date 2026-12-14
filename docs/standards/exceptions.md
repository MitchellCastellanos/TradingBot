# Excepciones y riesgos aceptados
Ninguna excepción ni riesgo aceptado vigente. (Un riesgo aceptado requiere dueño, alcance, compensación, caducidad y aprobación explícita; no sustituye gates.)

## Incidencias de la sesión (corregidas, FIXED)
- 2026-12-14 · Carrera de primer arranque (dos peticiones migrando/sembrando a la vez → 500). Corregida con lock de inicialización y verificación dentro de la transacción; prueba `test_first_start_concurrent_requests_do_not_race`.
- 2026-12-14 · Scroll lateral de 13 px en Bitácora móvil (insignias `nowrap`). Corregido; cubierto por e2e.
- 2026-12-14 · Mensaje de confirmación perdido al avanzar/reiniciar la demo (remontaje). Corregido con aviso global.
