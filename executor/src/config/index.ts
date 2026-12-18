/** Configuración validada con zod. Seguro por defecto: DRY_RUN=true, MODE=APPROVAL, límites bajos. */
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const LIVE_ACK = "yes-i-accept-the-risk";
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

export function usdcToBase(s: string): bigint {
  const m = /^(\d+)(?:\.(\d{1,6}))?$/.exec(s.trim());
  if (!m) throw new Error(`monto USDC inválido: ${s}`);
  return BigInt(m[1]!) * 1_000_000n + BigInt((m[2] ?? "").padEnd(6, "0"));
}
export function baseToUsdc(v: bigint): string {
  const neg = v < 0n;
  const a = neg ? -v : v;
  return `${neg ? "-" : ""}${a / 1_000_000n}.${(a % 1_000_000n).toString().padStart(6, "0")}`;
}

const opt = z.string().trim().min(1).optional();
const num = (def: string) => z.string().default(def).transform(Number).pipe(z.number().finite().positive());
const int = (def: string) => z.string().default(def).transform(Number).pipe(z.number().int().positive());
const usdc = (def: string) => z.string().default(def).pipe(z.string().regex(/^\d+(\.\d{1,6})?$/, "USDC con hasta 6 decimales"));

const Env = z.object({
  MODE: z.enum(["APPROVAL", "AUTO"]).default("APPROVAL"),
  EXIT_MODE: z.enum(["AUTO", "APPROVAL"]).default("AUTO"),
  DRY_RUN: z.enum(["true", "false"]).default("true"),
  ENABLE_LIVE: opt,
  TRADINGBOT_DATA_DIR: opt,
  JUPITER_BASE_URL: z.string().url().default("https://api.jup.ag/swap/v2"),
  JUPITER_API_KEY: opt,
  HELIUS_API_KEY: opt,
  PRIVY_APP_ID: opt,
  PRIVY_APP_SECRET: opt,
  PRIVY_WALLET_ID: opt,
  PRIVY_POLICY_ID: opt,
  PRIVY_AUTHORIZATION_KEY: opt,
  PRIVY_AUTHORIZATION_KEY_ID: opt,
  TELEGRAM_BOT_TOKEN: opt,
  TELEGRAM_CHAT_ID: opt,
  DRY_RUN_TAKER: opt,
  MAX_TRADE_USDC: usdc("25"),
  MAX_DAILY_USDC: usdc("50"),
  MAX_OPEN_POSITIONS: int("3"),
  MAX_PRICE_IMPACT_PCT: num("1"),
  MAX_SLIPPAGE_BPS: int("100"),
  MAX_APPROVAL_DRIFT_BPS: int("50"),
  APPROVAL_TIMEOUT_S: int("30"),
  ENTRY_COOLDOWN_MIN: int("60"),
  TAKE_PROFIT_PCT: num("20"),
  STOP_LOSS_PCT: num("10"),
  TRAIL_ACTIVATE_PCT: num("10"),
  TRAIL_PCT: num("5"),
  EXIT_POLL_S: int("15"),
  ALLOWED_MINTS: z.string().default(SOL_MINT),
  STRATEGY_ENABLED: z.enum(["true", "false"]).default("false"),
  STRATEGY_POLL_S: int("60"),
  STRATEGY_LOOKBACK_H: num("24"),
  STRATEGY_DIP_PCT: num("5"),
  STRATEGY_MAX_DROP_PCT: num("25"),
  STRATEGY_MIN_SAMPLES: int("20"),
  STRATEGY_BOUNCE_BPS: int("20"),
  STRATEGY_AMOUNT_USDC: z.string().regex(/^\d+(\.\d{1,6})?$/).optional(),
  TOKEN_DECIMALS: opt,
});

export type Config = {
  mode: "APPROVAL" | "AUTO";
  exitMode: "AUTO" | "APPROVAL";
  dryRun: boolean;
  jupiterBaseUrl: string;
  jupiterApiKey?: string | undefined;
  heliusApiKey?: string | undefined;
  privy: { appId?: string | undefined; appSecret?: string | undefined; walletId?: string | undefined; policyId?: string | undefined; authorizationKey?: string | undefined; authorizationKeyId?: string | undefined };
  telegram: { botToken?: string | undefined; chatId?: string | undefined };
  dryRunTaker?: string | undefined;
  risk: {
    maxTradeUsdc: bigint;
    maxDailyUsdc: bigint;
    maxOpenPositions: number;
    maxPriceImpactPct: number;
    maxSlippageBps: number;
    maxApprovalDriftBps: number;
    entryCooldownMin: number;
    allowedMints: string[];
  };
  exits: { takeProfitPct: number; stopLossPct: number; trailActivatePct: number; trailPct: number; pollS: number };
  strategy: { enabled: boolean; pollS: number; lookbackH: number; dipPct: number; maxDropPct: number; minSamples: number; bounceBps: number; amountUsdc: bigint; decimals: Record<string, number> };
  approvalTimeoutS: number;
  dataDir: string;
  secrets: string[];
};

export class ConfigError extends Error {}

/** Decimales por mint (SOL por defecto). Formato opcional: "mint:decimales,mint:decimales". */
function parseDecimals(raw?: string): Record<string, number> {
  const out: Record<string, number> = { [SOL_MINT]: 9 };
  for (const part of (raw ?? "").split(",").map((x) => x.trim()).filter(Boolean)) {
    const [m, d] = part.split(":");
    const n = Number(d);
    if (!m || !Number.isInteger(n) || n < 0 || n > 18) throw new ConfigError("TOKEN_DECIMALS inválido (usa mint:decimales).");
    out[m] = n;
  }
  return out;
}

