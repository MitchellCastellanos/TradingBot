# Plan v2: de ensayo de pareja a producto entregable (didáctico)

Estado: **borrador de planificación** (2026-12-18). Investigación web con fuentes de calidad desigual (muchas son comparativas comerciales); lo marcado "verificar" no está confirmado en fuente primaria. No es asesoría legal.

## 1. Cambio de misión
Uso: **solo Mitchell y su esposa** (no se vende ni se ofrece a terceros). "Calidad de cliente" = interfaz pulida y funciones completas, con enfoque **tutor**: recomendaciones explicadas, tips y lecciones en contexto. Se mantiene: motor determinista sin LLM, datos ficticios en repo, ejecución humana (B-lite).

## 2. Investigación: sistemas similares y qué tomar
| Categoría | Ejemplos (fuentes) | Qué hacen bien | Qué tomamos / evitamos |
|---|---|---|---|
| Educación gamificada | Robinhood (aprendizaje gamificado), Stash, Investmate, Redvest, Invstr ([Coinpaper](https://coinpaper.com/10788/best-finance-apps-for-beginner-investors), [Fool](https://www.fool.com/the-ascent/personal-finance/financial-literacy-apps), [Invstr](https://apps.apple.com/us/app/invstr-academy/id6451447787)) | Lecciones cortas, progreso visible | Micro-lecciones y rutas; evitar mecánicas que empujen a operar más (fuentes débiles/patrocinadas) |
| Simuladores | Investopedia (USD 100,000 virtuales + curso), Wall Street Survivor (cursos + ligas, sin broker), Webull paperTrade (espeja la plataforma real) ([NerdWallet](https://www.nerdwallet.com/investing/learn/virtual-trading-stock-market-simulators), [WTOP](https://wtop.com/news/2026/08/5-of-the-best-sites-for-paper-trading-stocks/)) | Curso + práctica; realismo | Nuestro diferenciador: se evalúa el **proceso** (bitácora, límites cumplidos), no solo ganar o perder |
| Seguimiento de cartera | Empower (gratis, amplio), Sharesight (dividendos/impuestos), Kubera (patrimonio), Ghostfolio (código abierto) ([AllInvestView](https://www.allinvestview.com/articles/best-portfolio-tracker/), [Quicken](https://www.quicken.com/blog/affordable-personal-finance-apps-with-investment-tracking-features-2026/)) | Vista de composición y diversificación | Vista de composición clara; no competir en agregación de cuentas |
| Hábito semanal (presupuesto) | YNAB (activo), Monarch (bueno para parejas), Copilot (diseño, resúmenes semanales) ([NerdWallet](https://www.nerdwallet.com/article/finance/best-personal-finance-software), [Penny Hoarder](https://www.thepennyhoarder.com/budgeting/budgeting-copilot-money-review/)) | Un chequeo semanal sostenido; la mayoría abandona en las primeras semanas (anecdótico) | Resumen semanal, modo pareja, onboarding que logre la primera revisión rápido |
| Explicabilidad en robo-advisors | Estudio aleatorizado en un robo-advisor francés ([paper](https://callforpapers.institutlouisbachelier.org/Papers/ea843140-065e-4cb5-8928-9e1bddd2c8d4.pdf)) | Las explicaciones gráficas **no cambiaron** la tasa de aceptación; el contexto (móvil/escritorio) importó | Medir **comprensión**, no conversión; explicaciones ligeras y agrupadas |

Brechas: no encontré documentación comparable de Brilliant, Public ni de las pantallas de Wealthsimple/Betterment; no se investigó FR/ES en detalle.

## 3. Nota legal (uso privado de la pareja)
Las reglas de asesoría (CSA 31-342, AMF, CIRO) apuntan a quien **ofrece** asesoría a terceros ([McCarthy](https://www.mccarthy.ca/en/insights/blogs/techlex/online-advisors-stand-alone-investment-managers-or-tools-portfolio-managers), [AMF](https://lautorite.qc.ca/en/professionals/fintech-financial-technology/how-the-amf-supports-innovative-firms/legislative-guidance)). Para uso propio, la app aplica **la política que ustedes definen y confirman**, así que el riesgo es bajo. Reglas que se mantienen: aviso "ejercicio educativo, no asesoría financiera", la app no recomienda valores concretos fuera de lo que ustedes cargan, y **si algún día se comparte con terceros, se detiene y se hace revisión legal** (no es asesoría legal; verificar). Francés: solo si lo quieren; para uso privado no es obligatorio.

## 4. Qué poner en el producto (pilares)
1. **Revisión guiada con "por qué" en lenguaje llano**: la `rule_trace` del motor se traduce a pasos visuales ("pasó el filtro de liquidez → pasó el límite de emisor → …").
2. **Lecciones en contexto**: micro-lecciones de 2 min disparadas por la situación real (p. ej. emisor al 21 % de un límite de 25 % → lección de concentración).
3. **Glosario inline**: toca un término y se explica con tu propio ejemplo.
4. **"¿Qué harías tú?" antes de revelar** la propuesta; se compara la intuición con el método (aprendizaje activo).
5. **Escenarios con control deslizante** (adverso/base/favorable ya existen) y "qué tendría que cambiar".
6. **Bitácora que enseña**: revisión posterior de decisiones con checklist de sesgos (anclaje, miedo a perder la oportunidad, exceso de confianza).
7. **Progreso sobrio**: rutas de aprendizaje, racha semanal suave; sin confeti ni urgencia ni premios por operar más.
8. **Modo pareja**: acuerdos, decisiones compartidas, comentarios.
9. **Resumen semanal** (recap) y recordatorio opcional local.
10. **Boleta de orden (B-lite)** para ejecutar a mano, con doble confirmación; más adelante.
Contenido: lecciones en archivos versionados (Markdown/JSON) revisados por humanos, **sin LLM**, cada una con objetivo, quiz corto y fecha de revisión.

## 4b. Catálogo de funciones (Debe / Debería / Podría; esfuerzo S, M, L)
Origen: **[inv]** = visto en la investigación; **[idea]** = propuesta mía, no verificada en fuentes.

**Debe (núcleo del ensayo)**
- Revisión guiada con "por qué" paso a paso desde la `rule_trace` [inv: explicabilidad] · M
- "¿Qué harías tú?" antes de revelar la propuesta [idea] · S
- Micro-lecciones en contexto + quiz corto [inv: educación] · L (contenido)
- Glosario inline [idea] · S
- Escenarios con control deslizante y "qué tendría que cambiar" [inv: simuladores] · M
- Bitácora que enseña (revisión posterior + lista de sesgos) [idea] · M
- Resumen semanal [inv: Copilot] · S
- Modo pareja: decisiones compartidas, acuerdos, comentarios [inv: Monarch] · M
- Interfaz pulida, accesible, responsive, modo claro/oscuro · L

**Debería**
- Rutas de aprendizaje y progreso sobrio, racha semanal suave [inv: educación gamificada] · M
- Vista de composición/diversificación (emisor, tipo, riesgo) con gráficos [inv: trackers] · M
- Metas (fondo de emergencia, entrada de casa, etc.) con barra de avance [inv: Empower/YNAB] · M
- Simulador "dinero ficticio" con comparación contra efectivo a 28 días (ya existe) y panel de resultados por proceso [inv: simuladores] · S
- Boleta de orden con doble confirmación, topes y registro de ejecución (B-lite) [idea] · M
- Calculadoras: efecto de comisiones, aporte periódico, interés compuesto [idea] · S
- Exportar/imprimir resumen en PDF [idea] · S

**Podría**
- Ligas o retos amistosos entre ustedes dos (simulado) [inv: Wall Street Survivor] · M
- Seguimiento de dividendos y calendario [inv: Sharesight] · M
- Espacio de cuentas registradas (TFSA/FHSA/RRSP): aportación y derecho de aportar [idea; verificar reglas] · M
- Importación directa de datos por lectura (Questrade API de solo lectura, o CSV de Wealthsimple tras verificar formato) · M
- Recordatorios locales (correo propio) · S
- Idioma francés/inglés · M
- Panel de "salud de cartera" con semáforo explicado · S

**Fuera por ahora:** ejecución automática de órdenes (no factible: ver estudio de factibilidad B), analítica externa, IA generativa remota con datos privados.

## 5. Fases
| Fase | Resultado | Criterio de salida |
|---|---|---|
| F0 Dirección visual | Elegir 1 de 4 bocetos (prompt en `docs/prompts/chatgpt-ui-concepts.md`) y mapearlo a pantallas reales | Boceto elegido + lista de pantallas |
| F1 Sistema de diseño | Tokens, componentes, tipografías, modo claro/oscuro, i18n ES/FR/EN | Storybook o página de componentes; axe sin violaciones |
| F2 Revisión didáctica | Pasos con "por qué", "¿qué harías tú?", escenarios | E2E de los 5 momentos + prueba con Gaby (comprensión) |
| F3 Lecciones y glosario | Motor de disparo por `rule_trace`, 8–12 lecciones iniciales | Cada lección con quiz y revisión de contenido |
| F4 Bitácora que enseña y progreso | Revisión posterior, rutas, recap | Pruebas de inmutabilidad intactas |
| F5 Calidad de entregable | Accesibilidad, rendimiento, respaldo, documentación de cliente | Gate PUBLIC-REPO/PRODUCTION con evidencia |
| F6 Datos reales y acceso | Decidir dónde viven los datos reales (PC + acceso privado, o alojado con cuentas), política confirmada, ensayo con datos propios | Gate PRODUCTION de `docs/standards/release.md` con evidencia |

## 6. Medir éxito (sin analítica externa)
Comprensión (quiz y prueba de "explícame esta recomendación"), finalización de la primera revisión, retorno semanal (local), calibración de la intuición del usuario frente al método.

## 7. Decisiones abiertas
Dónde viven los datos reales; broker (para importación); si quieren francés/inglés; qué boceto visual; licencia del repo.
