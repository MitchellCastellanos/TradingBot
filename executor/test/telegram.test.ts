import { describe, expect, it, vi } from "vitest";
import { TelegramBot } from "../src/approval/telegram.ts";

function setup(onCommand?: (c: string) => Promise<string>) {
  const calls: { method: string; body: Record<string, unknown> }[] = [];
  const f = vi.fn(async (url: string, init: RequestInit) => {
    const method = url.split("/").pop()!;
    calls.push({ method, body: JSON.parse(init.body as string) });
    return new Response(JSON.stringify({ ok: true, result: method === "sendMessage" ? { message_id: 7 } : true }));
  });
  const bot = new TelegramBot({ token: "T", chatId: "42", fetchFn: f as never, ...(onCommand ? { onCommand } : {}) });
  return { bot, calls };
}
const nonceOf = (calls: { method: string; body: Record<string, unknown> }[]) => {
  const kb = calls.find((c) => c.method === "sendMessage")!.body.reply_markup as { inline_keyboard: { callback_data: string }[][] };
  return kb.inline_keyboard[0]![0]!.callback_data.split(":")[1]!;
};
const cb = (data: string, id = 42, chat = 42) => ({ update_id: 1, callback_query: { id: "c1", data, from: { id }, message: { chat: { id: chat }, message_id: 7 } } });

describe("telegram", () => {
  it("APROBAR resuelve 'approved' y quita los botones", async () => {
    const { bot, calls } = setup();
    const p = bot.ask("resumen", 30);
    await vi.waitFor(() => expect(calls.some((c) => c.method === "sendMessage")).toBe(true));
    await bot.handleUpdate(cb(`a:${nonceOf(calls)}`));
    expect(await p).toBe("approved");
    expect(calls.some((c) => c.method === "editMessageReplyMarkup")).toBe(true);
  });
  it("RECHAZAR resuelve 'rejected'", async () => {
    const { bot, calls } = setup();
    const p = bot.ask("resumen", 30);
    await vi.waitFor(() => expect(calls.some((c) => c.method === "sendMessage")).toBe(true));
    await bot.handleUpdate(cb(`r:${nonceOf(calls)}`));
    expect(await p).toBe("rejected");
  });
  it("vence a los N segundos con 'timeout'", async () => {
    vi.useFakeTimers();
    const { bot } = setup();
    const p = bot.ask("resumen", 30);
    await vi.advanceTimersByTimeAsync(30_001);
    expect(await p).toBe("timeout");
    vi.useRealTimers();
  });
  it("ignora botones de otro usuario o de otro chat", async () => {
    vi.useFakeTimers();
    const { bot, calls } = setup();
    const p = bot.ask("resumen", 30);
    await vi.advanceTimersByTimeAsync(10);
    const n = nonceOf(calls);
    await bot.handleUpdate(cb(`a:${n}`, 999, 42));
    await bot.handleUpdate(cb(`a:${n}`, 42, 999));
    await vi.advanceTimersByTimeAsync(30_001);
    expect(await p).toBe("timeout");
    vi.useRealTimers();
  });
  it("el token es de un solo uso: la segunda pulsación no hace nada", async () => {
    const { bot, calls } = setup();
    const p = bot.ask("resumen", 30);
    await vi.waitFor(() => expect(calls.some((c) => c.method === "sendMessage")).toBe(true));
    const n = nonceOf(calls);
    await bot.handleUpdate(cb(`a:${n}`));
    await p;
    await bot.handleUpdate(cb(`a:${n}`));
    expect(calls.filter((c) => c.method === "answerCallbackQuery").pop()!.body.text).toMatch(/Expirada/);
  });
  it("si no puede enviar la solicitud, rechaza (no se opera sin canal de aprobación)", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ ok: false, description: "boom" })));
    const bot = new TelegramBot({ token: "T", chatId: "42", fetchFn: f as never });
    expect(await bot.ask("x", 30)).toBe("rejected");
  });
  it("/kill solo lo atiende el usuario autorizado", async () => {
    const onCommand = vi.fn(async () => "ok");
    const { bot } = setup(onCommand);
    await bot.handleUpdate({ update_id: 1, message: { text: "/kill", chat: { id: 7 }, from: { id: 7 } } });
    expect(onCommand).not.toHaveBeenCalled();
    await bot.handleUpdate({ update_id: 2, message: { text: "/kill", chat: { id: 42 }, from: { id: 42 } } });
    expect(onCommand).toHaveBeenCalledWith("/kill");
  });
});
