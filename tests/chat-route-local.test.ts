import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { APICallError, type ModelMessage } from "ai";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { chats, modelCooldowns, usageCounters } from "@/db/schema";
import { DEFAULT_CHAT_TITLE } from "@/lib/chat-title";
import { MODEL_TIERS } from "@/lib/models";

/**
 * Bậc "local" (Ollama) đi qua route khác ba chỗ so với Gemini: không đếm hạn
 * mức, không gửi ảnh/PDF thô, và không ghi cooldown khi hỏng. Bài này ghim cả ba.
 */

let currentUserId = "";

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: currentUserId } }, error: null }),
    },
  }),
}));

type StreamOptions = { onError?: (error: unknown) => string };

const captured: {
  provider: string | null;
  modelId: string | null;
  modelMessages: ModelMessage[] | null;
  streamOptions: StreamOptions | null;
} = { provider: null, modelId: null, modelMessages: null, streamOptions: null };

// Chỉ giả lập hai hàm chạm mạng; `convertToModelMessages` vẫn là hàng thật.
vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>();
  return {
    ...actual,
    streamText: (options: { model: { provider: string; modelId: string }; messages: ModelMessage[] }) => {
      captured.provider = options.model.provider;
      captured.modelId = options.model.modelId;
      captured.modelMessages = options.messages;
      return {
        consumeStream: () => {},
        toUIMessageStream: (streamOptions: StreamOptions) => {
          captured.streamOptions = streamOptions;
          return new ReadableStream({ start: (controller) => controller.close() });
        },
      };
    },
    createUIMessageStreamResponse: () => new Response("ok"),
  };
});

const USER_A = "11111111-1111-1111-1111-111111111111";

async function seedChat(userId: string, title = "Đoạn chat thử") {
  const [chat] = await testDb.insert(chats).values({ userId, title }).returning();
  return chat.id;
}

async function postChat(chatId: string, tier: string, messages: unknown[]) {
  const { POST } = await import("@/app/api/chat/route");
  return POST(
    new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages, chatId, tier }),
    })
  );
}

const textOnly = [{ id: "u1", role: "user", parts: [{ type: "text", text: "Xin chào" }] }];

beforeAll(async () => {
  await ensureTestSchema();
});
beforeEach(async () => {
  await resetTables();
  captured.provider = null;
  captured.modelId = null;
  captured.modelMessages = null;
  captured.streamOptions = null;
  currentUserId = USER_A;
});
afterAll(async () => {
  await closeTestDb();
});

describe("POST /api/chat — bậc local", () => {
  it.each(["local", "local-code"])("bậc %s gọi model qua provider Ollama, không phải Gemini", async (tier) => {
    const chatId = await seedChat(USER_A);
    const res = await postChat(chatId, tier, textOnly);
    expect(res.status).toBe(200);
    expect(captured.provider).toMatch(/^ollama/);
    expect(captured.modelId).toBe(MODEL_TIERS[tier as "local" | "local-code"].chain[0].id);
  });

  it("bậc local-code cũng không cộng vào bộ đếm, kể cả lượt đặt tiêu đề", async () => {
    const chatId = await seedChat(USER_A, DEFAULT_CHAT_TITLE);
    await postChat(chatId, "local-code", textOnly);
    expect(await testDb.select().from(usageCounters)).toHaveLength(0);
  });

  // Đoạn chat còn tên mặc định nên lượt này kèm cả lượt đặt tiêu đề — thứ mà
  // ở bậc Gemini luôn cộng vào quỹ Nhanh.
  it("không cộng gì vào bộ đếm hạn mức Google, kể cả lượt đặt tiêu đề", async () => {
    const chatId = await seedChat(USER_A, DEFAULT_CHAT_TITLE);
    await postChat(chatId, "local", textOnly);
    expect(await testDb.select().from(usageCounters)).toHaveLength(0);
  });

  it("vẫn đếm như cũ ở bậc Gemini — đối chứng cho bài trên", async () => {
    const chatId = await seedChat(USER_A);
    await postChat(chatId, "fast", textOnly);
    expect((await testDb.select().from(usageCounters)).length).toBeGreaterThan(0);
  });

  it("thay ảnh bằng dòng ghi chú trước khi gửi cho model chỉ đọc chữ", async () => {
    const chatId = await seedChat(USER_A);
    await postChat(chatId, "local", [
      {
        id: "u1",
        role: "user",
        parts: [
          { type: "text", text: "ảnh này là gì" },
          { type: "file", mediaType: "image/png", filename: "meo.png", url: "data:image/png;base64,AAAA" },
        ],
      },
    ]);

    const content = captured.modelMessages?.[0].content;
    expect(Array.isArray(content)).toBe(true);
    const parts = content as Exclude<ModelMessage["content"], string>;
    expect(parts.some((part) => part.type === "file" || part.type === "image")).toBe(false);
    expect(JSON.stringify(parts)).toContain("meo.png");
  });

  it("lỗi từ Ollama KHÔNG ghi cooldown, kể cả 404 mà Gemini coi là model đã bị gỡ", async () => {
    const chatId = await seedChat(USER_A);
    await postChat(chatId, "local", textOnly);

    const message = captured.streamOptions?.onError?.(
      new APICallError({
        message: 'model "qwen3:4b-instruct" not found, try pulling it first',
        url: "http://localhost:11434/v1/chat/completions",
        requestBodyValues: {},
        statusCode: 404,
      })
    );

    expect(message).toContain("model cục bộ");
    expect(message).not.toBe("MODEL_EXHAUSTED");
    expect(await testDb.select().from(modelCooldowns)).toHaveLength(0);
  });
});
