import { z } from "zod";

/** Señal de entrada/salida. `id` es la clave de idempotencia: la misma señal nunca opera dos veces. */
export const SignalSchema = z.object({
  id: z.string().min(1).max(100),
  side: z.enum(["buy", "sell"]),
  mint: z.string().min(32).max(44),
  amountUsdc: z.string().regex(/^\d+(\.\d{1,6})?$/).optional(),
  reason: z.string().min(1).max(500),
  source: z.string().min(1).max(50).default("manual"),
});
export type Signal = z.infer<typeof SignalSchema>;

export type TradeState =
  | "NEW" | "DUPLICATE" | "BLOCKED_KILL" | "REJECTED_RISK" | "AWAITING_APPROVAL" | "REJECTED_USER" | "EXPIRED_APPROVAL"
  | "ABORTED_PRICE_MOVED" | "ERROR_ORDER" | "DRY_RUN_OK" | "SIGNING" | "EXECUTING" | "EXECUTED" | "FAILED" | "UNKNOWN";

export type Decision = "approved" | "rejected" | "timeout";
export interface Approver {
  ask(summary: string, timeoutS: number): Promise<Decision>;
}
