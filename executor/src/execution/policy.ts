/**
 * Política de Privy para la wallet operativa (Solana). Modelo de Privy (documentación oficial):
 *  - Sin reglas que apliquen => DENY por defecto. Un DENY siempre gana. Cada instrucción de la transacción debe resultar ALLOW.
 *  - Solo se evalúan reglas del método solicitado: aquí `signTransaction` (Jupiter envía vía /execute).
 * Esta política restringe PROGRAMAS. El tope de monto por transacción lo hacen (1) el saldo fondeado en la wallet y
 * (2) las reglas locales de riesgo. Un tope por instrucción exigiría el IDL de Jupiter (paso opcional, ver README).
 */
export const PROGRAMS = {
  computeBudget: "ComputeBudget111111111111111111111111111111",
  system: "11111111111111111111111111111111",
  tokenProgram: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  associatedToken: "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
  jupiterV6: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4",
} as const;

export function buildPolicy(extraProgramIds: string[] = []): Record<string, unknown> {
  const programIds = [...new Set([...Object.values(PROGRAMS), ...extraProgramIds])];
  return {
    version: "1.0",
    name: "tradingbot-swap-allowlist",
    chain_type: "solana",
    rules: [
      {
        name: "Allow Jupiter v6 swap programs only",
        method: "signTransaction",
        conditions: [{ field_source: "solana_program_instruction", field: "programId", operator: "in", value: programIds }],
        action: "ALLOW",
      },
      // Sin reglas para signMessage / signAndSendTransaction / exportPrivateKey: Privy aplica DENY por defecto.
    ],
  };
}
