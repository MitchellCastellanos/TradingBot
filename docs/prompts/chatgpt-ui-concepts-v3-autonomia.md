# Prompt v3 para ChatGPT: conceptos visuales con copiloto que EJECUTA (cripto) y guía manual (acciones/ETF)

Pegar completo; pedir una imagen por concepto.

```
Actúa como director de arte y diseñador de producto senior. Diseña 4 conceptos visuales MUY DIFERENTES para una app web responsive (escritorio 1440 px y móvil 390 px) llamada "TradingBot · copiloto de inversión". Es para una pareja de Québec (CAD, español). Nivel fintech premium, no plantilla.

PRODUCTO (dos mundos, una sola app)
1) ACCIONES y ETF (broker tradicional): la IA recomienda y EDUCA ("te recomiendo esto porque…", supuestos, alternativas, "qué cambiaría mi recomendación"). La pareja ejecuta a mano en su broker siguiendo una "tarjeta de pasos" y luego registra el resultado.
2) CRIPTO (Solana): el copiloto SÍ ejecuta solo, dentro de límites que la pareja define. Dos modos visibles en todo momento:
   - APROBACIÓN: llega una solicitud ("Comprar CAD/USDC 25 de X") con 30 segundos para APROBAR o RECHAZAR.
   - AUTOMÁTICO: opera solo si pasa las reglas locales y la política de la billetera.
   Las salidas (tomar ganancia, stop loss, trailing) pueden ser automáticas aunque las entradas pidan aprobación.
   Estados visibles: SIMULACIÓN (DRY_RUN, por defecto, no mueve dinero) vs EN VIVO (con doble confirmación explícita), y un botón de EMERGENCIA "Detener todo" (kill switch) siempre accesible.
   Seguridad que se debe ver y entender: "Lo máximo que puede perder = saldo que depositaste en la billetera operativa", límites por operación y por día, máximo de posiciones, impacto de precio y deslizamiento permitidos, política de la billetera (DENY por defecto), y un diario de cada operación (entrada, salida, comisión, deslizamiento real, resultado, errores).
Además: carril "Dentro de tu política" vs "Ideas fuera de la caja" (exploratorio, punteado, sin ejecución hasta aceptar excepción), estrategias de referencia, simulación con dinero ficticio, bitácora que enseña, rutas de aprendizaje, resumen semanal y modo pareja. Nota fiscal discreta: "Cada intercambio cripto puede ser una venta para el fisco; guarda el valor en CAD."

DATOS FICTICIOS
Patrimonio CAD 4,000 · efectivo 1,350 (900 comprometido, 450 disponible) · acción 600 · ETF A 1,000 · ETF B 700 · cripto 350 · una empresa pesa 21 % (límite 25 %). Billetera cripto operativa: USDC 120 (tope real de pérdida). Límites: 25 USDC por operación, 50 por día, 3 posiciones. Ejemplo de solicitud: "Comprar 25 USDC de SOL — motivo en una frase — impacto de precio 0.1 % — vence en 30 s". Ejemplo de salida automática: "Stop loss ejecutado: −10 %, pérdida 2.40 USDC". Semana 2: disponible CAD 50 → "Esperar por liquidez". Sin marcas ni logos reales.

PANTALLAS (por concepto: escritorio y móvil lado a lado)
A) Inicio: resumen de ambos mundos, recomendación de la semana, estado del ejecutor (SIMULACIÓN/EN VIVO, modo, kill switch) y la solicitud pendiente con cuenta regresiva.
B) Aprobar una operación: qué, cuánto, por qué, riesgos, qué pasa si apruebo / si rechazo / si no respondo, cifras de la orden, botones grandes APROBAR/RECHAZAR.
C) Panel de control y límites: modo, topes, política de la billetera explicada en palabras, "lo máximo que puedes perder", botón Detener todo, interruptor SIMULACIÓN → EN VIVO con doble confirmación.
D) Diario y aprendizaje: operaciones automáticas y manuales, resultado, lección, errores explicados sin jerga, exportación para impuestos.

LOS 4 CONCEPTOS (difieren en estructura, no solo en color)
1. "Copiloto conversacional": tutor lateral que razona en voz alta; solicitudes como tarjetas con cuenta regresiva.
2. "Informe del analista": editorial elegante; la operación automática se narra como una bitácora de a bordo.
3. "Centro de mando": modo oscuro denso, estilo cabina; indicadores de estado del ejecutor, semáforo de riesgo, kill switch prominente.
4. "Mentor y misiones": móvil primero; antes de aprobar, el mentor pregunta "¿qué harías tú?"; misiones semanales; el modo SIMULACIÓN como "campo de práctica" antes de EN VIVO.

REGLAS
- Honesto: incertidumbre, supuestos y alternativas visibles; nada de promesas de ganancia, urgencia, cohetes, confeti ni gamificación que empuje a operar más.
- Lo AUTOMÁTICO y EN VIVO debe distinguirse sin lugar a dudas (color + ícono + texto) de SIMULACIÓN; el botón "Detener todo" nunca se oculta.
- Diferenciar "dentro de tu política" (sólido) de "exploratorio" (borde punteado).
- Accesibilidad: contraste AA, texto mínimo 16 px, objetivos táctiles 44 px, no depender solo del color; la cuenta regresiva debe tener alternativa de texto.
- Aviso discreto: "Herramienta educativa; tú decides. No es asesoría financiera."
- Español natural de Québec/Canadá, montos "CAD 1,350.00" y "USDC 25.00".
- Cada concepto con paleta HEX propia, tipografías sugeridas y 3 adjetivos.

ENTREGA
Genera primero el concepto 1, espera mi "siguiente", luego 2, 3 y 4. Debajo de cada imagen, 5 líneas: idea central, paleta HEX, tipografías, cómo hace seguro y entendible lo automático, y riesgo del concepto.
```
