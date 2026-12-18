import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createLogger } from "../src/log.ts";
import { drainInbox, inboxDirs } from "../src/strategy/inbox.ts";
import { HeliusClient } from "../src/market/helius.ts";
import { tmpDir } from "./helpers.ts";

describe("logger", () => {
  it("redacta secretos y omite montos", () => {
    const lines: string[] = [];
    const log = createLogger(["super-secret-key"], (l) => lines.push(l));
    log.info("clave super-secret-key usada", { amount: "10000000", note: "ok super-secret-key", signature_header: "x" });
    const out = lines.join("");
    expect(out).not.toContain("super-secret-key");
    expect(out).not.toContain("10000000");
    expect(out).toContain("[omitido]");
  });
});

describe("bandeja de señales", () => {
  it("procesa señales válidas y aparta las inválidas sin ejecutarlas", () => {
    const dir = tmpDir();
    const d = inboxDirs(dir);
    fs.mkdirSync(d.inbox, { recursive: true });
    fs.writeFileSync(path.join(d.inbox, "a.json"), JSON.stringify({ id: "s1", side: "buy", mint: "So11111111111111111111111111111111111111112", amountUsdc: "5", reason: "prueba" }));
    fs.writeFileSync(path.join(d.inbox, "b.json"), "{ no es json");
    fs.writeFileSync(path.join(d.inbox, "c.json"), JSON.stringify({ id: "s2", side: "comprar", mint: "x", reason: "r" }));
    fs.writeFileSync(path.join(d.inbox, "ignorado.txt"), "x");
    const res = drainInbox(dir);
    expect(res.filter((r) => r.signal)).toHaveLength(1);
    expect(res.filter((r) => r.error)).toHaveLength(2);
    expect(fs.readdirSync(d.processed)).toEqual(["a.json"]);
    expect(fs.readdirSync(d.rejected).sort()).toEqual(["b.json", "c.json"]);
    expect(fs.existsSync(path.join(d.inbox, "ignorado.txt"))).toBe(true);
  });
});

describe("helius", () => {
  const rpc = (value: unknown) => new Response(JSON.stringify({ result: { value: [value] } }));
  it("confirma cuando el estado llega a confirmed", async () => {
    const f = vi.fn().mockResolvedValueOnce(rpc(null)).mockResolvedValueOnce(rpc({ confirmationStatus: "confirmed", err: null }));
    const h = new HeliusClient({ apiKey: "k", fetchFn: f as never, sleep: async () => {} });
    expect(await h.waitForConfirmation("sig", 5_000, 1)).toBe("confirmed");
  });
  it("detecta fallo on-chain y timeout", async () => {
    const failed = new HeliusClient({ apiKey: "k", fetchFn: vi.fn(async () => rpc({ confirmationStatus: "confirmed", err: { InstructionError: [0, "x"] } })) as never, sleep: async () => {} });
    expect(await failed.waitForConfirmation("sig", 5_000, 1)).toBe("failed");
    const never = new HeliusClient({ apiKey: "k", fetchFn: vi.fn(async () => rpc(null)) as never, sleep: async () => { await new Promise((r) => setTimeout(r, 2)); } });
    expect(await never.waitForConfirmation("sig", 20, 1)).toBe("timeout");
  });
});
