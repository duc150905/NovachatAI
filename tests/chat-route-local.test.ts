import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { APICallError, type ModelMessage } from "ai";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { chats, messages, modelCooldowns, tokenUsage, usageCounters } from "@/db/schema";
import { DEFAULT_CHAT_TITLE } from "@/lib/chat-title";
import { MODEL_TIERS } from "@/lib/models";
import { parseRateLimited } from "@/lib/rate-limit-notice";

/**
 * Bậc "local" (Ollama) đi qua route khác ba chỗ so với Gemini: không đếm hạn
 * mức, không gửi ảnh/PDF thô, và không ghi cooldown khi hỏng. Bài này ghim cả ba.
 */

let currentUserId = "";

// GPU tự host: mặc định coi như đang thức. Từng bài đổi `wake.result` khi cần.
const wake = vi.hoisted(() => ({ result: { state: "ready" } as import("@/lib/model-wakeup").WakeResult }));
vi.mock("@/lib/model-wakeup", () => ({
  wakeModelServer: async () => wake.result,
  forgetAwake: () => {},
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: currentUserId } }, error: null }),
    },
  }),
}));

type StreamOptions = {
  onError?: (error: unknown) => string;
  messageMetadata?: (options: { part: { type: string } }) => unknown;
};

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

/** Bộ đếm của quỹ Gemini; bậc tự host có bộ đếm riêng mang chữ ":local:". */
async function googleCounters() {
  return (await testDb.select().from(usageCounters)).filter((row) => /:(fast|smart):/.test(row.key));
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
  wake.result = { state: "ready" };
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

  it("bậc local-code cũng không cộng vào bộ đếm Google, kể cả lượt đặt tiêu đề", async () => {
    const chatId = await seedChat(USER_A, DEFAULT_CHAT_TITLE);
    await postChat(chatId, "local-code", textOnly);
    expect(await googleCounters()).toHaveLength(0);
  });

  it("gửi dồn quá trần phút: 429 với đúng lý do, model không bị gọi", async () => {
    vi.stubEnv("RATE_LIMIT_LOCAL_USER_MINUTE", "0");
    const chatId = await seedChat(USER_A);
    const res = await postChat(chatId, "local", textOnly);
    vi.unstubAllEnvs();
    expect(res.status).toBe(429);
    expect(parseRateLimited(await res.text())).toMatchObject({
      tier: "local",
      blocked: { local: "user-minute" },
      gpuDown: false,
    });
    expect(captured.modelId).toBeNull();
  });

  it("hết token Nova trong ngày: 429, model không bị gọi, tin nhắn chưa bị ghi", async () => {
    await testDb
      .insert(tokenUsage)
      .values({ userId: USER_A, kind: "answer", model: "qwen3:14b", inputTokens: 0, outputTokens: 10_000 });
    const res = await postChat(await seedChat(USER_A), "local-code", textOnly);
    expect(res.status).toBe(429);
    expect(parseRateLimited(await res.text())).toMatchObject({
      tier: "local-code",
      blocked: { fast: null, local: "user-daily" },
    });
    expect(captured.modelId).toBeNull();
    expect(await testDb.select().from(messages)).toHaveLength(0);
  });

  // Đoạn chat còn tên mặc định nên lượt này kèm cả lượt đặt tiêu đề — thứ mà
  // ở bậc Gemini luôn cộng vào quỹ Nhanh.
  it("không cộng gì vào bộ đếm hạn mức Google, kể cả lượt đặt tiêu đề", async () => {
    const chatId = await seedChat(USER_A, DEFAULT_CHAT_TITLE);
    await postChat(chatId, "local", textOnly);
    expect(await googleCounters()).toHaveLength(0);
  });

  it("vẫn đếm như cũ ở bậc Gemini — đối chứng cho bài trên", async () => {
    const chatId = await seedChat(USER_A);
    await postChat(chatId, "fast", textOnly);
    expect((await testDb.select().from(usageCounters)).length).toBeGreaterThan(0);
  });

  const imageTurn = {
    id: "u-img",
    role: "user",
    parts: [
      { type: "text", text: "ảnh này là gì" },
      { type: "file", mediaType: "image/png", filename: "meo.png", url: "data:image/png;base64,AAAA" },
    ],
  };
  const reply = (id: string) => ({ id, role: "assistant", parts: [{ type: "text", text: "ok" }] });
  const ask = (id: string, text: string) => ({ id, role: "user", parts: [{ type: "text", text }] });

  function sentImages() {
    return (captured.modelMessages ?? []).flatMap((message) =>
      Array.isArray(message.content)
        ? message.content.filter(
            (part) => part.type === "image" || (part.type === "file" && part.mediaType.startsWith("image/"))
          )
        : []
    );
  }

  it.each(["local", "local-code"] as const)(
    "bậc %s: lượt có ảnh đi tới model nhìn ảnh, ảnh được giữ nguyên",
    async (tier) => {
      const chatId = await seedChat(USER_A);
      await postChat(chatId, tier, [imageTurn]);

      const vision = MODEL_TIERS[tier].visionModel!;
      expect(vision.acceptsImages).toBe(true);
      expect(captured.modelId).toBe(vision.id);
      expect(sentImages()).toHaveLength(1);
    }
  );

  // Nhãn dưới câu trả lời và cột `model` đọc từ metadata này. Ghi id của mắt
  // xích chữ trong khi model nhìn ảnh viết câu trả lời là nói sai với người dùng.
  it("metadata báo đúng model nhìn ảnh đã trả lời", async () => {
    const chatId = await seedChat(USER_A);
    await postChat(chatId, "local", [imageTurn]);
    const metadata = captured.streamOptions?.messageMetadata?.({ part: { type: "finish" } });
    expect(metadata).toMatchObject({ model: MODEL_TIERS.local.visionModel!.id });
  });

  it("câu hỏi tiếp theo về ảnh vừa gửi vẫn đi tới model nhìn ảnh", async () => {
    const chatId = await seedChat(USER_A);
    await postChat(chatId, "local", [imageTurn, reply("a1"), ask("u2", "còn góc phải?")]);
    expect(captured.modelId).toBe(MODEL_TIERS.local.visionModel!.id);
    expect(sentImages()).toHaveLength(1);
  });

  it("ảnh đã cũ thì quay về model chữ, ảnh thành ghi chú", async () => {
    const chatId = await seedChat(USER_A);
    await postChat(chatId, "local", [
      imageTurn,
      reply("a1"),
      ask("u2", "câu hai"),
      reply("a2"),
      ask("u3", "giải thích closure"),
    ]);
    expect(captured.modelId).toBe(MODEL_TIERS.local.chain[0].id);
    expect(sentImages()).toHaveLength(0);
    expect(JSON.stringify(captured.modelMessages)).toContain("meo.png");
  });

  it("lượt chỉ có chữ dùng model chữ", async () => {
    const chatId = await seedChat(USER_A);
    await postChat(chatId, "local", textOnly);
    expect(captured.modelId).toBe(MODEL_TIERS.local.chain[0].id);
  });

  it("lỗi từ Ollama KHÔNG ghi cooldown, kể cả 404 mà Gemini coi là model đã bị gỡ", async () => {
    const chatId = await seedChat(USER_A);
    await postChat(chatId, "local", textOnly);

    const message = captured.streamOptions?.onError?.(
      new APICallError({
        message: 'model "qwen3:14b" not found, try pulling it first',
        url: "http://localhost:11434/v1/chat/completions",
        requestBodyValues: {},
        statusCode: 404,
      })
    );

    expect(message).toContain(`${MODEL_TIERS.local.label} vừa gặp lỗi`);
    expect(message).not.toBe("MODEL_EXHAUSTED");
    expect(await testDb.select().from(modelCooldowns)).toHaveLength(0);
  });

  describe("GPU không dậy được", () => {
    beforeEach(() => {
      wake.result = { state: "unavailable", reason: "server trả HTTP 404" };
    });

    it.each(["local", "local-code"])("bậc %s chuyển sang Gemini và nhãn nói đúng model đã trả lời", async (tier) => {
      const chatId = await seedChat(USER_A);
      const res = await postChat(chatId, tier, textOnly);
      expect(res.status).toBe(200);
      expect(captured.provider).toMatch(/^google/);
      expect(captured.modelId).toBe(MODEL_TIERS.fast.chain[0].id);
      expect(captured.streamOptions?.messageMetadata?.({ part: { type: "finish" } })).toMatchObject({
        model: MODEL_TIERS.fast.chain[0].id,
      });
    });

    // Không đếm thì server GPU chết là mở một lối chat Gemini không giới hạn.
    it("lượt chuyển sang Gemini có tính vào hạn mức", async () => {
      const chatId = await seedChat(USER_A);
      await postChat(chatId, "local", textOnly);
      expect((await testDb.select().from(usageCounters)).length).toBeGreaterThan(0);
    });

    it("mức Nhanh cũng hết lượt: báo cho người dùng biết là Nova hỏng, không chỉ nói về Nhanh", async () => {
      vi.stubEnv("RATE_LIMIT_FAST_USER_DAILY", "0");
      const chatId = await seedChat(USER_A);
      const res = await postChat(chatId, "local-code", textOnly);
      vi.unstubAllEnvs();
      expect(res.status).toBe(429);
      expect(parseRateLimited(await res.text())).toMatchObject({
        tier: "local-code",
        blocked: { fast: "user-daily", smart: null },
        gpuDown: true,
      });
      expect(captured.modelId).toBeNull();
    });

    it("ảnh đi thẳng tới Gemini, không bị đổi sang model nhìn ảnh tự host", async () => {
      const chatId = await seedChat(USER_A);
      await postChat(chatId, "local", [imageTurn]);
      expect(captured.modelId).toBe(MODEL_TIERS.fast.chain[0].id);
      expect(sentImages()).toHaveLength(1);
    });

    it("bấm Dừng lúc chờ GPU: không gọi model nào, nhưng câu hỏi đã được lưu", async () => {
      wake.result = { state: "aborted" };
      const chatId = await seedChat(USER_A);
      await postChat(chatId, "local", textOnly);
      expect(captured.modelId).toBeNull();
      expect(await testDb.select().from(messages)).toHaveLength(1);
      expect(await googleCounters()).toHaveLength(0);
    });
  });
});
