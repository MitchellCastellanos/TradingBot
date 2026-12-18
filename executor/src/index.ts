#!/usr/bin/env node
/** CLI del ejecutor. Seguro por defecto: DRY_RUN=true. Ver README para el proceso completo. */
import path from "node:path";
import { loadConfig, ConfigError, type Config } from "./config/index.ts";
import { Engine } from "./engine.ts";
import { Journal } from "./journal/index.ts";
import { JupiterClient } from "./execution/jupiter.ts";
import { PrivyClient } from "./execution/privy.ts";
import { buildPolicy } from "./execution/policy.ts";
import { DryRunSigner, PrivySigner, type Signer } from "./execution/signer.ts";
import { createLogger, type Logger } from "./log.ts";
import { HeliusClient } from "./market/helius.ts";
import { DryRunAutoApprover } from "./approval/approver.ts";
import { TelegramBot } from "./approval/telegram.ts";
import { drainInbox } from "./strategy/inbox.ts";
import { runStrategyCycle } from "./strategy/runner.ts";
import { applyControl, buildStatus, writeStatus, type Pending } from "./status.ts";
import { SignalSchema, type Approver } from "./strategy/types.ts";
import { baseToUsdc, USDC_MINT } from "./config/index.ts";

function privyClient(cfg: Config, log: Logger): PrivyClient {
  const p = cfg.privy;
  if (!p.appId || !p.appSecret) throw new ConfigError("Faltan PRIVY_APP_ID / PRIVY_APP_SECRET");
  return new PrivyClient({ appId: p.appId, appSecret: p.appSecret, authorizationKey: p.authorizationKey, log });
}

/** En modo real, exige que la wallet tenga dueño (clave de autorización) y la política configurada: sin veto duro no se opera. */
export async function assertWalletHardened(cfg: Config, privy: PrivyClient): Promise<string> {
  const w = await privy.getWallet(cfg.privy.walletId!);
  if (w.chain_type && w.chain_type !== "solana") throw new ConfigError("La wallet de Privy no es de Solana");
  if (!w.owner_id) throw new ConfigError("La wallet no tiene owner (clave de autorización): no se opera sin ella");
  if (!w.policy_ids?.includes(cfg.privy.policyId!)) throw new ConfigError("La wallet no tiene asociada PRIVY_POLICY_ID: no se opera sin política (DENY por defecto)");
  return w.address;
}

async function runtime(cfg: Config) {
  const log = createLogger(cfg.secrets);
  const journal = new Journal(path.join(cfg.dataDir, "journal.db"));
  const jupiter = new JupiterClient({ baseUrl: cfg.jupiterBaseUrl, apiKey: cfg.jupiterApiKey, log });
  const helius = cfg.heliusApiKey ? new HeliusClient({ apiKey: cfg.heliusApiKey, log }) : undefined;
  let signer: Signer = new DryRunSigner(cfg.dryRunTaker);
  if (!cfg.dryRun) {
    const privy = privyClient(cfg, log);
    const address = await assertWalletHardened(cfg, privy);
    signer = new PrivySigner(privy, cfg.privy.walletId!, address, log);
  }
  let telegram: TelegramBot | undefined;
  let approver: Approver = new DryRunAutoApprover();
  const engineRef: { e?: Engine } = {};
  if (cfg.telegram.botToken && cfg.telegram.chatId) {
    telegram = new TelegramBot({
      token: cfg.telegram.botToken, chatId: cfg.telegram.chatId, log,
      onCommand: async (cmd) => {
        if (cmd === "/kill" || cmd === "/stop") { engineRef.e!.setKill(true, "comando de Telegram"); return "🛑 Compras pausadas. Las salidas (TP/SL) siguen activas. /resume para reanudar."; }
        if (cmd === "/resume") { engineRef.e!.setKill(false, "comando de Telegram"); return "▶️ Compras reanudadas."; }
        if (cmd === "/status") return statusText(journal, cfg);
        return "Comandos: /kill (o /stop), /resume, /status";
      },
    });
    approver = telegram;
  }
  const pending: { cur: Pending } = { cur: null };
  const inner = approver;
  approver = {
    async ask(summary: string, timeoutS: number) {
      pending.cur = { id: String(Date.now()), summary, since: new Date().toISOString(), timeoutS };
      try { return await inner.ask(summary, timeoutS); } finally { pending.cur = null; }
    },
  };
  const engine = new Engine({ cfg, journal, jupiter, signer, approver, helius, log });
  engineRef.e = engine;
  return { log, journal, engine, telegram, helius, signer, jupiter, pending };
}

function statusText(journal: Journal, cfg: Config): string {
  const pos = journal.openPositions();
  return [
    `Modo: ${cfg.dryRun ? "DRY_RUN (simulado)" : "REAL"} · entradas ${cfg.mode} · salidas ${cfg.exitMode}`,
    `Kill switch: ${journal.isKilled() ? "ACTIVO (compras pausadas)" : "apagado"}`,
    `Gastado hoy: ${baseToUsdc(journal.spentToday())} / ${baseToUsdc(cfg.risk.maxDailyUsdc)} USDC`,
    `Posiciones abiertas: ${pos.length}`,
    ...journal.trades(5).map((t) => `#${t.id} ${t.side} ${t.state}`),
  ].join("\n");
}

