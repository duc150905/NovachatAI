import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import type { LanguageModelV3StreamPart } from "@ai-sdk/provider";
import { MockLanguageModelV3, simulateReadableStream } from "ai/test";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { chats, messages } from "@/db/schema";
import { MODEL_TIERS, type ModelTier } from "@/lib/models";

/**
 * Đường đi trọn vẹn của một lượt có tìm web: câu hỏi → Tavily → model đọc →
 * luồng → hàng trong database.
 *
 * Bài đắt nhất ở đây là bài canh `sendSources: true`. Cờ đó mặc định là `false`,
 * và thiếu nó thì câu trả lời vẫn đúng nhưng nguồn KHÔNG BAO GIỜ tới client —
 * không lỗi, không cảnh báo.
 *
 * Cả model lẫn Tavily đều là bản giả: không tốn một lượt gọi nào.
 */

const USER = "11111111-1111-1111-1111-111111111111";

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: USER } }, error: null }) },
  }),
}));

vi.mock("@/lib/model-wakeup", () => ({
  wakeModelServer: async () => ({ state: "ready" }),
  forgetAwake: () => {},
}));

/** Thứ model nhận được trong lượt gọi cuối. */
let received: { prompt: string; tools: number } = { prompt: "", tools: 0 };

function fakeModel() {
  return new MockLanguageModelV3({
    doStream: async ({ prompt, tools }) => {
      received = { prompt: JSON.stringify(prompt), tools: tools?.length ?? 0 };
      const chunks: LanguageModelV3StreamPart[] = [
        { type: "stream-start", warnings: [] },
        { type: "text-start", id: "0" },
        { type: "text-delta", id: "0", delta: "Giá vàng hôm nay " },
        { type: "text-delta", id: "0", delta: "là 135 triệu." },
        { type: "text-end", id: "0" },
        {
          type: "finish",
          finishReason: { unified: "stop", raw: undefined },
          usage: {
            inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 1, text: 1, reasoning: 0 },
          },
        },
      ];
      return { stream: simulateReadableStream({ chunks }) };
    },
  });
}
vi.mock("@ai-sdk/google", () => ({ google: () => fakeModel() }));
vi.mock("@ai-sdk/openai-compatible", () => ({ createOpenAICompatible: () => () => fakeModel() }));

const tavily = vi.fn();

beforeAll(async () => {
  await ensureTestSchema();
});
beforeEach(async () => {
  await resetTables();
  received = { prompt: "", tools: 0 };
  tavily.mockReset();
  tavily.mockImplementation(async () =>
    Response.json({
      results: [{ url: "https://www.sjc.com.vn/gia", title: "Bảng giá", content: "SJC bán ra 135 triệu" }],
    })
  );
  vi.stubEnv("TAVILY_API_KEY", "tvly-khoa-gia");
  vi.stubGlobal("fetch", tavily);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(async () => {
  await closeTestDb();
});

const SEARCH_QUESTION = "giá vàng hôm nay?";
const CODE_QUESTION = "Viết thuật toán quicksort bằng C++";

async function chat(tier: ModelTier, question: string, extraParts: unknown[] = []) {
  // Tiêu đề KHÁC mặc định, để không kéo thêm lượt đặt tên bằng AI.
  const [row] = await testDb.insert(chats).values({ userId: USER, title: "Đoạn chat thử" }).returning();
  const { POST } = await import("@/app/api/chat/route");
  const res = await POST(
    new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chatId: row.id,
        tier,
        messages: [{ id: "u1", role: "user", parts: [{ type: "text", text: question }, ...extraParts] }],
      }),
    })
  );
  // Đọc hết luồng: `onFinish` chỉ chạy khi luồng đóng lại.
  const body = await res.text();
  const rows = await testDb.select().from(messages).where(eq(messages.chatId, row.id));
  return { body, user: rows.find((r) => r.role === "user"), answer: rows.find((r) => r.role === "assistant") };
}

