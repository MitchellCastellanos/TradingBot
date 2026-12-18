import type { Logger } from "../log.ts";
import type { PrivyClient } from "./privy.ts";

export interface Signer {
  readonly address: string | undefined;
  sign(transactionBase64: string): Promise<string>;
}

/** DRY_RUN: no firma nada. Si algo intenta firmar, falla ruidosamente. */
export class DryRunSigner implements Signer {
  constructor(readonly address: string | undefined) {}
  async sign(): Promise<string> { throw new Error("DRY_RUN: la firma está desactivada"); }
}

export class PrivySigner implements Signer {
  constructor(private privy: PrivyClient, private walletId: string, readonly address: string, private log?: Logger) {}
  async sign(transactionBase64: string): Promise<string> {
    this.log?.info("solicitando firma a Privy");
    return this.privy.signTransaction(this.walletId, transactionBase64);
  }
}
