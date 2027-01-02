import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import type { LanguageModelV3CallOptions, LanguageModelV3StreamPart } from "@ai-sdk/provider";
import { MockLanguageModelV3 } from "ai/test";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { pdfWithPages } from "./helpers/pdf";
import { chats, messages } from "@/db/schema";
import { DEFAULT_CHAT_TITLE } from "@/lib/chat-title";

/**
 * Tệp dài hơn phần Nova đọc được: người dùng phải thấy trên màn hình là câu trả
 * lời chưa dựa vào cả tệp, và trong lúc chờ phải biết app đang đọc tệp. Chạy qua
 * luồng thật của route, chỉ giả model, GPU và Storage.
 */

const USER = "11111111-1111-1111-1111-111111111111";
const PATH = `${USER}/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333.pdf`;
const state = vi.hoisted(() => ({ pdf: null as Buffer | null, prompts: [] as unknown[] }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: USER } }, error: null }) },
    storage: {
      from: () => ({ download: async () => ({ data: new Blob([new Uint8Array(state.pdf!)]), error: null }) }),
    },
  }),
}));
vi.mock("@/lib/model-wakeup", () => ({
  wakeModelServer: async () => ({ state: "ready" }),
  forgetAwake: () => {},
}));
// `after` chỉ chạy được trong một request thật của Next. Việc nạp ngầm có test riêng.
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: () => {},
}));
const rephrase = vi.hoisted(() => vi.fn(async () => null));
vi.mock("@/lib/rag/rephrase", () => ({ rephraseForDocument: rephrase }));
vi.mock("@/lib/rag/embed", () => ({
  geminiEmbedder: { model: "gemini-embedding-2", embed: async () => { throw new Error("không được gọi ở đây"); } },
  novaEmbedder: {
    model: "bge-m3",
    embed: async (texts: string[]) => ({ vectors: texts.map(() => Array(1024).fill(0.5)), tokens: 1 }),
  },
}));

function fakeModel() {
  return new MockLanguageModelV3({
    // Lượt đặt tên đoạn chat.
    doGenerate: async ({ prompt }: LanguageModelV3CallOptions) => {
      state.prompts.push(prompt);
      return {
        content: [{ type: "text", text: "Tóm tắt luật" }],
        finishReason: { unified: "stop", raw: undefined },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 1, text: 1, reasoning: 0 },
        },
        warnings: [],
      };
    },
    doStream: async ({ prompt }: LanguageModelV3CallOptions) => {
      state.prompts.push(prompt);
      return {
        stream: new ReadableStream<LanguageModelV3StreamPart>({
          start(controller) {
            controller.enqueue({ type: "stream-start", warnings: [] });
            controller.enqueue({ type: "text-start", id: "0" });
            controller.enqueue({ type: "text-delta", id: "0", delta: "Đây là " });
            controller.enqueue({ type: "text-delta", id: "0", delta: "câu trả lời." });
            controller.enqueue({ type: "text-end", id: "0" });
            controller.enqueue({
              type: "finish",
              finishReason: { unified: "stop", raw: undefined },
              usage: {
                inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
                outputTokens: { total: 1, text: 1, reasoning: 0 },
              },
            });
            controller.close();
          },
        }),
      };
    },
  });
}
vi.mock("@ai-sdk/google", () => ({ google: () => fakeModel() }));
vi.mock("@ai-sdk/openai-compatible", () => ({ createOpenAICompatible: () => () => fakeModel() }));

const question = (id: string, text: string, withFile: boolean) => ({
  id,
  role: "user",
  parts: [
    { type: "text", text },
    ...(withFile
      ? [{ type: "file", mediaType: "application/pdf", filename: "luat.pdf", url: `/api/attachments/${PATH}` }]
      : []),
  ],
});

/** Các sự kiện mà trình duyệt nhận được, và câu trả lời lưu trong database. */
async function ask(tier: string, history: unknown[], title = "Đoạn chat thử") {
  const [chat] = await testDb.insert(chats).values({ userId: USER, title }).returning();
  const { POST } = await import("@/app/api/chat/route");
  const res = await POST(
    new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chatId: chat.id, tier, messages: history }),
    })
  );
  const events = (await res.text())
    .split("\n")
    .filter((line) => line.startsWith("data: {"))
    .map((line) => JSON.parse(line.slice(6)));
  const saved = (await testDb.select().from(messages)).find((row) => row.role === "assistant");
  return {
    metadata: events.find((event) => event.type === "start").messageMetadata,
    shown: events.filter((event) => event.type === "text-delta").map((event) => event.delta).join(""),
    saved: saved?.content,
  };
}

