import type { Approver, Decision } from "../strategy/types.ts";

/** Solo para DRY_RUN sin Telegram: imprime y aprueba para poder recorrer todo el flujo. Nunca se usa en modo real. */
export class DryRunAutoApprover implements Approver {
  constructor(private print: (s: string) => void = (s) => console.log(s)) {}
  async ask(summary: string): Promise<Decision> {
    this.print(`[DRY_RUN] aprobación simulada:\n${summary}`);
    return "approved";
  }
}
