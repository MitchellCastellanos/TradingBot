import { describe, expect, it } from "vitest";
import { evaluateExit } from "../src/strategy/exits.ts";

const cfg = { takeProfitPct: 20, stopLossPct: 10, trailActivatePct: 10, trailPct: 5, pollS: 15 };
const base = { cost: 100_000_000n };

describe("salidas", () => {
  it("no dispara dentro del rango", () => { expect(evaluateExit(cfg, { ...base, peak: 100_000_000n, value: 105_000_000n })).toBeNull(); });
  it("stop loss exactamente en -10 %", () => { expect(evaluateExit(cfg, { ...base, peak: 100_000_000n, value: 90_000_000n })).toBe("stop_loss"); });
  it("take profit en +20 %", () => { expect(evaluateExit(cfg, { ...base, peak: 120_000_000n, value: 120_000_000n })).toBe("take_profit"); });
  it("trailing: se arma tras +10 % y dispara con -5 % desde el pico", () => {
    expect(evaluateExit(cfg, { ...base, peak: 115_000_000n, value: 109_000_000n })).toBe("trailing_stop");
    expect(evaluateExit(cfg, { ...base, peak: 115_000_000n, value: 110_000_000n })).toBeNull();
  });
  it("trailing NO se arma si el pico nunca superó el umbral", () => {
    expect(evaluateExit(cfg, { ...base, peak: 108_000_000n, value: 100_000_000n })).toBeNull();
  });
  it("costo cero no dispara nada", () => { expect(evaluateExit(cfg, { cost: 0n, peak: 0n, value: 0n })).toBeNull(); });
});
