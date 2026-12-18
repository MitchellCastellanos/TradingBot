/** Helius: RPC HTTP para confirmaciones/balances y WebSocket estándar para vigilar la wallet. La API key va en la URL: nunca se loguea. */
import type { Logger } from "../log.ts";

export type HeliusOpts = { apiKey: string; fetchFn?: typeof fetch; log?: Logger; sleep?: (ms: number) => Promise<void> };
export type SigStatus = { confirmationStatus?: "processed" | "confirmed" | "finalized"; err: unknown } | null;

export class HeliusClient {
  private f: typeof fetch;
  private sleep: (ms: number) => Promise<void>;
  constructor(private o: HeliusOpts) {
    this.f = o.fetchFn ?? fetch;
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }
  private get rpcUrl(): string { return `https://mainnet.helius-rpc.com/?api-key=${this.o.apiKey}`; }

  /** Saldo USDC de una dirección (suma de cuentas de token), como texto con 2 decimales; null si no se puede leer. */
  async usdcBalance(owner: string, usdcMint: string): Promise<string | null> {
    try {
      const r = await this.rpc<{ value: { account: { data: { parsed: { info: { tokenAmount: { uiAmountString?: string } } } } } }[] }>("getTokenAccountsByOwner", [owner, { mint: usdcMint }, { encoding: "jsonParsed" }]);
      const total = r.value.reduce((a, v) => a + Number(v.account.data.parsed.info.tokenAmount.uiAmountString ?? 0), 0);
      return Number.isFinite(total) ? total.toFixed(2) : null;
    } catch { return null; }
  }

  async rpc<T>(method: string, params: unknown[]): Promise<T> {
    const r = await this.f(this.rpcUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(15_000) });
    const j = (await r.json()) as { result?: T; error?: { message: string } };
    if (j.error) throw new Error(`Helius ${method}: ${j.error.message}`);
    return j.result as T;
  }

  async signatureStatus(sig: string): Promise<SigStatus> {
    const res = await this.rpc<{ value: SigStatus[] }>("getSignatureStatuses", [[sig], { searchTransactionHistory: true }]);
    return res.value[0] ?? null;
  }

  /** Espera confirmación (polling determinista). Devuelve 'failed' si la transacción falló on-chain. */
  async waitForConfirmation(sig: string, timeoutMs = 60_000, pollMs = 1500): Promise<"confirmed" | "failed" | "timeout"> {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      try {
        const s = await this.signatureStatus(sig);
        if (s?.err) return "failed";
        if (s?.confirmationStatus === "confirmed" || s?.confirmationStatus === "finalized") return "confirmed";
      } catch (e) {
        this.o.log?.warn("helius getSignatureStatuses falló", { err: (e as Error).message });
      }
      await this.sleep(pollMs);
    }
    return "timeout";
  }

  /** Vigila la wallet con accountSubscribe (WebSocket estándar de Solana) y reconecta con backoff. Devuelve una función para detenerlo. */
  watchAccount(address: string, onChange: (lamports: number, slot: number) => void): () => void {
    let stop = false;
    let ws: WebSocket | undefined;
    let attempt = 0;
    const connect = () => {
      if (stop) return;
      ws = new WebSocket(`wss://mainnet.helius-rpc.com/?api-key=${this.o.apiKey}`);
      ws.onopen = () => {
        attempt = 0;
        ws!.send(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "accountSubscribe", params: [address, { encoding: "jsonParsed", commitment: "confirmed" }] }));
      };
      ws.onmessage = (ev) => {
        try {
          const m = JSON.parse(String(ev.data)) as { method?: string; params?: { result?: { context?: { slot: number }; value?: { lamports: number } } } };
          if (m.method === "accountNotification" && m.params?.result?.value) onChange(m.params.result.value.lamports, m.params.result.context?.slot ?? 0);
        } catch { /* mensaje no JSON: ignorar */ }
      };
      ws.onclose = () => { if (!stop) setTimeout(connect, Math.min(30_000, 500 * 2 ** attempt++)); };
      ws.onerror = () => { try { ws?.close(); } catch { /* ya cerrado */ } };
    };
    connect();
    return () => { stop = true; try { ws?.close(); } catch { /* ya cerrado */ } };
  }
}
