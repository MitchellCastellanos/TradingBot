# Fuentes externas y su verificación

Formato: URL · fecha de intento · requisito · alcance · verificación.

| URL | Fecha | Requisito que alimenta | Alcance | Estado |
|---|---|---|---|---|
| https://help.wealthsimple.com/hc/en-ca/articles/360056580894-Find-your-monthly-statements | 2026-12-14 | Variante de extracto/exportación de Wealthsimple | Importador CSV real | **NEEDS-ACCESS** (host bloqueado, HTTP 403 del proxy de la sesión). No se afirma ninguna variante Wealthsimple. M1 usa un CSV **normalizado propio**. |
| Documentación oficial de FastAPI/Vite/React/Playwright | 2026-12-14 | Versiones y APIs vigentes | Stack | **NOT-VERIFIED** (no se consultó en línea); versiones tomadas del registro de paquetes y fijadas; el comportamiento se verifica con las pruebas. |
| https://www.w3.org/TR/WCAG22/ | 2026-12-14 | WCAG 2.2 AA | UX-04 | **NOT-VERIFIED** en línea; se usan axe (etiquetas wcag22aa) + revisión manual. |
| https://developers.google.com/search/docs · Ads · GA4 | — | SEO/Ads | — | **NOT-APPLICABLE** (app local sin superficie pública; ver marketing.md). |
| Quebec Loi 25 · PIPEDA · CRA/Québec (cuentas registradas) | — | Privacidad y reglas fiscales | Piloto familiar / producto futuro | **NEEDS-INPUT**: requiere revisión calificada antes de exponer datos a terceros. |

Siguiente acción: pedir al propietario que permita `help.wealthsimple.com` o que aporte un extracto **anonimizado** para diseñar el mapeo real.
