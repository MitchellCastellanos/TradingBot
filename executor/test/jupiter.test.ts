import { describe, expect, it, vi } from "vitest";
import { JupiterClient, ONLY_METIS } from "../src/execution/jupiter.ts";
import { SOL_MINT, USDC_MINT } from "../src/config/index.ts";
import { makeOrder } from "./helpers.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const client = (fetchFn: typeof fetch) => new JupiterClient({ baseUrl: "https://api.jup.ag/swap/v2", apiKey: "k", fetchFn, sleep: async () => {} });
const P = { inputMint: USDC_MINT, outputMint: SOL_MINT, amount: 10_000_000n, taker: "T", excludeRouters: ONLY_METIS };

describe("jupiter v2", () => {
  it("GET /order con los parámetros documentados y x-api-key", async () => {
    const f = vi.fn(async () => json(makeOrder()));
    await client(f as never).order(P);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    const u = new URL(url);
    expect(u.pathname).toBe("/swap/v2/order");
    expect(Object.fromEntries(u.searchParams)).toEqual({ inputMint: USDC_MINT, outputMint: SOL_MINT, amount: "10000000", taker: "T", excludeRouters: "jupiterz,dflow,okx" });
    expect((init.headers as Record<string, string>)["x-api-key"]).toBe("k");
  });
  it("sin taker no envía el parámetro (solo cotización)", async () => {
    const f = vi.fn(async () => json({ ...makeOrder(), transaction: null }));
    await client(f as never).order({ ...P, taker: undefined });
    expect(new URL((f.mock.calls[0] as unknown as [string])[0]).searchParams.has("taker")).toBe(false);
  });
  it("reintenta 429/5xx y red, y termina", async () => {
    const f = vi.fn().mockResolvedValueOnce(json({}, 429)).mockRejectedValueOnce(new Error("red")).mockResolvedValueOnce(json(makeOrder()));
    const o = await client(f as never).order(P);
    expect(o.requestId).toBe("req-1");
    expect(f).toHaveBeenCalledTimes(3);
  });
  it("no reintenta 4xx ni respuestas con formato inesperado", async () => {
    const f4 = vi.fn(async () => json({}, 400));
    await expect(client(f4 as never).order(P)).rejects.toThrow(/400/);
    expect(f4).toHaveBeenCalledTimes(1);
    const fx = vi.fn(async () => json({ nada: 1 }));
    await expect(client(fx as never).order(P)).rejects.toThrow(/formato/);
    expect(fx).toHaveBeenCalledTimes(1);
  });
  it("POST /execute envía signedTransaction + requestId y NO reintenta", async () => {
    const f = vi.fn(async () => json({ status: "Success", signature: "S", code: 0, totalInputAmount: "1", totalOutputAmount: "2" }));
    const r = await client(f as never).execute({ signedTransaction: "AAA", requestId: "req-1" });
    expect(r.status).toBe("Success");
    const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(JSON.parse(init.body as string)).toEqual({ signedTransaction: "AAA", requestId: "req-1" });
    const bad = vi.fn().mockRejectedValue(new Error("corte de red"));
    await expect(client(bad as never).execute({ signedTransaction: "AAA", requestId: "r" })).rejects.toThrow(/corte/);
    expect(bad).toHaveBeenCalledTimes(1);
  });
  it("normaliza errores 4xx/5xx de /execute a Failed con código", async () => {
    const f = vi.fn(async () => json({ error: "Missing cached order", code: -1 }, 400));
    expect(await client(f as never).execute({ signedTransaction: "A", requestId: "r" })).toMatchObject({ status: "Failed", code: -1 });
  });
});
