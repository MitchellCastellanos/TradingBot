import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadConfig, USDC_MINT, SOL_MINT, type Config } from "../src/config/index.ts";
import type { Order, ExecuteResult } from "../src/execution/jupiter.ts";
import { createLogger } from "../src/log.ts";

export const TAKER = "TakerWa11et1111111111111111111111111111111111";
export function tmpDir(): string { return fs.mkdtempSync(path.join(os.tmpdir(), "tb-exec-")); }
export function makeCfg(env: Record<string, string> = {}): Config {
  return loadConfig({ TRADINGBOT_DATA_DIR: tmpDir(), ...env } as NodeJS.ProcessEnv);
}
export const LIVE_ENV = {
  DRY_RUN: "false", ENABLE_LIVE: "yes-i-accept-the-risk", JUPITER_API_KEY: "jup-key-123456", HELIUS_API_KEY: "helius-key-123456", PRIVY_APP_ID: "app-id-1",
  PRIVY_APP_SECRET: "privy-secret-123456", PRIVY_WALLET_ID: "wallet1", PRIVY_POLICY_ID: "policy1", PRIVY_AUTHORIZATION_KEY: "wallet-auth:AAAA",
  TELEGRAM_BOT_TOKEN: "123456:TOKEN-ABCDEF", TELEGRAM_CHAT_ID: "42",
};
export function makeOrder(over: Partial<Order> & { amount?: bigint; side?: "buy" | "sell"; mint?: string } = {}): Order {
  const side = over.side ?? "buy";
  const mint = over.mint ?? SOL_MINT;
  return {
    inputMint: side === "buy" ? USDC_MINT : mint, outputMint: side === "buy" ? mint : USDC_MINT,
    inAmount: (over.amount ?? 10_000_000n).toString(), outAmount: "50000000", requestId: "req-1", router: "metis", transaction: "dHg=",
    priceImpact: -0.1, slippageBps: 50, outUsdValue: 9.9, taker: TAKER, ...over,
  } as Order;
}
export function execOk(over: Partial<ExecuteResult> = {}): ExecuteResult {
  return { status: "Success", signature: "SIG123", code: 0, totalInputAmount: "10000000", totalOutputAmount: "49900000", ...over };
}
export const nolog = createLogger([], () => {});
