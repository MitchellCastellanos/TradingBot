/**
 * Cliente mínimo de la API REST de Privy (https://api.privy.io/v1) para wallets de servidor en Solana.
 * Firma de autorización según la documentación: payload {version,method,url,body,headers} → RFC 8785 → ECDSA P-256/SHA-256 → base64.
 * La clave de autorización NUNCA se guarda en disco por esta app: vive en variable de entorno.
 */
import crypto from "node:crypto";
import canonicalize from "canonicalize";
import type { Logger } from "../log.ts";

export const PRIVY_BASE = "https://api.privy.io";

export type PrivyOpts = {
  appId: string; appSecret: string; authorizationKey?: string | undefined; fetchFn?: typeof fetch; log?: Logger; now?: () => number; expirySeconds?: number;
};

export class PrivyError extends Error {
  constructor(message: string, readonly status?: number, readonly policyDenied = false) { super(message); }
}

export function privateKeyFromAuthKey(authKey: string): crypto.KeyObject {
  const b64 = authKey.replace(/^wallet-(auth|api):/, "");
  // PKCS8 en base64 → DER (sin armar un bloque PEM literal en el código).
  return crypto.createPrivateKey({ key: Buffer.from(b64, "base64"), format: "der", type: "pkcs8" });
}

export function authorizationSignature(
  authKey: string, req: { method: "POST" | "PUT" | "PATCH" | "DELETE"; url: string; body: unknown; appId: string; expiry?: string },
): string {
  const payload = {
    version: 1,
    method: req.method,
    url: req.url.replace(/\/$/, ""),
    body: req.body,
    headers: { "privy-app-id": req.appId, ...(req.expiry ? { "privy-request-expiry": req.expiry } : {}) },
  };
  const serialized = canonicalize(payload);
  if (typeof serialized !== "string") throw new PrivyError("no se pudo canonicalizar el payload de firma");
  return crypto.sign("sha256", Buffer.from(serialized), privateKeyFromAuthKey(authKey)).toString("base64");
}

export class PrivyClient {
  private f: typeof fetch;
  constructor(private o: PrivyOpts) { this.f = o.fetchFn ?? fetch; }

  private async call<T>(method: "GET" | "POST", path: string, body?: unknown, signed = false): Promise<T> {
    const url = `${PRIVY_BASE}${path}`;
    const headers: Record<string, string> = {
      Authorization: "Basic " + Buffer.from(`${this.o.appId}:${this.o.appSecret}`).toString("base64"),
      "privy-app-id": this.o.appId,
      "Content-Type": "application/json",
    };
    if (signed) {
      if (!this.o.authorizationKey) throw new PrivyError("falta la clave de autorización de Privy");
      const expiry = String((this.o.now?.() ?? Date.now()) + (this.o.expirySeconds ?? 60) * 1000);
      headers["privy-request-expiry"] = expiry;
      headers["privy-authorization-signature"] = authorizationSignature(this.o.authorizationKey, { method: method as "POST", url, body, appId: this.o.appId, expiry });
    }
    const r = await this.f(url, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20_000) });
    const text = await r.text();
    let json: unknown = {};
    try { json = text ? JSON.parse(text) : {}; } catch { /* cuerpo no JSON */ }
    if (!r.ok) {
      const msg = (json as { error?: string; message?: string }).error ?? (json as { message?: string }).message ?? `HTTP ${r.status}`;
      // 400/403 de la política de Privy: es un veto duro, no un fallo transitorio.
      throw new PrivyError(`Privy ${path}: ${msg}`, r.status, r.status === 400 || r.status === 403);
    }
    return json as T;
  }

  async getWallet(walletId: string): Promise<{ id: string; address: string; owner_id?: string | null; policy_ids?: string[]; chain_type?: string }> {
    return this.call("GET", `/v1/wallets/${encodeURIComponent(walletId)}`);
  }

  /** Firma SIN enviar (la ejecución la hace Jupiter /execute). Sujeta a la política de la wallet (DENY por defecto). */
  async signTransaction(walletId: string, transactionBase64: string): Promise<string> {
    const res = await this.call<{ method: string; data?: { signed_transaction?: string } }>(
      "POST", `/v1/wallets/${encodeURIComponent(walletId)}/rpc`,
      { method: "signTransaction", params: { transaction: transactionBase64, encoding: "base64" } }, true,
    );
    const signed = res.data?.signed_transaction;
    if (!signed) throw new PrivyError("Privy no devolvió la transacción firmada");
    return signed;
  }

  async createPolicy(policy: unknown): Promise<{ id: string }> {
    return this.call("POST", "/v1/policies", policy);
  }
  async createWallet(p: { ownerId: string; policyIds: string[] }): Promise<{ id: string; address: string }> {
    return this.call("POST", "/v1/wallets", { chain_type: "solana", owner_id: p.ownerId, policy_ids: p.policyIds });
  }
}
