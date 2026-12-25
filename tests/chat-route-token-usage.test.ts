import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { asc, sql } from "drizzle-orm";
import type { LanguageModelV3CallOptions, LanguageModelV3StreamPart } from "@ai-sdk/provider";
import { APICallError } from "ai";
import { MockLanguageModelV3 } from "ai/test";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { chats, errorLog, messages, modelCooldowns, tokenUsage } from "@/db/schema";
import { DEFAULT_CHAT_TITLE } from "@/lib/chat-title";
import { TITLE_MODEL } from "@/lib/models";
import type { WakeResult } from "@/lib/model-wakeup";

/**
 * Mỗi lần gọi model phải để lại đúng một hàng trong `token_usage`, kể cả khi
 * câu trả lời không tới được cuối. Và bấm Dừng phải dừng model THẬT: đo
 * 23/12/2026, trước khi có tín hiệu ngắt, dừng sau 150 ký tự mà GPU vẫn viết
 * tiếp 36 giây cho hết bài.
 */

const USER = "11111111-1111-1111-1111-111111111111";

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: USER } }, error: null }) },
  }),
}));

const state = vi.hoisted(() => ({
  wake: { state: "ready" } as WakeResult,
  /** Cách model giả kết thúc câu trả lời. */
  ending: "finish" as "finish" | "hang" | "die" | "quota",
  aborted: false,
  forgotAwake: 0,
}));
vi.mock("@/lib/model-wakeup", () => ({
  wakeModelServer: async () => state.wake,
  forgetAwake: () => void state.forgotAwake++,
}));

/** Phần đầu vào model giả còn nhớ từ câu trước. */
const CACHED = 30;
const usage = (input: number, output: number) => ({
  inputTokens: { total: input, noCache: input - CACHED, cacheRead: CACHED, cacheWrite: 0 },
  outputTokens: { total: output, text: output, reasoning: 0 },
});

function fakeModel() {
  return new MockLanguageModelV3({
    doGenerate: async () => ({
      content: [{ type: "text", text: "Tên chat" }],
      finishReason: { unified: "stop", raw: undefined },
      usage: usage(40, 5),
      warnings: [],
    }),
    doStream: async ({ abortSignal }: LanguageModelV3CallOptions) => {
      if (state.ending === "quota") {
        throw new APICallError({
          message: "You exceeded your current quota",
          url: "https://example.test",
          requestBodyValues: {},
          statusCode: 429,
          isRetryable: false,
        });
      }
      return {
        stream: new ReadableStream<LanguageModelV3StreamPart>({
          start(controller) {
            controller.enqueue({ type: "stream-start", warnings: [] });
            controller.enqueue({ type: "text-start", id: "0" });
            controller.enqueue({ type: "text-delta", id: "0", delta: "Xin chào bạn" });
            if (state.ending === "finish") {
              controller.enqueue({ type: "text-end", id: "0" });
              controller.enqueue({
                type: "finish",
                finishReason: { unified: "stop", raw: undefined },
                usage: usage(300, 20),
              });
              controller.close();
            } else if (state.ending === "die") {
              setTimeout(() => controller.error(new Error("GPU chết")), 20);
            } else {
              // Giống `fetch` thật: treo tới khi có người ngắt.
              abortSignal?.addEventListener("abort", () => {
                state.aborted = true;
                controller.error(new DOMException("aborted", "AbortError"));
              });
            }
          },
        }),
      };
    },
  });
}
vi.mock("@ai-sdk/google", () => ({ google: () => fakeModel() }));
vi.mock("@ai-sdk/openai-compatible", () => ({ createOpenAICompatible: () => () => fakeModel() }));

async function seedChat(title = "Đoạn chat thử") {
  const [chat] = await testDb.insert(chats).values({ userId: USER, title }).returning();
  return chat.id;
}

async function postChat(chatId: string, tier: string, body: object = {}, signal?: AbortSignal) {
  const { POST } = await import("@/app/api/chat/route");
  return POST(
    new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chatId,
        tier,
        messages: [{ id: "u1", role: "user", parts: [{ type: "text", text: "Xin chào" }] }],
        ...body,
      }),
      signal,
    })
  );
}

const rows = () => testDb.select().from(tokenUsage).orderBy(asc(tokenUsage.createdAt));

/** Đọc tới khi thấy chữ đầu tiên rồi ngắt, như trình duyệt lúc bấm Dừng. */
async function stopAfterFirstText(chatId: string, tier: string) {
  const browser = new AbortController();
  const res = await postChat(chatId, tier, {}, browser.signal);
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done || decoder.decode(value).includes("text-delta")) break;
  }
  browser.abort();
  await reader.cancel();
}

beforeAll(async () => {
  await ensureTestSchema();
});
beforeEach(async () => {
  await resetTables();
  Object.assign(state, { wake: { state: "ready" }, ending: "finish", aborted: false, forgotAwake: 0 });
});
afterAll(async () => {
  await closeTestDb();
});

