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
- Recomendación asistida por IA con explicación didáctica, validada por el motor (sección 4c) · L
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

**Fuera por ahora:** ejecución automática de órdenes (no factible: ver estudio de factibilidad B) y analítica externa. La IA remota entra con las condiciones de la sección 4c.

## 4c. Capa de IA: "te recomiendo esto porque…" (decisión de Mitchell, 2026-12-18)
Mitchell quiere que la app haga casi todo y use un modelo de IA por API (pagado) para recomendar y explicar. Esto **enmienda** la regla original "M1 sin LLM remoto / sin datos privados a modelos": rige lo siguiente hasta nueva orden.

**Arquitectura propuesta: el modelo propone y explica; el motor decide qué es permitido.**
1. El motor determinista (R0–R7) sigue siendo la **autoridad**: calcula el disponible, límites (emisor 25 %, monto mínimo, costos) y qué acciones son **admisibles**.
2. El modelo recibe un resumen estructurado y devuelve **JSON validado** con: acción elegida **entre las admisibles**, razones y una explicación didáctica ("te recomiendo X porque…, y esto te enseña…"). Si la salida viola un límite, no cumple el esquema o cita una cifra que no coincide con los datos, **se descarta** y se muestra la decisión del motor.
3. Todo queda en la bitácora: entrada enviada, salida, versión del modelo y del prompt, y qué eligió el humano. Reproducible y auditable.
4. El humano confirma siempre (la app prepara la boleta; ejecutan ustedes en su broker).
5. Sin IA disponible, la app sigue funcionando con las explicaciones del motor (degradación elegante). Tope de gasto diario y por mes.

**Privacidad (decisión de Mitchell, 2026-12-18): el modelo puede ver los datos completos** de la cartera para evaluar a fondo. Se mantienen estas líneas: la app **nunca guarda ni envía** credenciales, números de cuenta completos ni frases de recuperación; antes de usar datos reales hay que revisar las condiciones de retención y entrenamiento del proveedor (verificar); la clave de API vive solo en el servidor; envío solo por HTTPS y con registro de qué se envió.

**Dos carriles de recomendación (alcance "casi autónomo", pero con humano):**
- **Dentro de tu política:** acciones admisibles según límites confirmados; se pueden convertir en boleta de orden.
- **Ideas fuera de la caja:** propuestas exploratorias que pueden salirse de la política (otra asignación, otro tipo de activo, esperar, reducir, estrategias de referencia como carteras clásicas simuladas contra la propia). Van **etiquetadas** como exploratorias, con riesgos, supuestos y alternativas; **no generan boleta** hasta que ustedes las acepten explícitamente como excepción registrada (o cambien la política). Funcionan como un "mentor" que amplía el abanico, no como copia automática de nadie. La clave de API vive solo en el servidor (variable de entorno o secreto del host), nunca en Git ni en el navegador.

**Riesgos reconocidos:** el modelo puede equivocarse con seguridad; la explicación convincente no es garantía de acierto; por eso decide el motor, no el modelo. Contenido educativo: lecciones fijas revisadas; el modelo solo personaliza la explicación.

**Pasos de gobierno (CLAUDE.md):** al implementarlo hay que actualizar `docs/standards/security.md` (nuevo proveedor externo y flujo de datos), reevaluar controles en `controls.json`, añadir pruebas negativas (salida inválida, inyección en notas de usuario, exceso de gasto, caída del proveedor) y registrar la excepción a la regla original en `docs/standards/exceptions.md`.

## 4d. Capa didáctica: glosario con ayuda al pasar el cursor (decisión 2026-12-19)
Objetivo: que nada requiera saber jerga previa. Cada término que lo necesite se explica **en el lugar donde aparece**.
- **Componente `Term`**: palabra con subrayado punteado; al pasar el cursor, enfocar con teclado o tocar (móvil) abre una tarjeta corta: *qué es* (1 frase), *por qué importa aquí* (con **sus propias cifras**, p. ej. "ACME pesa 21 % y su límite es 25 %") y enlace "Aprender más" a la lección. Accesible: `aria-describedby`, cierra con Esc, no depende solo del hover.
- **Glosario único versionado** (`frontend/src/glossary.ts` o JSON): fuente única para tarjetas, página "Aprendizaje" y lecciones; cada entrada con fecha de revisión humana. Sin LLM para el texto base.
- **Primeros términos**: stop loss, take profit, trailing stop, deslizamiento (slippage), impacto de precio, liquidez, efectivo invertible, comprometido, límite por emisor, concentración, ETF, USDC, DRY_RUN/simulación, kill switch, ACB (costo base), disposición (impuestos), exposición, rendimiento vs aporte.
- **Más formas de enseñar**: "¿Por qué me lo muestra?" en cada tarjeta; modo "explícamelo simple/detallado"; misiones que usan lo que pasó esta semana; "¿qué pasa si…?" ya existe en la solicitud del ejecutor y se extiende a toda la revisión.
- Esfuerzo: S para el componente + glosario inicial; M para ligarlo a lecciones y misiones.

