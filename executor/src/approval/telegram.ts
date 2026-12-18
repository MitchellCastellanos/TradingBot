/** Aprobación híbrida por Telegram (Bot API vía fetch, sin dependencias). Solo atiende al chat/usuario autorizado. */
import crypto from "node:crypto";
import type { Logger } from "../log.ts";
import type { Approver, Decision } from "../strategy/types.ts";

export type TelegramOpts = {
  token: string; chatId: string; fetchFn?: typeof fetch; log?: Logger;
  onCommand?: (cmd: string) => Promise<string>;
};
type Update = {
  update_id: number;
  message?: { text?: string; chat: { id: number }; from?: { id: number } };
  callback_query?: { id: string; data?: string; from: { id: number }; message?: { chat: { id: number }; message_id: number } };
};

export class TelegramBot implements Approver {
  private f: typeof fetch;
  private pending = new Map<string, (d: Decision) => void>();
  private offset = 0;
  constructor(private o: TelegramOpts) { this.f = o.fetchFn ?? fetch; }

  private async api<T>(method: string, body: Record<string, unknown>, timeoutMs = 15_000): Promise<T> {
    const r = await this.f(`https://api.telegram.org/bot${this.o.token}/${method}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
    });
    const j = (await r.json()) as { ok: boolean; result: T; description?: string };
    if (!j.ok) throw new Error(`Telegram ${method}: ${j.description ?? r.status}`);
    return j.result;
  }

  async send(text: string, keyboard?: unknown): Promise<number | undefined> {
    const m = await this.api<{ message_id: number }>("sendMessage", { chat_id: this.o.chatId, text, ...(keyboard ? { reply_markup: keyboard } : {}) });
    return m.message_id;
  }

  /** Pide aprobación con botones. Un token de un solo uso por pregunta; vence a los `timeoutS` segundos. */
  async ask(summary: string, timeoutS: number): Promise<Decision> {
    const nonce = crypto.randomBytes(6).toString("hex");
    const decision = new Promise<Decision>((resolve) => {
      const timer = setTimeout(() => { this.pending.delete(nonce); resolve("timeout"); }, timeoutS * 1000);
      this.pending.set(nonce, (d) => { clearTimeout(timer); resolve(d); });
    });
    try {
      await this.send(`${summary}\n\n⏱ Vence en ${timeoutS} s`, {
        inline_keyboard: [[{ text: "✅ APROBAR", callback_data: `a:${nonce}` }, { text: "❌ RECHAZAR", callback_data: `r:${nonce}` }]],
      });
    } catch (e) {
      this.pending.delete(nonce);
      this.o.log?.error("no se pudo enviar la solicitud de aprobación", { err: (e as Error).message });
      return "rejected"; // sin canal de aprobación: no se opera
    }
    return decision;
  }

  private authorized(chatId: number | undefined, fromId: number | undefined): boolean {
    return String(chatId) === this.o.chatId && String(fromId) === this.o.chatId; // chat privado: chat.id == user.id
  }

  async handleUpdate(u: Update): Promise<void> {
    this.offset = Math.max(this.offset, u.update_id + 1);
    const cb = u.callback_query;
    if (cb) {
      if (!this.authorized(cb.message?.chat.id, cb.from.id)) { this.o.log?.warn("callback de origen no autorizado ignorado"); return; }
      const [kind, nonce] = (cb.data ?? "").split(":");
      const resolve = nonce ? this.pending.get(nonce) : undefined;
      if (!resolve || (kind !== "a" && kind !== "r")) { await this.api("answerCallbackQuery", { callback_query_id: cb.id, text: "Expirada o ya resuelta" }).catch(() => {}); return; }
      this.pending.delete(nonce!);
      resolve(kind === "a" ? "approved" : "rejected");
      await this.api("answerCallbackQuery", { callback_query_id: cb.id, text: kind === "a" ? "Aprobada" : "Rechazada" }).catch(() => {});
      if (cb.message) await this.api("editMessageReplyMarkup", { chat_id: this.o.chatId, message_id: cb.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
      return;
    }
    const m = u.message;
    if (m?.text?.startsWith("/")) {
      if (!this.authorized(m.chat.id, m.from?.id)) { this.o.log?.warn("comando de origen no autorizado ignorado"); return; }
      const cmd = m.text.split(/[\s@]/)[0]!.toLowerCase();
      const reply = (await this.o.onCommand?.(cmd)) ?? "Comando no soportado";
      await this.send(reply).catch(() => {});
    }
  }

  /** Bucle de long polling; termina cuando `signal` se aborta. */
  async poll(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      try {
        const updates = await this.api<Update[]>("getUpdates", { offset: this.offset, timeout: 20, allowed_updates: ["message", "callback_query"] }, 30_000);
        for (const u of updates) await this.handleUpdate(u);
      } catch (e) {
        if (signal.aborted) return;
        this.o.log?.warn("telegram polling falló; reintentando", { err: (e as Error).message });
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  }
}