async function main(): Promise<void> {
  const [cmd = "help", ...rest] = process.argv.slice(2);
  const cfg = loadConfig();
  if (cmd === "policy") { console.log(JSON.stringify(buildPolicy(), null, 2)); return; }
  if (cmd === "policy:create") {
    if (!rest.includes("--yes")) { console.log("Esto crea la política en tu app de Privy. Añade --yes para confirmar. Política:\n" + JSON.stringify(buildPolicy(), null, 2)); return; }
    const created = await privyClient(cfg, createLogger(cfg.secrets)).createPolicy({ ...buildPolicy(), ...(cfg.privy.authorizationKeyId ? { owner_id: cfg.privy.authorizationKeyId } : {}) });
    console.log(`Política creada. PRIVY_POLICY_ID=${created.id}`);
    return;
  }
  if (cmd === "wallet:create") {
    if (!rest.includes("--yes")) { console.log("Esto crea la wallet operativa en Privy con owner=PRIVY_AUTHORIZATION_KEY_ID y policy=PRIVY_POLICY_ID. Añade --yes."); return; }
    if (!cfg.privy.authorizationKeyId || !cfg.privy.policyId) throw new ConfigError("Faltan PRIVY_AUTHORIZATION_KEY_ID y PRIVY_POLICY_ID");
    const w = await privyClient(cfg, createLogger(cfg.secrets)).createWallet({ ownerId: cfg.privy.authorizationKeyId, policyIds: [cfg.privy.policyId] });
    console.log(`Wallet creada. PRIVY_WALLET_ID=${w.id}  dirección=${w.address}\nFondéala SOLO con lo que aceptes arriesgar: ese saldo es el tope duro real.`);
    return;
  }
  const rt = await runtime(cfg);
  if (cmd === "status") { console.log(statusText(rt.journal, cfg)); return; }
  if (cmd === "kill" || cmd === "resume") { rt.engine.setKill(cmd === "kill", "CLI"); console.log(cmd === "kill" ? "Compras pausadas." : "Compras reanudadas."); return; }
  if (cmd === "signal") {
    const sig = SignalSchema.parse(JSON.parse(rest[0] ?? "{}"));
    const ac = new AbortController();
    if (rt.telegram) void rt.telegram.poll(ac.signal); // para poder recibir el botón APROBAR/RECHAZAR
    console.log(JSON.stringify(await rt.engine.handleSignal(sig)));
    ac.abort();
    rt.journal.close();
    process.exit(0);
  }
  if (cmd === "strategy:check") {
    // Evalúa UNA vez con precios reales de Jupiter (cotización, sin firmar ni operar) y muestra el razonamiento.
    const hist = rt.journal.prices(cfg.risk.allowedMints[0]!, 0).length;
    const res = await runStrategyCycle({ cfg: { ...cfg, dryRun: true }, journal: rt.journal, jupiter: rt.jupiter, engine: { handleSignal: async (s) => ({ tradeId: 0, state: "DRY_RUN_OK" as const, detail: `señal ${s.id} (no enviada)` }) }, log: rt.log });
    console.log(JSON.stringify({ muestras_previas: hist, resultado: res }, null, 2));
    return;
  }
  if (cmd !== "start") { console.log("Uso: start | strategy:check | signal '<json>' | status | kill | resume | policy | policy:create --yes | wallet:create --yes"); return; }

  rt.log.info("ejecutor iniciado", { dryRun: cfg.dryRun, mode: cfg.mode, exitMode: cfg.exitMode });
  const ac = new AbortController();
  let busy = false;
  const guard = (fn: () => Promise<void>) => async () => { if (busy) return; busy = true; try { await fn(); } catch (e) { rt.log.error("tarea falló", { err: (e as Error).message }); } finally { busy = false; } };
  let walletUsdc: string | null = null;
  let lastBal = 0;
  const timers: ReturnType<typeof setInterval>[] = [
    setInterval(guard(async () => {
      for (const item of drainInbox(cfg.dataDir)) {
        if (item.signal) await rt.engine.handleSignal(item.signal);
        else rt.log.warn("señal rechazada en la bandeja", { file: item.file, error: item.error });
      }
    }), 2000),
    setInterval(guard(async () => { await rt.engine.runExitCycle(); }), cfg.exits.pollS * 1000),
    // Puente con la app: publica el estado y aplica la petición de pausa/reanudación (archivos locales).
    setInterval(() => {
      if (!cfg.dryRun && rt.helius && rt.signer.address && Date.now() - lastBal > 30_000) {
        lastBal = Date.now();
        void rt.helius.usdcBalance(rt.signer.address, USDC_MINT).then((b) => { walletUsdc = b; });
      }
      try {
        applyControl(cfg.dataDir, rt.journal, (on, why) => rt.engine.setKill(on, why));
        writeStatus(cfg, buildStatus(cfg, rt.journal, rt.pending.cur, new Date(), walletUsdc));
      } catch (e) { rt.log.error("estado no publicado", { err: (e as Error).message }); }
    }, 3000),
  ];
  if (cfg.strategy.enabled) {
    rt.log.info("estrategia activada (retroceso con rebote)", { pollS: cfg.strategy.pollS });
    timers.push(setInterval(guard(async () => { await runStrategyCycle({ cfg, journal: rt.journal, jupiter: rt.jupiter, engine: rt.engine, log: rt.log }); }), cfg.strategy.pollS * 1000));
  }
  const stopWatch = rt.helius && rt.signer.address ? rt.helius.watchAccount(rt.signer.address, (lamports, slot) => rt.journal.event("wallet_balance", { lamports, slot })) : undefined;
  if (rt.telegram) void rt.telegram.poll(ac.signal);
  const shutdown = () => { ac.abort(); timers.forEach(clearInterval); stopWatch?.(); rt.journal.close(); rt.log.info("ejecutor detenido"); process.exit(0); };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((e) => {
  console.error(e instanceof ConfigError ? `Configuración: ${e.message}` : `Error: ${(e as Error).message}`);
  process.exit(1);
});
