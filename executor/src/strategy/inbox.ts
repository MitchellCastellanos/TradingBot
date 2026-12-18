/**
 * Bandeja de señales por archivos (sin puertos de red): otra app local (p. ej. el backend de TradingBot) deja un .json en
 * `<data>/executor/inbox/`. Se valida con zod y se mueve a `processed/` o `rejected/`. Escritura atómica: dejar primero `.tmp` y renombrar.
 */
import fs from "node:fs";
import path from "node:path";
import { SignalSchema, type Signal } from "./types.ts";

export function inboxDirs(dataDir: string) {
  const inbox = path.join(dataDir, "inbox");
  return { inbox, processed: path.join(inbox, "processed"), rejected: path.join(inbox, "rejected") };
}

export function drainInbox(dataDir: string): { signal?: Signal; file: string; error?: string }[] {
  const d = inboxDirs(dataDir);
  for (const dir of [d.inbox, d.processed, d.rejected]) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const out: { signal?: Signal; file: string; error?: string }[] = [];
  for (const name of fs.readdirSync(d.inbox).filter((n) => n.endsWith(".json")).sort()) {
    const full = path.join(d.inbox, name);
    try {
      if (fs.statSync(full).size > 10_000) throw new Error("archivo demasiado grande");
      const parsed = SignalSchema.safeParse(JSON.parse(fs.readFileSync(full, "utf8")));
      if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
      fs.renameSync(full, path.join(d.processed, name));
      out.push({ signal: parsed.data, file: name });
    } catch (e) {
      fs.renameSync(full, path.join(d.rejected, name));
      out.push({ file: name, error: (e as Error).message });
    }
  }
  return out;
}
