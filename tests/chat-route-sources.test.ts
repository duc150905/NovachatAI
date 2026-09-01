import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import type { LanguageModelV3StreamPart } from "@ai-sdk/provider";
import { MockLanguageModelV3, simulateReadableStream } from "ai/test";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { chats, messages, modelCooldowns } from "@/db/schema";

/**
 * Đường đi trọn vẹn của một nguồn: model phát ra → luồng mang về → hàng trong
 * database.
 *
 * Bài test đắt nhất ở đây là bài canh `sendSources: true`. Cờ đó mặc định là
 * `false`, và thiếu nó thì model vẫn tra cứu, câu trả lời vẫn đúng và vẫn mới,
 * nhưng nguồn KHÔNG BAO GIỜ tới client — không lỗi, không cảnh báo, không gì
 * đỏ. Tính năng trông như đã xong trong khi phần kiểm chứng thì không tồn tại.
 *
 * Model bị thay bằng bản giả, nên bài test này không tốn một lượt gọi API nào.
 */

const USER = "11111111-1111-1111-1111-111111111111";

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: USER } }, error: null }) },
  }),
}));

/** Ghi lại xem route có gửi tool tìm kiếm lên hay không. */
let toolDaGui: string[] = [];

// Thay MỖI model, giữ nguyên phần `tools` THẬT của provider: tool
// provider-defined có hình dạng riêng mà SDK kiểm lúc chạy, và một bản giả tự
// bịa sẽ bị từ chối với "Unsupported tool type" — đúng lỗi đã vấp một lần.
vi.mock("@ai-sdk/google", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@ai-sdk/google")>();
  const google = () =>
    new MockLanguageModelV3({
      doStream: async ({ tools }) => {
        toolDaGui = (tools ?? []).map((t) => t.name);
        const chunks: LanguageModelV3StreamPart[] = [
          { type: "stream-start", warnings: [] },
          { type: "text-start", id: "0" },
          { type: "text-delta", id: "0", delta: "Giá vàng hôm nay là 145 triệu." },
          { type: "text-end", id: "0" },
          {
            type: "source",
            sourceType: "url",
            id: "s1",
            url: "https://vertexaisearch.cloud.google.com/x",
            title: "giavang.org",
          },
          {
            type: "finish",
            // `finishReason` của V3 là một OBJECT ({unified, raw}), không phải
            // chuỗi như các bản trước — đây là chỗ dễ chép nhầm từ ví dụ cũ.
            finishReason: { unified: "stop", raw: undefined },
            // Hình dạng usage của LanguageModelV3: mỗi loại token là một object
            // chứ không phải một con số. Route không đọc tới nó, nhưng kiểu
            // phải đúng thì tsc mới qua.
            usage: {
              inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
              outputTokens: { total: 1, text: 1, reasoning: 0 },
            },
          },
        ];
        return { stream: simulateReadableStream({ chunks }) };
      },
    });
  return { google: Object.assign(google, { tools: actual.google.tools }) };
});

beforeAll(async () => {
  await ensureTestSchema();
});

beforeEach(async () => {
  await resetTables();
  toolDaGui = [];
});

afterAll(async () => {
  await closeTestDb();
});

async function goiChat(tier: "fast" | "smart", cauHoi = "giá vàng hôm nay?") {
  // Tiêu đề KHÁC mặc định: tiêu đề mặc định sẽ kích hoạt phần đặt tên bằng AI,
  // tức thêm một lượt gọi model không liên quan gì tới bài test này.
  const [chat] = await testDb
    .insert(chats)
    .values({ userId: USER, title: "Đoạn chat thử" })
    .returning();

  const { POST } = await import("@/app/api/chat/route");
  const res = await POST(
    new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chatId: chat.id,
        tier,
        messages: [{ id: "u1", role: "user", parts: [{ type: "text", text: cauHoi }] }],
      }),
    })
  );

  // Đọc hết luồng: `onFinish` chỉ chạy khi luồng đóng lại. Giữ luôn phần thân
  // để kiểm những gì server báo xuống client.
  const than = await res.text();
  return { chatId: chat.id, than };
}

async function traLoiCua(chatId: string) {
  const rows = await testDb.select().from(messages).where(eq(messages.chatId, chatId));
  return rows.find((row) => row.role === "assistant");
}

describe("nguồn đi từ luồng xuống database", () => {
  it("lưu nguồn của lượt trả lời có tra cứu web", async () => {
    const { chatId } = await goiChat("smart");

    expect(await traLoiCua(chatId).then((r) => r?.sources)).toEqual([
      { url: "https://vertexaisearch.cloud.google.com/x", title: "giavang.org" },
    ]);
  });

  it("vẫn lưu đúng nội dung câu trả lời", async () => {
    const { chatId } = await goiChat("smart");

    expect((await traLoiCua(chatId))?.content).toContain("145 triệu");
  });
});

describe("tool tìm kiếm chỉ gửi cho model có hạn mức", () => {
  it("CÓ gửi ở bậc Thông minh, nơi mắt xích đầu là gemini-2.5-flash", async () => {
    await goiChat("smart");

    expect(toolDaGui).toContain("google_search");
  });

  it("KHÔNG gửi khi câu hỏi không cần tra cứu, dù bậc có model tra cứu được", async () => {
    // Đây là điều chủ dự án yêu cầu: hỏi "viết quicksort" thì đừng đụng tới
    // tool, và đừng tiêu một lượt trong 20 lượt/ngày của gemini-2.5-flash.
    await goiChat("smart", "Viết thuật toán quicksort bằng C++");

    expect(toolDaGui).toEqual([]);
  });

  it("KHÔNG gửi ngay cả khi chuỗi tụt xuống đúng model tra cứu được", async () => {
    // Ca này chỉ xảy ra khi hai model mới hơn đang bị cấm: chuỗi rơi xuống
    // gemini-2.5-flash cho một câu hỏi lập trình. Model ấy tra cứu được, nhưng
    // câu hỏi thì không cần — gắn tool vào là tiêu một lượt trong 20 lượt/ngày
    // để đổi lấy đúng không gì cả.
    const until = new Date(Date.now() + 60 * 60 * 1000);
    for (const id of ["gemini-3.6-flash", "gemini-3.5-flash"]) {
      await testDb.insert(modelCooldowns).values({ model: id, until, reason: "thử" });
    }

    await goiChat("smart", "Viết thuật toán quicksort bằng C++");

    expect(toolDaGui).toEqual([]);
  });

  it("báo xuống client rằng lượt này CÓ tra cứu", async () => {
    // Không có dòng này thì nhãn "Đang tìm kiếm trên web" không bao giờ hiện —
    // và bản trước đã phải đoán theo thời gian vì thiếu đúng tín hiệu này.
    const { than } = await goiChat("smart", "giá vàng hôm nay?");

    expect(than).toContain('"searching":true');
  });

  it("báo xuống client rằng lượt này KHÔNG tra cứu", async () => {
    const { than } = await goiChat("smart", "Viết thuật toán quicksort bằng C++");

    expect(than).toContain('"searching":false');
  });

  it("KHÔNG gửi ở bậc Nhanh — hai model Flash-Lite đều có 0 hạn mức", async () => {
    // Gửi tool cho chúng thì mọi lượt chat trả 429, và recordCooldown sẽ cấm
    // lần lượt cả chuỗi cho tới ALL_MODELS_EXHAUSTED.
    await goiChat("fast");

    expect(toolDaGui).toEqual([]);
  });
});
