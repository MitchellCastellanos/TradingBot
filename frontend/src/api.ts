export type Space = "demo" | "own";
export type J = any;

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

let csrf: string | null = null;

async function token(): Promise<string> {
  if (csrf) return csrf;
  const r = await fetch("/api/session");
  csrf = (await r.json()).csrf as string;
  return csrf;
}

export async function demoOnly(): Promise<boolean> {
  try {
    return Boolean((await (await fetch("/api/session")).json()).demo_only);
  } catch {
    return false;
  }
}

function detail(body: J, status: number): string {
  const d = body?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d)) return "Revisa los datos: " + d.map((e) => e.msg).join("; ");
  return `Error ${status}`;
}

export async function api<T = J>(path: string, init: { method?: string; json?: unknown; csv?: string } = {}): Promise<T> {
  const method = init.method ?? (init.json !== undefined || init.csv !== undefined ? "POST" : "GET");
  const headers: Record<string, string> = {};
  let body: string | undefined;
  if (init.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(init.json);
  } else if (init.csv !== undefined) {
    headers["Content-Type"] = "text/csv";
    body = init.csv;
  }
  if (method !== "GET") headers["X-CSRF-Token"] = await token();
  const r = await fetch(path, { method, headers, body });
  const text = await r.text();
  let parsed: J = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  if (!r.ok) throw new ApiError(r.status, detail(parsed, r.status));
  return parsed as T;
}

export const sp = (space: Space) => `/api/${space}`;
