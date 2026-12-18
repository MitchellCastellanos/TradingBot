import { describe, expect, it } from "vitest";
import { ConfigError, LIVE_ACK, baseToUsdc, loadConfig, usdcToBase } from "../src/config/index.ts";
import { LIVE_ENV, makeCfg, tmpDir } from "./helpers.ts";

describe("config", () => {
  it("es seguro por defecto", () => {
    const c = makeCfg();
    expect(c.dryRun).toBe(true);
    expect(c.mode).toBe("APPROVAL");
    expect(c.exitMode).toBe("AUTO");
    expect(c.risk.maxTradeUsdc).toBe(25_000_000n);
  });
  it("variables vacías (KEY= en .env) cuentan como no definidas y no abren el modo real", () => {
    const c = makeCfg({ HELIUS_API_KEY: "", PRIVY_APP_ID: "", DRY_RUN: "", ENABLE_LIVE: "" });
    expect(c.dryRun).toBe(true);
  });
  it("DRY_RUN solo acepta true/false", () => {
    expect(() => makeCfg({ DRY_RUN: "no" })).toThrow(ConfigError);
  });
  it("modo real exige confirmación explícita", () => {
    const { ENABLE_LIVE: _omit, ...sinAck } = LIVE_ENV;
    expect(() => makeCfg(sinAck)).toThrow(/ENABLE_LIVE/);
    expect(() => makeCfg({ ...LIVE_ENV, ENABLE_LIVE: "true" })).toThrow(/ENABLE_LIVE/);
    expect(makeCfg({ ...LIVE_ENV, ENABLE_LIVE: LIVE_ACK }).dryRun).toBe(false);
  });
  it("modo real exige todas las credenciales y Telegram", () => {
    for (const k of ["PRIVY_POLICY_ID", "PRIVY_AUTHORIZATION_KEY", "TELEGRAM_BOT_TOKEN", "HELIUS_API_KEY"] as const) {
      const env: Record<string, string> = { ...LIVE_ENV };
      delete env[k];
      expect(() => makeCfg(env), k).toThrow(new RegExp(k));
    }
  });
  it("rechaza datos dentro del repositorio", () => {
    expect(() => loadConfig({ TRADINGBOT_DATA_DIR: process.cwd() } as NodeJS.ProcessEnv)).toThrow(/repositorio/);
  });
  it("valida límites coherentes y USDC no permitido como destino", () => {
    expect(() => makeCfg({ MAX_TRADE_USDC: "100", MAX_DAILY_USDC: "50" })).toThrow(/MAX_DAILY/);
    expect(() => makeCfg({ ALLOWED_MINTS: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" })).toThrow(/USDC/);
    expect(() => makeCfg({ MAX_TRADE_USDC: "1.1234567" })).toThrow(ConfigError);
  });
  it("convierte USDC sin errores de coma flotante", () => {
    expect(usdcToBase("0.1")).toBe(100_000n);
    expect(usdcToBase("25")).toBe(25_000_000n);
    expect(baseToUsdc(1_234_567n)).toBe("1.234567");
    expect(baseToUsdc(-500_000n)).toBe("-0.500000");
    expect(() => usdcToBase("1e3")).toThrow();
    void tmpDir;
  });
});