beforeAll(async () => {
  await ensureTestSchema();
  state.pdf = await pdfWithPages(
    Array.from({ length: 60 }, (_, i) => `Phần đệm số ${i + 1}. ${"Chỗ này viết cho dài thêm một chút nữa thôi. ".repeat(30)}`)
  );
}, 60_000);
beforeEach(async () => {
  await resetTables();
  state.prompts = [];
  await testDb.execute(
    sql`insert into storage.objects (bucket_id, name, metadata)
      values ('attachments', ${PATH}, ${JSON.stringify({ size: state.pdf!.length })}::jsonb)`
  );
});
afterAll(closeTestDb);

const NOTICE = /^> \*\*Lưu ý:\*\* Nova mới đọc tới trang \d+ trên tổng 60 trang của tệp "luat\.pdf"[^\n]+\n\nĐây là câu trả lời\.$/;

describe("POST /api/chat — tệp dài", () => {
  it("tóm tắt cả tệp bằng Nova: dòng báo đứng đầu câu trả lời, trên màn hình và trong database", async () => {
    const { shown, saved } = await ask("local", [question("u1", "tóm tắt file này", true)]);
    expect(shown).toMatch(NOTICE);
    expect(saved).toBe(shown);
  });

  it("model đặt tên đoạn chat không thấy dòng báo, kẻo tên nói về chuyện đọc tới trang mấy", async () => {
    await ask("local", [question("u1", "tóm tắt file này", true)], DEFAULT_CHAT_TITLE);
    expect(state.prompts).toHaveLength(2);
    expect(JSON.stringify(state.prompts[1])).toContain("Đây là câu trả lời.");
    expect(JSON.stringify(state.prompts[1])).not.toContain("Lưu ý");
  });

  it("hỏi một chi tiết (Nova tìm trong cả tệp), hoặc Gemini đọc cả tệp: không báo", async () => {
    expect((await ask("local", [question("u1", "Phần đệm số 55 nói gì?", true)])).shown).toBe("Đây là câu trả lời.");
    await resetTables();
    expect((await ask("fast", [question("u2", "tóm tắt file này", true)])).shown).toBe("Đây là câu trả lời.");
  });

  it("viết lại câu hỏi để tìm thêm: chỉ khi Nova đi tìm trong tệp, và có trần mỗi ngày", async () => {
    rephrase.mockClear();
    await ask("local", [question("u1", "tóm tắt file này", true)]);
    await ask("fast", [question("u2", "Phần đệm số 55 nói gì?", true)]);
    expect(rephrase).not.toHaveBeenCalled();
    await ask("local", [question("u3", "Phần đệm số 55 nói gì?", true)]);
    expect(rephrase).toHaveBeenCalledOnce();

    vi.stubEnv("RATE_LIMIT_REWRITE_USER_DAILY", "1");
    await ask("local", [question("u4", "Phần đệm số 56 nói gì?", true)]);
    vi.unstubAllEnvs();
    expect(rephrase).toHaveBeenCalledOnce();
  });

  it.each(["local", "fast"])("bậc %s: dòng báo của câu trước không gửi lại cho model, kẻo nó bắt chước", async (tier) => {
    await ask(tier, [
      question("u1", "tóm tắt file này", false),
      {
        id: "a1",
        role: "assistant",
        parts: [{ type: "text", text: '> **Lưu ý:** Nova mới đọc tới trang 9 trên tổng 60 trang của tệp "luat.pdf", phần sau chưa được đọc.\n\nTóm tắt cũ.' }],
      },
      question("u2", "cảm ơn", false),
    ]);
    const sent = JSON.stringify(state.prompts[0]);
    expect(sent).toContain("Tóm tắt cũ.");
    expect(sent).not.toContain("Lưu ý");
  });

  it.each(["local", "fast"])("bậc %s: báo cho trình duyệt biết là đang đọc tệp, từ trước chữ đầu tiên", async (tier) => {
    expect((await ask(tier, [question("u1", "tóm tắt file này", true)])).metadata).toMatchObject({ reading: true });
    await resetTables();
    expect((await ask(tier, [question("u2", "chào", false)])).metadata).toMatchObject({ reading: false });
  });
});