## 4e. Dinero extra: "Llegó dinero extra" con horizonte (decisión 2026-12-19)
**Hoy:** la app ya registra aportes (CSV o efectivo manual en Cartera) y la revisión semanal los reconoce ("Entró un aporte… no cuenta como rendimiento"), pero **no pregunta para qué es ni cuándo se necesita**, y no aconseja específicamente sobre ese dinero.
**Propuesta:**
1. **Entrada**: botón "Llegó dinero extra" en Inicio (y en Revisión). Campos: monto, origen (bono, reembolso, regalo, venta, otro), **cuándo lo necesitarán** (menos de 3 meses · 3–12 meses · 1–3 años · más de 3 años · no sé) y si ya hay fondo de emergencia y deudas con interés alto.
2. **Consejo determinista primero** (sin IA): el motor aplica reglas explicables y muestra el "por qué" paso a paso:
   - Horizonte corto → **no invertir en activos volátiles**: efectivo/ahorro de alto interés o equivalentes seguros; lo que se necesita pronto no se arriesga.
   - Fondo de emergencia incompleto o deuda cara → primero eso.
   - Horizonte medio → mezcla prudente; horizonte largo → según la política confirmada y los límites (emisor, cripto).
   - Cuenta donde conviene ponerlo (TFSA/FHSA/RRSP: espacio de aportación y reglas **[verificar con fuentes oficiales antes de codificar]**).
   - Siempre: "qué tendría que cambiar para que el consejo fuera distinto" (p. ej. "si lo necesitaran en 2 años en vez de 6 meses…").
3. **Carriles**: "Dentro de tu política" (con boleta) e "Ideas fuera de la caja" (etiquetadas, sin boleta).
4. **Registro**: solo al confirmar se guarda como aporte (no cuenta como rendimiento) con su horizonte en la bitácora, y se enlaza con la revisión de esa semana.
5. **Después, IA** (sección 4c): el modelo personaliza la explicación y propone alternativas, pero el motor valida que respete límites y horizonte.
**Gobierno (CLAUDE.md):** ruta nueva (`POST /api/{space}/windfall/advice`, sin persistir hasta confirmar) ⇒ reevaluar controles SEC/UX y `docs/standards/security.md`; pruebas negativas (monto ≤ 0 o enorme, horizonte inválido, doble envío, campos extra) y positivas (cada horizonte). Esfuerzo: M.

## 5. Fases
| Fase | Resultado | Criterio de salida |
|---|---|---|
| F0 Dirección visual | Elegir 1 de 4 bocetos (prompt en `docs/prompts/chatgpt-ui-concepts.md`) y mapearlo a pantallas reales | Boceto elegido + lista de pantallas |
| F1 Sistema de diseño | Tokens, componentes, tipografías, modo claro/oscuro, i18n ES/FR/EN | Storybook o página de componentes; axe sin violaciones |
| F2a Glosario con ayuda al pasar el cursor (4d) | Componente `Term` + glosario inicial de ~20 términos | axe sin violaciones; teclado y móvil; texto revisado |
| F2b Dinero extra con horizonte (4e) | Flujo "Llegó dinero extra" con consejo determinista y bitácora | Pruebas negativas/positivas; controles reevaluados |
| F2 Revisión didáctica | Pasos con "por qué", "¿qué harías tú?", escenarios | E2E de los 5 momentos + prueba con Gaby (comprensión) |
| F3 Lecciones y glosario | Motor de disparo por `rule_trace`, 8–12 lecciones iniciales | Cada lección con quiz y revisión de contenido |
| F4 Bitácora que enseña y progreso | Revisión posterior, rutas, recap | Pruebas de inmutabilidad intactas |
| F5 Calidad de entregable | Accesibilidad, rendimiento, respaldo, documentación de cliente | Gate PUBLIC-REPO/PRODUCTION con evidencia |
| F6 Datos reales y acceso | Decidir dónde viven los datos reales (PC + acceso privado, o alojado con cuentas), política confirmada, ensayo con datos propios | Gate PRODUCTION de `docs/standards/release.md` con evidencia |

## 6. Medir éxito (sin analítica externa)
Comprensión (quiz y prueba de "explícame esta recomendación"), finalización de la primera revisión, retorno semanal (local), calibración de la intuición del usuario frente al método.

## 7. Decisiones abiertas
Dónde viven los datos reales; broker (para importación); si quieren francés/inglés; qué boceto visual; licencia del repo.