function resolveDataDir(explicit?: string): string {
  const base = explicit ? path.resolve(explicit) : path.join(os.homedir(), ".tradingbot");
  const dir = path.join(base, "executor");
  if (dir === REPO_ROOT || dir.startsWith(REPO_ROOT + path.sep)) {
    throw new ConfigError("El directorio de datos del ejecutor no puede estar dentro del repositorio Git.");
  }
  return dir;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // Una variable vacía (p. ej. `KEY=` en .env) equivale a no definida.
  const clean = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v !== ""));
  const parsed = Env.safeParse(clean);
  if (!parsed.success) {
    throw new ConfigError("Configuración inválida: " + parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  }
  const e = parsed.data;
  const dryRun = e.DRY_RUN === "true";
  if (!dryRun) {
    if (e.ENABLE_LIVE !== LIVE_ACK) {
      throw new ConfigError(`DRY_RUN=false exige además ENABLE_LIVE=${LIVE_ACK} (confirmación explícita de operar con fondos reales).`);
    }
    const required: [string, string | undefined][] = [
      ["JUPITER_API_KEY", e.JUPITER_API_KEY], ["HELIUS_API_KEY", e.HELIUS_API_KEY], ["PRIVY_APP_ID", e.PRIVY_APP_ID],
      ["PRIVY_APP_SECRET", e.PRIVY_APP_SECRET], ["PRIVY_WALLET_ID", e.PRIVY_WALLET_ID], ["PRIVY_POLICY_ID", e.PRIVY_POLICY_ID],
      ["PRIVY_AUTHORIZATION_KEY", e.PRIVY_AUTHORIZATION_KEY], ["TELEGRAM_BOT_TOKEN", e.TELEGRAM_BOT_TOKEN], ["TELEGRAM_CHAT_ID", e.TELEGRAM_CHAT_ID],
    ];
    const missing = required.filter(([, v]) => !v).map(([k]) => k);
    if (missing.length) throw new ConfigError(`Modo real: faltan variables obligatorias: ${missing.join(", ")}`);
  }
  const risk = {
    maxTradeUsdc: usdcToBase(e.MAX_TRADE_USDC),
    maxDailyUsdc: usdcToBase(e.MAX_DAILY_USDC),
    maxOpenPositions: e.MAX_OPEN_POSITIONS,
    maxPriceImpactPct: e.MAX_PRICE_IMPACT_PCT,
    maxSlippageBps: e.MAX_SLIPPAGE_BPS,
    maxApprovalDriftBps: e.MAX_APPROVAL_DRIFT_BPS,
    entryCooldownMin: e.ENTRY_COOLDOWN_MIN,
    allowedMints: e.ALLOWED_MINTS.split(",").map((s) => s.trim()).filter(Boolean),
  };
  if (risk.maxDailyUsdc < risk.maxTradeUsdc) throw new ConfigError("MAX_DAILY_USDC no puede ser menor que MAX_TRADE_USDC.");
  if (risk.allowedMints.includes(USDC_MINT)) throw new ConfigError("USDC es la moneda base: no va en ALLOWED_MINTS.");
  return {
    mode: e.MODE,
    exitMode: e.EXIT_MODE,
    dryRun,
    jupiterBaseUrl: e.JUPITER_BASE_URL,
    jupiterApiKey: e.JUPITER_API_KEY,
    heliusApiKey: e.HELIUS_API_KEY,
    privy: {
      appId: e.PRIVY_APP_ID, appSecret: e.PRIVY_APP_SECRET, walletId: e.PRIVY_WALLET_ID, policyId: e.PRIVY_POLICY_ID,
      authorizationKey: e.PRIVY_AUTHORIZATION_KEY, authorizationKeyId: e.PRIVY_AUTHORIZATION_KEY_ID,
    },
    telegram: { botToken: e.TELEGRAM_BOT_TOKEN, chatId: e.TELEGRAM_CHAT_ID },
    dryRunTaker: e.DRY_RUN_TAKER,
    risk,
    exits: { takeProfitPct: e.TAKE_PROFIT_PCT, stopLossPct: e.STOP_LOSS_PCT, trailActivatePct: e.TRAIL_ACTIVATE_PCT, trailPct: e.TRAIL_PCT, pollS: e.EXIT_POLL_S },
    strategy: {
      enabled: e.STRATEGY_ENABLED === "true", pollS: e.STRATEGY_POLL_S, lookbackH: e.STRATEGY_LOOKBACK_H, dipPct: e.STRATEGY_DIP_PCT,
      maxDropPct: e.STRATEGY_MAX_DROP_PCT, minSamples: e.STRATEGY_MIN_SAMPLES, bounceBps: e.STRATEGY_BOUNCE_BPS,
      amountUsdc: e.STRATEGY_AMOUNT_USDC ? usdcToBase(e.STRATEGY_AMOUNT_USDC) : risk.maxTradeUsdc,
      decimals: parseDecimals(e.TOKEN_DECIMALS),
    },
    approvalTimeoutS: e.APPROVAL_TIMEOUT_S,
    dataDir: resolveDataDir(e.TRADINGBOT_DATA_DIR),
    secrets: [e.JUPITER_API_KEY, e.HELIUS_API_KEY, e.PRIVY_APP_SECRET, e.PRIVY_AUTHORIZATION_KEY, e.TELEGRAM_BOT_TOKEN].filter((s): s is string => !!s),
  };
}
