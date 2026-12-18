# Plan v2: de ensayo de pareja a producto entregable (didáctico)

Estado: **borrador de planificación** (2026-12-18). Investigación web con fuentes de calidad desigual (muchas son comparativas comerciales); lo marcado "verificar" no está confirmado en fuente primaria. No es asesoría legal.

## 1. Cambio de misión
Antes: revisión semanal local para una pareja. Ahora: **app entregable a un cliente** con interfaz cuidada y enfoque **tutor**: recomendaciones explicadas, tips y lecciones en contexto. Se mantiene: motor determinista sin LLM, datos ficticios en repo, ejecución humana (B-lite).

## 2. Investigación: sistemas similares y qué tomar
| Categoría | Ejemplos (fuentes) | Qué hacen bien | Qué tomamos / evitamos |
|---|---|---|---|
| Educación gamificada | Robinhood (aprendizaje gamificado), Stash, Investmate, Redvest, Invstr ([Coinpaper](https://coinpaper.com/10788/best-finance-apps-for-beginner-investors), [Fool](https://www.fool.com/the-ascent/personal-finance/financial-literacy-apps), [Invstr](https://apps.apple.com/us/app/invstr-academy/id6451447787)) | Lecciones cortas, progreso visible | Micro-lecciones y rutas; evitar mecánicas que empujen a operar más (fuentes débiles/patrocinadas) |
| Simuladores | Investopedia (USD 100,000 virtuales + curso), Wall Street Survivor (cursos + ligas, sin broker), Webull paperTrade (espeja la plataforma real) ([NerdWallet](https://www.nerdwallet.com/investing/learn/virtual-trading-stock-market-simulators), [WTOP](https://wtop.com/news/2026/08/5-of-the-best-sites-for-paper-trading-stocks/)) | Curso + práctica; realismo | Nuestro diferenciador: se evalúa el **proceso** (bitácora, límites cumplidos), no solo ganar o perder |
| Seguimiento de cartera | Empower (gratis, amplio), Sharesight (dividendos/impuestos), Kubera (patrimonio), Ghostfolio (código abierto) ([AllInvestView](https://www.allinvestview.com/articles/best-portfolio-tracker/), [Quicken](https://www.quicken.com/blog/affordable-personal-finance-apps-with-investment-tracking-features-2026/)) | Vista de composición y diversificación | Vista de composición clara; no competir en agregación de cuentas |
| Hábito semanal (presupuesto) | YNAB (activo), Monarch (bueno para parejas), Copilot (diseño, resúmenes semanales) ([NerdWallet](https://www.nerdwallet.com/article/finance/best-personal-finance-software), [Penny Hoarder](https://www.thepennyhoarder.com/budgeting/budgeting-copilot-money-review/)) | Un chequeo semanal sostenido; la mayoría abandona en las primeras semanas (anecdótico) | Resumen semanal, modo pareja, onboarding que logre la primera revisión rápido |
| Explicabilidad en robo-advisors | Estudio aleatorizado en un robo-advisor francés ([paper](https://callforpapers.institutlouisbachelier.org/Papers/ea843140-065e-4cb5-8928-9e1bddd2c8d4.pdf)) | Las explicaciones gráficas **no cambiaron** la tasa de aceptación; el contexto (móvil/escritorio) importó | Medir **comprensión**, no conversión; explicaciones ligeras y agrupadas |

Brechas: no encontré documentación comparable de Brilliant, Public ni de las pantallas de Wealthsimple/Betterment; no se investigó FR/ES en detalle.

## 3. Restricción de diseño crítica: educar vs. recomendar
- CSA Staff Notice 31-342: no hay exención de "asesoría en línea"; las reglas de registro son neutrales a la tecnología y la idoneidad sigue en manos de un asesor registrado ([McCarthy](https://www.mccarthy.ca/en/insights/blogs/techlex/online-advisors-stand-alone-investment-managers-or-tools-portfolio-managers)).
- La AMF indica que modelos con IA que hacen recomendaciones de inversión **pueden requerir** registro como asesor ([AMF](https://lautorite.qc.ca/en/professionals/fintech-financial-technology/how-the-amf-supports-innovative-firms/legislative-guidance)).
- CIRO (canal sin asesoría): recomendar prohibido si respalda una decisión específica para un cliente; "información" y "herramientas de apoyo a la decisión" se distinguen de asesoría a medida ([resumen](https://www.ciro.ca/media/13896/download); era propuesta, verificar versión final).
**Consecuencia:** para un producto entregable, la app debe presentarse como **herramienta que aplica la política que el propio usuario define y confirma**, con educación e información, sin recomendar valores concretos ni ranking de productos. Hoy el motor dice "acción prioritaria: invertir X": hay que reformular ("según tu política, lo que corresponde es…") y obtener **revisión legal** antes de entregar a un cliente. Esto es riesgo abierto, no resuelto.
Otro punto a verificar: requisitos de francés para software dirigido a clientes en Québec (UI bilingüe ES/FR/EN).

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

## 5. Fases
| Fase | Resultado | Criterio de salida |
|---|---|---|
| F0 Dirección visual | Elegir 1 de 4 bocetos (prompt en `docs/prompts/chatgpt-ui-concepts.md`) y mapearlo a pantallas reales | Boceto elegido + lista de pantallas |
| F1 Sistema de diseño | Tokens, componentes, tipografías, modo claro/oscuro, i18n ES/FR/EN | Storybook o página de componentes; axe sin violaciones |
| F2 Revisión didáctica | Pasos con "por qué", "¿qué harías tú?", escenarios | E2E de los 5 momentos + prueba con Gaby (comprensión) |
| F3 Lecciones y glosario | Motor de disparo por `rule_trace`, 8–12 lecciones iniciales | Cada lección con quiz y revisión de contenido |
| F4 Bitácora que enseña y progreso | Revisión posterior, rutas, recap | Pruebas de inmutabilidad intactas |
| F5 Calidad de entregable | Accesibilidad, rendimiento, respaldo, documentación de cliente | Gate PUBLIC-REPO/PRODUCTION con evidencia |
| F6 Legal y despliegue | Revisión legal (educar vs. asesorar), términos, privacidad, identidad/cuentas | Visto bueno legal + diseño de autenticación |

## 6. Medir éxito (sin analítica externa)
Comprensión (quiz y prueba de "explícame esta recomendación"), finalización de la primera revisión, retorno semanal (local), calibración de la intuición del usuario frente al método.

## 7. Decisiones abiertas
Idioma principal y FR obligatorio; quién es el cliente y si tendrá cuentas; dónde viven los datos reales; si la entrega es producto propio o servicio; modelo de licencia; revisión legal.
