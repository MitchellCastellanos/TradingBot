/** Cliente Jupiter Swap API v2 (https://api.jup.ag/swap/v2): GET /order y POST /execute. Campos según la documentación oficial. */
import { z } from "zod";
import type { Logger } from "../log.ts";

export const OrderSchema = z.object({
  inputMint: z.string(),
  outputMint: z.string(),
  inAmount: z.string(),
  outAmount: z.string(),
  requestId: z.string(),
  router: z.string(),
  transaction: z.string().nullable(), // null sin taker; "" si no se pudo construir (ver errorCode)
  priceImpact: z.number().optional(), // puntos porcentuales (-0.1 = -0.1 %)
  slippageBps: z.number().optional(),
  inUsdValue: z.number().nullish(),
  outUsdValue: z.number().nullish(),
  expireAt: z.string().optional(),
  lastValidBlockHeight: z.string().optional(),
  taker: z.string().nullish(),
  errorCode: z.number().optional(),
  errorMessage: z.string().optional(),
  feeBps: z.number().optional(),
});
export type Order = z.infer<typeof OrderSchema>;

export const ExecuteSchema = z.object({
  status: z.enum(["Success", "Failed"]),
  signature: z.string().optional(),
  code: z.number().optional(),
  error: z.string().optional(),
  totalInputAmount: z.string().optional(),
  totalOutputAmount: z.string().optional(),
  inputAmountResult: z.string().optional(),
  outputAmountResult: z.string().optional(),
});
export type ExecuteResult = z.infer<typeof ExecuteSchema>;

export class JupiterError extends Error {
  constructor(message: string, readonly status?: number, readonly retryable = false) { super(message); }
}

/** Forzamos el router Metis (programa Jupiter v6) para que la lista de programas permitidos de Privy sea aplicable. */
export const ONLY_METIS = "jupiterz,dflow,okx";

export type JupiterOpts = { baseUrl: string; apiKey?: string | undefined; fetchFn?: typeof fetch; sleep?: (ms: number) => Promise<void>; log?: Logger; timeoutMs?: number };

export class JupiterClient {
  private f: typeof fetch;
  private sleep: (ms: number) => Promise<void>;
  constructor(private o: JupiterOpts) {
    this.f = o.fetchFn ?? fetch;
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }
  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return { ...(this.o.apiKey ? { "x-api-key": this.o.apiKey } : {}), ...extra };
  }

  /** GET /order con reintentos (seguro: no mueve fondos). Sin `taker` devuelve solo la cotización. */
  async order(p: { inputMint: string; outputMint: string; amount: bigint; taker?: string | undefined; excludeRouters?: string }): Promise<Order> {
    const qs = new URLSearchParams({ inputMint: p.inputMint, outputMint: p.outputMint, amount: p.amount.toString() });
    if (p.taker) qs.set("taker", p.taker);
    if (p.excludeRouters) qs.set("excludeRouters", p.excludeRouters);
    const url = `${this.o.baseUrl}/order?${qs}`;
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await this.f(url, { headers: this.headers(), signal: AbortSignal.timeout(this.o.timeoutMs ?? 15_000) });
        if (r.status === 429 || r.status >= 500) throw new JupiterError(`/order HTTP ${r.status}`, r.status, true);
        if (!r.ok) throw new JupiterError(`/order HTTP ${r.status}`, r.status, false);
        const parsed = OrderSchema.safeParse(await r.json());
        if (!parsed.success) throw new JupiterError("/order: respuesta con formato inesperado", undefined, false);
        return parsed.data;
      } catch (e) {
        lastErr = e;
        const retryable = e instanceof JupiterError ? e.retryable : true; // errores de red se reintentan
        this.o.log?.warn("jupiter /order falló", { attempt, retryable });
        if (!retryable || attempt === 2) break;
        await this.sleep(300 * 2 ** attempt);
      }
    }
    throw lastErr instanceof Error ? lastErr : new JupiterError("/order falló");
  }

  /**
   * POST /execute. SIN reintentos: reenviar una orden firmada podría duplicar la operación.
   * Un error de red aquí es de resultado DESCONOCIDO (se maneja en el engine: kill switch + conciliación).
   */
  async execute(p: { signedTransaction: string; requestId: string }): Promise<ExecuteResult> {
    const r = await this.f(`${this.o.baseUrl}/execute`, {
      method: "POST",
      headers: this.headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ signedTransaction: p.signedTransaction, requestId: p.requestId }),
      signal: AbortSignal.timeout(this.o.timeoutMs ?? 30_000),
    });
    let body: unknown;
    try { body = await r.json(); } catch { body = {}; }
    const parsed = ExecuteSchema.safeParse(body);
    if (parsed.success) return parsed.data;
    if (!r.ok) {
      const b = body as { error?: string; code?: number; signature?: string };
      return { status: "Failed", error: b.error ?? `HTTP ${r.status}`, ...(b.code !== undefined ? { code: b.code } : {}), ...(b.signature ? { signature: b.signature } : {}) };
    }
    throw new JupiterError("/execute: respuesta con formato inesperado");
  }
}
