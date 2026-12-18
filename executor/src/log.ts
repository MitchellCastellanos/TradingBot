/** Logs estructurados (JSON por línea). Nunca incluyen montos ni secretos: los montos viven en el journal. */
export type Logger = {
  info(msg: string, ctx?: Record<string, unknown>): void;
  warn(msg: string, ctx?: Record<string, unknown>): void;
  error(msg: string, ctx?: Record<string, unknown>): void;
};

const FORBIDDEN_KEYS = /amount|lamports|secret|token|key|password|signature_header|authorization/i;

export function createLogger(secrets: string[] = [], sink: (line: string) => void = (l) => process.stdout.write(l + "\n")): Logger {
  const toRedact = secrets.filter((s) => s && s.length >= 6);
  const clean = (value: unknown): unknown => {
    if (typeof value === "string") return toRedact.reduce((acc, s) => acc.split(s).join("***"), value);
    if (Array.isArray(value)) return value.map(clean);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, FORBIDDEN_KEYS.test(k) ? "[omitido]" : clean(v)]));
    }
    return value;
  };
  const emit = (level: string, msg: string, ctx?: Record<string, unknown>) =>
    sink(JSON.stringify({ ts: new Date().toISOString(), level, msg: clean(msg), ...(ctx ? { ctx: clean(ctx) } : {}) }));
  return {
    info: (m, c) => emit("info", m, c),
    warn: (m, c) => emit("warn", m, c),
    error: (m, c) => emit("error", m, c),
  };
}
