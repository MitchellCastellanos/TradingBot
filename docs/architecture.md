# Arquitectura M1

```
 Navegador (React/TS, 127.0.0.1)
      │  HTTP JSON (+ text/csv)   ← frontera 1: Host/Origin/CSRF/tamaño
      ▼
 FastAPI (loopback)  ── reviews / csvimport / simulation / engine (puro) ──► ledger + valuation + exposure
      │                                                                          │
      ▼  frontera 2: SQLite por ámbito                                           ▼
 demo.db   own.db   (fuera de Git, 0600)       Un solo libro contable, un solo motor de reglas
```
Fronteras de confianza: (1) navegador/API · (2) API/SQLite · (3) CSV/importador (el CSV es dato) · (4) Demo / Datos propios / Simulación · (5) GitHub/artefactos (solo fixtures ficticios).

## Decisiones (ADR resumidos)
- **ADR-1 Stack:** Python 3.11+/FastAPI/SQLite + React/TS/Vite. Python por `Decimal` exacto y migraciones simples; SQLite por local-first; un proceso, sin worker ni microservicios. Alternativa descartada: todo en TypeScript (sin `Decimal` nativo).
- **ADR-2 Un archivo SQLite por ámbito:** aislamiento fuerte Demo/Datos propios; reset solo borra `demo.db`.
- **ADR-3 Libro por efectos firmados en efectivo + comisiones como filas separadas** (no se restan dos veces); reinversión = dividendo + compra enlazados; traslado = dos extremos con `link_id`.
- **ADR-4 Veredicto inmutable:** triggers SQL impiden reescribir revisiones, decisiones, simulaciones y snapshots; los cambios son versiones/decisiones enlazadas.
- **ADR-5 Motor puro y sin LLM:** `engine.decide()` recibe datos, devuelve resultado + rastro de reglas; mismas entradas ⇒ mismo resultado (probado).
- **ADR-6 TypeScript 6.0.x** (no 7): `typescript-eslint` aún no declara soporte para 7; se revisa al actualizar.
- **ADR-7 Redondeo:** `Decimal`, ROUND_HALF_UP a centavos solo al registrar/presentar; cantidades hasta 8 decimales; FX orientado (`USD/CAD = CAD por USD`).

## Modelo de datos (resumen)
`accounts · instruments(symbol+market+currency) · prices · fx_rates · etf_composition(+coverage) · transactions · commitments · answers · profile_versions · policy_versions · ideas · snapshots · reviews · decisions · executions · sim_entries · import_previews/batches · audit_log`. Fechas separadas: posición (`trade_date`), liquidación, precio, FX, consulta (`queried_at`).

## Métricas de rendimiento (presupuesto)
JS ≤ 300 kB (actual ≈ 276 kB, 83 kB gzip), CSS ≤ 15 kB, API local p95 ≤ 150 ms; sin métricas de campo (app local). Mediciones de laboratorio en `docs/standards/marketing.md`.
