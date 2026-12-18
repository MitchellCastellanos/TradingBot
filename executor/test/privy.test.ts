import crypto from "node:crypto";
import canonicalize from "canonicalize";
import { describe, expect, it, vi } from "vitest";
import { PrivyClient, PrivyError, authorizationSignature } from "../src/execution/privy.ts";
import { PROGRAMS, buildPolicy } from "../src/execution/policy.ts";

function keypair() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const b64 = privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
  return { authKey: `wallet-auth:${b64}`, publicKey };
}
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s });

describe("privy: firma de autorización", () => {
  it("firma el payload canónico y se verifica con la clave pública (ECDSA P-256 / SHA-256)", () => {
    const { authKey, publicKey } = keypair();
    const body = { method: "signTransaction", params: { transaction: "dHg=", encoding: "base64" } };
    const url = "https://api.privy.io/v1/wallets/w1/rpc";
    const sig = authorizationSignature(authKey, { method: "POST", url, body, appId: "app1", expiry: "1800000000000" });
    const payload = canonicalize({ version: 1, method: "POST", url, body, headers: { "privy-app-id": "app1", "privy-request-expiry": "1800000000000" } })!;
    expect(crypto.verify("sha256", Buffer.from(payload), publicKey, Buffer.from(sig, "base64"))).toBe(true);
    expect(crypto.verify("sha256", Buffer.from(payload + " "), publicKey, Buffer.from(sig, "base64"))).toBe(false);
  });
  it("signTransaction: ruta, Basic auth, cabeceras y cuerpo documentados", async () => {
    const { authKey } = keypair();
    const f = vi.fn(async () => json({ method: "signTransaction", data: { signed_transaction: "U0lH", encoding: "base64" } }));
    const c = new PrivyClient({ appId: "app1", appSecret: "sec", authorizationKey: authKey, fetchFn: f as never, now: () => 1_700_000_000_000 });
    expect(await c.signTransaction("w1", "dHg=")).toBe("U0lH");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    const h = init.headers as Record<string, string>;
    expect(url).toBe("https://api.privy.io/v1/wallets/w1/rpc");
    expect(h.Authorization).toBe("Basic " + Buffer.from("app1:sec").toString("base64"));
    expect(h["privy-app-id"]).toBe("app1");
    expect(h["privy-request-expiry"]).toBe("1700000060000");
    expect(h["privy-authorization-signature"]).toBeTruthy();
    expect(JSON.parse(init.body as string)).toEqual({ method: "signTransaction", params: { transaction: "dHg=", encoding: "base64" } });
  });
  it("un veto de la política se reporta como policyDenied y no se oculta", async () => {
    const { authKey } = keypair();
    const f = vi.fn(async () => json({ error: "Policy violation: denied" }, 403));
    const c = new PrivyClient({ appId: "a", appSecret: "s", authorizationKey: authKey, fetchFn: f as never });
    await expect(c.signTransaction("w1", "dHg=")).rejects.toMatchObject({ policyDenied: true });
  });
  it("sin clave de autorización no firma", async () => {
    const c = new PrivyClient({ appId: "a", appSecret: "s", fetchFn: vi.fn() as never });
    await expect(c.signTransaction("w1", "x")).rejects.toBeInstanceOf(PrivyError);
  });
});

describe("política de Privy", () => {
  it("es Solana, versión 1.0, solo método signTransaction, solo programas permitidos (DENY por defecto)", () => {
    const p = buildPolicy() as { version: string; chain_type: string; rules: { method: string; action: string; conditions: { field: string; operator: string; value: string[] }[] }[] };
    expect(p.version).toBe("1.0");
    expect(p.chain_type).toBe("solana");
    expect(p.rules).toHaveLength(1);
    const r = p.rules[0]!;
    expect(r.method).toBe("signTransaction");
    expect(r.action).toBe("ALLOW");
    expect(r.conditions[0]).toMatchObject({ field: "programId", operator: "in" });
    expect(r.conditions[0]!.value).toContain(PROGRAMS.jupiterV6);
    expect(p.rules.some((x) => x.method === "signAndSendTransaction" || x.method === "exportPrivateKey" || x.method === "*")).toBe(false);
  });
  it("el nombre de cada regla respeta el límite de 50 caracteres de Privy", () => {
    for (const r of (buildPolicy() as { rules: { name: string }[] }).rules) expect(r.name.length).toBeLessThanOrEqual(50);
  });
});
