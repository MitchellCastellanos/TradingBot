import { describe, expect, it } from "vitest";
import { Journal } from "../src/journal/index.ts";

const t = (id: string, side = "buy", amount = 10_000_000n) => ({ signalId: id, side, source: "t", reason: "r", inputMint: "USDC", outputMint: "SOL", inAmount: amount });

describe("journal", () => {
  it("es idempotente por señal", () => {
    const j = new Journal(":memory:");
    const a = j.createTrade(t("s1"));
    const b = j.createTrade(t("s1"));
    expect(a.created).toBe(true);
    expect(b).toEqual({ id: a.id, created: false });
  });
  it("el gasto diario cuenta solo compras que comprometieron fondos, y solo de hoy (UTC)", () => {
    let now = new Date("2026-12-18T10:00:00Z");
    const j = new Journal(":memory:", () => now);
    const a = j.createTrade(t("a")).id; j.updateTrade(a, { state: "EXECUTED" });
    const b = j.createTrade(t("b")).id; j.updateTrade(b, { state: "DRY_RUN_OK" });
    const c = j.createTrade(t("c")).id; j.updateTrade(c, { state: "REJECTED_RISK" });
    const d = j.createTrade(t("d")).id; j.updateTrade(d, { state: "UNKNOWN" });
    expect(j.spentToday()).toBe(20_000_000n);
    now = new Date("2026-12-19T00:00:01Z");
    expect(j.spentToday()).toBe(0n);
  });
  it("posiciones: sumar, pico, venta parcial y cierre; una abierta por mint", () => {
    const j = new Journal(":memory:");
    j.addToPosition("SOL", 100n, 1000n);
    const p = j.addToPosition("SOL", 100n, 1200n);
    expect(p.amount).toBe("200");
    expect(p.cost_usdc).toBe("2200");
    expect(j.updatePeak(p.id, 5000n)).toBe(5000n);
    expect(j.updatePeak(p.id, 4000n)).toBe(5000n);
    j.reducePosition(p.id, 50n);
    expect(j.openPosition("SOL")).toMatchObject({ amount: "150", cost_usdc: "1650" });
    j.closePosition(p.id);
    expect(j.openPositions()).toHaveLength(0);
  });
  it("kill switch persiste y se audita", () => {
    const j = new Journal(":memory:");
    expect(j.isKilled()).toBe(false);
    j.setKilled(true, "prueba");
    expect(j.isKilled()).toBe(true);
    expect(j.events(5).map((e) => e.kind)).toContain("kill_on");
  });
  it("lastBuyTs ignora compras que no se ejecutaron", () => {
    const j = new Journal(":memory:");
    const a = j.createTrade(t("a")).id; j.updateTrade(a, { state: "DRY_RUN_OK" });
    expect(j.lastBuyTs("SOL")).toBeNull();
    j.updateTrade(a, { state: "EXECUTED" });
    expect(j.lastBuyTs("SOL")).toBeInstanceOf(Date);
  });
});