describe("câu hỏi cần thông tin mới", () => {
  it.each(["fast", "smart", "local", "local-code"] as const)(
    "bậc %s: model đọc được kết quả, nguồn tới client và vào database",
    async (tier) => {
      const { body, answer } = await chat(tier, SEARCH_QUESTION);

      expect(received.prompt).toContain("SJC bán ra 135 triệu");
      expect(body).toContain('"type":"source-url"');
      expect(body).toContain('"searching":true');
      expect(answer?.content).toBe("Giá vàng hôm nay là 135 triệu.");
      expect(answer?.sources).toEqual([{ url: "https://www.sjc.com.vn/gia", title: "sjc.com.vn" }]);
    }
  );

  // Model code làm theo lệnh cài trong trang web, nên lượt có kết quả tìm web của
  // bậc này do model trò chuyện trả lời. Cột `model` phải nói đúng điều đó.
  it("bậc local-code: có kết quả web thì đổi model, câu hỏi code thì giữ model code", async () => {
    const web = await chat("local-code", SEARCH_QUESTION);
    expect(web.answer?.model).toBe(MODEL_TIERS.local.chain[0].id);

    const code = await chat("local-code", CODE_QUESTION);
    expect(code.answer?.model).toBe(MODEL_TIERS["local-code"].chain[0].id);
  });

  // Tool `google_search` trả 429 trên gói miễn phí, và 429 đó làm model bị cấm.
  it("không gắn tool nào vào lượt gọi", async () => {
    await chat("smart", SEARCH_QUESTION);
    expect(received.tools).toBe(0);
  });

  it("nguồn đi sau chữ đầu tiên và trước khi câu trả lời kết thúc", async () => {
    const { body } = await chat("fast", SEARCH_QUESTION);
    const source = body.indexOf('"type":"source-url"');
    expect(source).toBeGreaterThan(body.indexOf("Giá vàng hôm nay "));
    expect(source).toBeLessThan(body.indexOf("là 135 triệu."));
  });

  it("kết quả web không bị lưu vào tin nhắn của người dùng", async () => {
    const { user } = await chat("fast", SEARCH_QUESTION);
    expect(user?.content).toBe(SEARCH_QUESTION);
  });

  it("Tavily hỏng: vẫn trả lời, không có nguồn, và model được báo là không tra được", async () => {
    tavily.mockImplementation(async () => new Response("", { status: 432 }));
    const { body, answer } = await chat("fast", SEARCH_QUESTION);

    expect(answer?.content).toContain("135 triệu");
    expect(answer?.sources).toBeNull();
    expect(body).toContain('"searching":false');
    expect(received.prompt).toContain("KHÔNG tra cứu web được");
  });
});

describe("hết lượt tìm web trong ngày", () => {
  it("không gọi Tavily nữa nhưng vẫn trả lời, và model được dặn là không tra được", async () => {
    vi.stubEnv("RATE_LIMIT_WEB_USER_DAILY", "1");
    await chat("fast", SEARCH_QUESTION);
    tavily.mockClear();

    // Đổi bậc cũng không lách được: trần tính chung cho cả bốn bậc.
    const { body } = await chat("local", SEARCH_QUESTION);
    expect(tavily).not.toHaveBeenCalled();
    expect(body).toContain("135 triệu");
    expect(received.prompt).toContain("KHÔNG tra cứu web được");
  });

  it("câu cần tin mới tốn 2 credit của cả app, đúng số lượt gọi Tavily", async () => {
    vi.stubEnv("RATE_LIMIT_WEB_APP_DAILY", "3");
    await chat("fast", SEARCH_QUESTION);
    expect(tavily).toHaveBeenCalledTimes(2);
    await chat("fast", SEARCH_QUESTION);
    expect(tavily).toHaveBeenCalledTimes(2);
  });
});

describe("câu hỏi không cần tìm web", () => {
  it("không gọi Tavily và không nhắc tới tìm kiếm", async () => {
    const { body, answer } = await chat("smart", CODE_QUESTION);

    expect(tavily).not.toHaveBeenCalled();
    expect(received.prompt).not.toContain("ket_qua_tim_kiem");
    expect(body).toContain('"searching":false');
    expect(answer?.sources).toBeNull();
  });

  it("có tệp đính kèm thì câu hỏi là về tệp, không đi tìm web", async () => {
    await chat("fast", "giá hiện tại trong ảnh là bao nhiêu", [
      { type: "file", mediaType: "image/png", filename: "a.png", url: "data:image/png;base64,AAAA" },
    ]);
    expect(tavily).not.toHaveBeenCalled();
  });
});
