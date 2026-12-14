# Marketing / UX (GABAN marketing-readiness v2.0)
Se reportan por separado: **UX**, **consistencia comercial**, SEO y Ads (estos dos N/A).

## UX medido (laboratorio, loopback, 2026-12-14; **sin métricas de campo**)
| Recorrido | Móvil 375 | Escritorio 1440 |
|---|---|---|
| Inicio → revisión (LCP lab) | 88–140 ms | 104–108 ms |
| CLS / TBT (proxy, no INP) | 0 / 0 | 0 / 0 |
| Transferencia | ≈283 kB (sin gzip) | ≈283 kB |
Presupuestos: JS ≤ 300 kB, CLS ≤ 0.1, LCP lab ≤ 2.5 s. Campo p75 LCP/INP/CLS: **desconocido** (no hay usuarios reales medidos).
Accesibilidad: axe (WCAG 2.0/2.1/2.2 A/AA) = 0 violaciones en inicio, revisión semana 1 y 2, bitácora, cartera, import, perfil y Datos propios vacío; prueba de teclado (saltar al contenido, foco visible, un `h1`, `lang`); zoom 200 % sin scroll lateral. **Pendiente**: revisión manual con lector de pantalla real. No es una certificación.
Capturas sintéticas: `docs/evidence/`.

## Consistencia comercial
Sin ofertas, precios, testimonios, ratings ni acreditaciones. La simulación se etiqueta «ficticia/prospectiva» y «Evidencia insuficiente». Los CTA son del producto («Probar en simulación»), nunca órdenes reales; la app no opera.

## N/A justificados
SEO-01…09, ADS-01…08, MKT-P03…P07, COM-01/04: app local privada sin superficie pública, sin tags, campañas, conversiones ni mensajería. `index.html` lleva `noindex`. **Requisitos para reactivar**: producto público real → sitemap/canonical/metadatos, política de consentimiento (opt-in estricto), medición con eventos de éxito, revisión de políticas de Ads con fuentes oficiales vigentes, y evaluación legal (CASL, Loi 25).
Sin analítica ni configuración externa activada.

## Plan humano (4 revisiones voluntarias, sin tracking de terceros)
Registrar por sesión: (a) ¿se llegó rápido a una decisión comprensible? (b) ¿qué dato cambió una postura? (c) ¿el retorno tuvo un propósito? Gabriela valida que puede explicar cuánto movería, por qué y qué cambiaría su opinión; Mitchell anota fricciones. Mide experiencia, no rendimiento.
