# Ejecutor Solana (cripto) — Jupiter + Privy + Helius + Telegram

Ejecuta **solo cripto en Solana** (USDC ⇄ tokens permitidos). Acciones/ETF en brokers canadienses siguen siendo manuales: no hay API permitida para minoristas (ver `docs/product-plan-v2.md`).
**Estado: probado únicamente con dobles de prueba (89 pruebas). Nunca se ha ejecutado contra Jupiter/Privy/Helius/Telegram reales.** Empieza SIEMPRE en `DRY_RUN=true`.

## Cómo funciona
`señal → reglas locales → GET /order (Jupiter, solo ruta Metis) → [Telegram: APROBAR/RECHAZAR en 30 s | AUTO] → orden fresca + revalidación → Privy firma (política) → POST /execute → diario SQLite`.
Las salidas (take profit, stop loss, trailing) corren en un ciclo independiente y pueden ser `AUTO` aunque las entradas pidan aprobación; siguen funcionando con el kill switch activo (el kill solo pausa compras).

## Estrategia de señales (retroceso con rebote) — `STRATEGY_ENABLED=true`
Reglas fijas, sin IA y sin red en el cálculo (`src/strategy/signals.ts`). Cada `STRATEGY_POLL_S` s se toma el precio de una cotización de Jupiter (USDC→token, sin firmar), se guarda en el diario y se evalúa:
1. hay historial suficiente (`STRATEGY_MIN_SAMPLES`), si no, **no opera a ciegas**;
2. el precio bajó entre `STRATEGY_DIP_PCT` y `STRATEGY_MAX_DROP_PCT` % desde su máximo de `STRATEGY_LOOKBACK_H` h (descuento, pero no desplome);
3. ya rebota ≥ `STRATEGY_BOUNCE_BPS` sobre su mínimo reciente (no es un "cuchillo cayendo").
Si se cumple, entrega **una** señal por token y hora con la explicación en español; esa señal pasa por las mismas reglas de riesgo, la aprobación (Telegram) y la política de Privy que cualquier otra. Con posición abierta en ese token no vuelve a comprar. `npm run cli -- strategy:check` evalúa una vez con precios reales y muestra el razonamiento sin enviar nada. **No hay evidencia de que esta regla gane dinero**; es una regla simple y explicable para aprender y probar en simulación.

## Conexión con la app (archivos locales, sin puertos)
- El ejecutor publica `<datos>/executor/status.json` cada 3 s (modo, límites, gasto de hoy, solicitud pendiente, últimas operaciones, saldo USDC en modo real). Sin claves ni identificadores de billetera.
- La app (Datos propios) lo lee y muestra Inicio/Cripto; si pasan >30 s sin actualizarse, avisa "sin señal de vida".
- "Detener todo" en la app escribe `control.json`; el ejecutor lo aplica en ≤3 s (pausa **compras**; las salidas siguen). Quitar el freno también se pide desde la app. Las solicitudes se **aprueban en Telegram**, no en la web.
- Arranque de ambos con la misma carpeta: `TRADINGBOT_DATA_DIR` igual (por defecto `~/.tradingbot`).

## Seguridad (qué te protege de verdad)
1. **Tope real = saldo que depositas en la wallet operativa.** Fondea solo lo que puedas perder. Es el único límite que no depende de este código.
2. **Política de Privy (DENY por defecto)**: solo permite programas de Jupiter v6, System, Token, ATA y ComputeBudget. No limita montos por sí sola (límite por instrucción vía IDL de Jupiter: opcional, no verificado).
3. **Reglas locales**: tope por operación/día, máximo de posiciones, price impact, slippage, expiración, ruta Metis, enfriamiento por token.
4. **Kill switch**: `/kill` o `/stop` en Telegram, o `npm run cli kill`. Resultado desconocido tras `/execute` ⇒ kill automático y **no se reintenta**.
5. Modo real exige `DRY_RUN=false` **y** `ENABLE_LIVE=yes-i-accept-the-risk`, todas las credenciales, Telegram, y que la wallet tenga dueño (clave de autorización) y tu `PRIVY_POLICY_ID`.
6. Solo tu chat privado de Telegram (chat.id y from.id) puede aprobar. Sin puertos abiertos: las señales entran por carpeta (`<datos>/executor/inbox/*.json`); Helius webhooks no se usan a propósito.
7. Datos en `~/.tradingbot/executor` (0700/0600), fuera del repo; los logs no incluyen montos ni secretos.

## Puesta en marcha
```bash
cd executor && npm install && npm test && npm run typecheck
cp env.example .env     # NO se versiona; rellena solo lo que vayas usando
```
**Fase 1 — DRY_RUN sin claves de Privy**: pon `JUPITER_API_KEY`, `HELIUS_API_KEY` (opcional) y, para probar la aprobación, `TELEGRAM_*` (BotFather → `/newbot`; tu chat id con `@userinfobot`; escribe primero al bot). Luego:
```bash
npm run cli -- signal '{"id":"prueba-1","side":"buy","mint":"So11111111111111111111111111111111111111112","amountUsdc":"5","reason":"prueba","source":"manual"}'
npm run cli -- status
```
Verás el flujo completo y el diario, sin firmar ni enviar nada.

**Fase 2 — Privy (solo cuando la Fase 1 funcione):**
1. Crea una app en el dashboard de Privy → `PRIVY_APP_ID`, `PRIVY_APP_SECRET`.
2. Crea una **authorization key** (dashboard → Authorization keys) → `PRIVY_AUTHORIZATION_KEY` (`wallet-auth:...`; la clave privada solo la ves una vez).
3. `npm run cli -- policy` muestra la política que se creará; revísala; luego `npm run cli -- policy:create --yes` → guarda `PRIVY_POLICY_ID`.
4. `npm run cli -- wallet:create --yes` crea la wallet con dueño = tu clave y esa política → `PRIVY_WALLET_ID`. Deposita una cantidad pequeña de USDC + ~0.02 SOL para comisiones.
5. Mantén `DRY_RUN=true` y repite la Fase 1 con la wallet ya configurada (el arranque verifica dueño y política).

**Fase 3 — real (solo con tu decisión explícita):** `DRY_RUN=false` + `ENABLE_LIVE=yes-i-accept-the-risk`, `MODE=APPROVAL`, montos mínimos. Pasa a `AUTO` solo tras semanas de diario limpio.

## Pendiente / no verificado
- Aceptación real de la firma de autorización por la API de Privy y que `signTransaction` firme bien una tx de Jupiter.
- Campo `address` en `GET /v1/wallets/{id}`; WebSocket de Helius; límite por instrucción vía IDL.
- Impuestos (Canadá): cada swap cripto es una disposición (fuentes secundarias: CRA). El diario guarda USDC, no CAD: falta valor en CAD/ACB. Confírmalo con un contador.
- No es asesoría financiera ni garantiza ganancias; una estrategia (señales) aún no existe: el ejecutor solo ejecuta señales que tú o la app le entreguen.
