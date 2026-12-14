# Descubrimiento y revisión de alcance (M1)

Estado de cada afirmación: **[C]** confirmada · **[P]** provisional (supuesto de trabajo) · **[?]** pendiente.

## 1. Qué resuelve M1 y qué queda para después
Resuelve: «Con el dinero disponible esta semana y lo que ya tenemos invertido, ¿qué haríamos hoy y qué tendría que cambiar para hacer algo distinto?», y al volver, «qué decidimos, qué cambió y si toca revisar». **[C]** (Prompt Maestro v3.0).
Pasa a roadmap: dashboard amplio con rangos, laboratorio de backtesting (200 sesiones), brief diario, app móvil nativa, conectores, ejecución, LLM, cuentas registradas (TFSA/RRSP/FHSA/RESP), producto público. Web responsive local **sí** está en M1.

## 2. Preguntas iniciales (máx. 6, agrupadas; se admite rango o «No lo sé todavía»)
No bloquean la demo: el caso ficticio ya está congelado y la app pregunta en contexto.
1. **Capital y flujo:** capital inicial aproximado y aporte semanal/mensual esperado (rango).
2. **Reserva y deudas:** reserva de emergencia, deudas con pago próximo y efectivo que NO se debe tocar.
3. **Metas con fechas:** gastos próximos con fecha y monto (¿cambia el ingreso tras la licencia de Gabriela? solo si afecta una decisión).
4. **Qué tienen hoy:** inversiones y tipo de cuenta (sin números completos de cuenta, sin credenciales).
5. **Horizonte y tolerancia:** capacidad vs. tolerancia emocional a una pérdida (¿cuánto CAD los haría cambiar de plan?).
6. **Aprobación y ritmo:** quién confirma una política, cada cuánto revisan, ¿Gabriela y Mitchell deciden juntos o cada uno su parte?
Después del onboarding: hasta 3 datos decisivos por ronda, en el punto donde cambian el resultado (la app ya lo hace con «dinero comprometido» y «política»).

## 3. Auditoría de supuestos
| Supuesto | Estado | Nota |
|---|---|---|
| Un hogar, CAD, America/Toronto, español con términos en inglés explicados | [C] | |
| Los usuarios ejecutan fuera; la app nunca opera | [C] | |
| Referencia de simulación: mismas posiciones + capital como efectivo | [P] | A confirmar antes de usarla fuera de la demo |
| Límite por emisor 25 %, mínimo útil CAD 100, máx. 50 % del invertible, costo 50 pb | [P] | Ficticios; en Datos propios no rigen hasta confirmarse |
| Formato CSV Wealthsimple | [?] **NEEDS-ACCESS** | `help.wealthsimple.com` bloqueado por la red de la sesión; ver `docs/sources.md` |
| Multi-moneda | [P] | El modelo valora USD con FX fechado (probado); el importador M1 rechaza filas no-CAD |

## 4. Referencias examinadas (patrones, interfaz original)
Fuentes oficiales no se pudieron abrir (red restringida); se usaron como **patrones conocidos**, sin copiar interfaz y sin afirmar detalles no verificados:
- Wealthsimple / Portfolio Visualizer → saldo, flujos y valoración separados; cobertura de datos visible.
- Apps de finanzas personales / flujos de revisión → recuperar la última decisión sin reconstruirla.
- QuantConnect / Composer → reproducibilidad (versión de reglas + datos fechados) para la simulación futura.

## 5. Prueba en papel
- **Gaby (aporte cero y gasto adelantado):** abre → ve 3 cifras → «Esperar por liquidez» con la razón y qué cambiaría (aporte ≥ CAD 200 invertible). Aporte cero no rompe el flujo (variante `zero_contribution`).
- **Mitchell (reimportación y reconciliación):** importa CSV → vista previa → confirma; reimporta el mismo archivo → todo «Duplicada»; confirma una ejecución externa → se concilia con el CSV sin segundo asiento.

## 6. Tres mejoras elegidas para M1
1. **Respuesta condicional con pregunta en contexto** (rango o «No lo sé»): claridad y confianza cuando falta un dato.
2. **«Qué cambiaría esta respuesta»** con cifras (liquidez, gasto, fuente que envejece, posición que crece): consistencia entre semanas.
3. **Aporte ≠ rendimiento** siempre separado (+CAD 48 frente a CAD 1,200): confianza contable.
Descartadas por ahora: gráfica de saldo (solo si ayuda a un cambio material), filtros de bitácora, alertas.

## 7. Mapa
Pantallas: Revisión · Cartera (+Añadir/Importar) · Bitácora (+Simulación) · Perfil y política. Datos: `docs/architecture.md`. Riesgos: ver `docs/standards/security.md`. Decisiones abiertas: referencia de simulación, política real, formato CSV real, licencia, perfil familiar.
Pipeline de prueba: `ruff` + `pytest` (backend) · `tsc` + `eslint` + `vite build` (frontend) · Playwright + axe (e2e) · escaneos de secretos y dependencias en CI.

## 8. Criterios de aceptación
A01–A08 del encargo; evidencia por criterio en `docs/standards/release.md`.