describe("POST /api/chat — đếm token", () => {
  it.each([
    ["fast", "gemini-3.5-flash-lite"],
    ["smart", "gemini-3.6-flash"],
    ["local", "qwen3:14b"],
    ["local-code", "qwen2.5-coder:14b"],
  ])("bậc %s: ghi đúng số model báo về", async (tier, model) => {
    await (await postChat(await seedChat(), tier)).text();
    expect(await rows()).toMatchObject([
      { userId: USER, kind: "answer", model, inputTokens: 300, cachedInputTokens: CACHED, outputTokens: 20, estimated: false },
    ]);
  });

  it.each([
    ["fast", TITLE_MODEL],
    ["local", "qwen3:14b"],
  ])("bậc %s: lượt đặt tên chat có hàng riêng, ghi đúng model đặt tên", async (tier, model) => {
    await (await postChat(await seedChat(DEFAULT_CHAT_TITLE), tier)).text();
    const titles = (await rows()).filter((row) => row.kind === "title");
    expect(titles).toMatchObject([{ model, inputTokens: 40, outputTokens: 5, estimated: false }]);
    expect(await rows()).toHaveLength(2);
  });

  it("GPU không dậy, Gemini trả lời thay: ghi tên Gemini", async () => {
    state.wake = { state: "unavailable", reason: "hết credit" };
    await (await postChat(await seedChat(), "local")).text();
    expect(await rows()).toMatchObject([{ model: "gemini-3.5-flash-lite" }]);
  });

  it("sửa câu hỏi xoá câu trả lời cũ nhưng không xoá token đã tốn", async () => {
    const chatId = await seedChat();
    await (await postChat(chatId, "fast")).text();
    await (
      await postChat(chatId, "fast", {
        truncateFromMessageId: "u1",
        messages: [{ id: "u2", role: "user", parts: [{ type: "text", text: "Câu đã sửa" }] }],
      })
    ).text();
    expect(await testDb.select().from(messages)).toHaveLength(2);
    expect(await rows()).toHaveLength(2);
  });

  it.each(["fast", "smart", "local", "local-code"])(
    "bậc %s: bấm Dừng thì model bị ngắt, chữ đã hiện vẫn lưu, token ghi là ước tính",
    async (tier) => {
      state.ending = "hang";
      await stopAfterFirstText(await seedChat(), tier);

      await vi.waitFor(() => expect(state.aborted).toBe(true));
      await vi.waitFor(async () => {
        const [row] = await rows();
        expect(row).toMatchObject({ kind: "answer", estimated: true });
        expect(row.outputTokens).toBeGreaterThan(0);
        // Prompt hệ thống luôn đi kèm, nên phần đầu vào phải lớn hơn hẳn hai chữ "Xin chào".
        expect(row.inputTokens).toBeGreaterThan(100);
      });
      await vi.waitFor(async () => {
        const saved = (await testDb.select().from(messages)).find((m) => m.role === "assistant");
        expect(saved?.content).toBe("Xin chào bạn");
      });
      // Bấm Dừng không phải là hỏng: không ghi bảng lỗi, không nghi ngờ GPU.
      expect(await testDb.select().from(errorLog)).toHaveLength(0);
      expect(state.forgotAwake).toBe(0);
      expect(await rows()).toHaveLength(1);
    }
  );

  // Kết nối đứt sau khi đã có chữ: SDK chỉ làm vỡ luồng chứ không gọi `onError`,
  // nên trước đây bảng lỗi trống trơn và app vẫn tin GPU còn thức.
  it.each([
    ["local", "api/chat/local-model", 1],
    ["fast", "api/chat/stream", 0],
  ])(
    "bậc %s: đứt kết nối giữa câu thì giữ chữ, đếm token, ghi lỗi và báo người dùng",
    async (tier, context, forgotAwake) => {
      state.ending = "die";
      const body = await (await postChat(await seedChat(), tier)).text();

      expect(body).toContain("Xin chào bạn");
      expect(body).toContain('"type":"error"');
      expect(await rows()).toMatchObject([{ estimated: true }]);
      const saved = (await testDb.select().from(messages)).find((m) => m.role === "assistant");
      expect(saved?.content).toBe("Xin chào bạn");
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect((await testDb.select().from(errorLog)).map((e) => e.context)).toEqual([context]);
      // GPU: lượt sau phải hỏi lại xem nó còn sống không.
      expect(state.forgotAwake).toBe(forgotAwake);
      // Đứt mạng không phải là model hỏng: không được cấm model.
      expect(await testDb.select().from(modelCooldowns)).toHaveLength(0);
    }
  );

  // SDK gọi `onError` lần hai với chính câu thông báo vừa gửi cho người dùng.
  it("Gemini hết lượt: nghỉ model, không để lại dòng nào trong bảng lỗi, không đếm token", async () => {
    state.ending = "quota";
    const body = await (await postChat(await seedChat(), "fast")).text();
    expect(body).toContain("MODEL_EXHAUSTED");
    expect(await testDb.select().from(modelCooldowns)).toHaveLength(1);
    expect(await rows()).toHaveLength(0);
    // `logError` của lần gọi thứ hai không được chờ ở đâu cả.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await testDb.select().from(errorLog)).toHaveLength(0);
  });

  it("ghi token hỏng thì câu trả lời vẫn nguyên vẹn, và lỗi có trong bảng lỗi", async () => {
    await testDb.execute(sql`ALTER TABLE token_usage RENAME TO token_usage_an`);
    try {
      const body = await (await postChat(await seedChat(), "fast")).text();
      expect(body).toContain("Xin chào bạn");
      expect(body).not.toContain('"type":"error"');
      const saved = (await testDb.select().from(messages)).find((m) => m.role === "assistant");
      expect(saved?.content).toBe("Xin chào bạn");
      expect((await testDb.select().from(errorLog)).map((e) => e.context)).toEqual(["token-usage"]);
    } finally {
      await testDb.execute(sql`ALTER TABLE token_usage_an RENAME TO token_usage`);
    }
  });
});
