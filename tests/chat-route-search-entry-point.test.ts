import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import type { LanguageModelV3StreamPart } from "@ai-sdk/provider";
import { MockLanguageModelV3, simulateReadableStream } from "ai/test";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { chats, messages } from "@/db/schema";

/**
 * Đường đi trọn vẹn của khối gợi ý tìm kiếm: model phát ra trong
 * `providerMetadata` → route đọc ra → hàng trong database.
 *
 * Khối này KHÔNG đi theo đường của nguồn. Nguồn tới client dưới dạng các part
 * `source-url` nhờ `sendSources: true`; còn khối gợi ý chỉ nằm trong
 * `providerMetadata` của kết quả `streamText`, nên phải đọc bằng một đường
 * riêng. Hai bài dưới đây canh đúng chỗ đó.
 *
 * Model bị thay bằng bản giả, nên bài test này không tốn một lượt gọi API nào.
 */

const USER = "11111111-1111-1111-1111-111111111111";
const HTML_GOI_Y =
  '<style>.container{display:flex}</style><div class="container"><a href="https://google.com/search?q=gi%C3%A1+v%C3%A0ng">giá vàng hôm nay</a></div>';

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: USER } }, error: null }) },
  }),
}));

/** Lượt sau có kèm gợi ý tìm kiếm hay không — đổi được giữa các bài. */
let coGoiY = true;

vi.mock("@ai-sdk/google", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@ai-sdk/google")>();
  const google = () =>
    new MockLanguageModelV3({
      doStream: async () => {
        const chunks: LanguageModelV3StreamPart[] = [
          { type: "stream-start", warnings: [] },
          { type: "text-start", id: "0" },
          { type: "text-delta", id: "0", delta: "Giá vàng hôm nay là 145 triệu." },
          { type: "text-end", id: "0" },
          {
            type: "finish",
            finishReason: { unified: "stop", raw: undefined },
            usage: {
              inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
              outputTokens: { total: 1, text: 1, reasoning: 0 },
            },
            // Đây là chỗ Google thật sự gắn khối gợi ý vào.
            providerMetadata: coGoiY
              ? {
                  google: {
                    groundingMetadata: {
                      searchEntryPoint: { renderedContent: HTML_GOI_Y },
                    },
                  },
                }
              : { google: {} },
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
  coGoiY = true;
});

afterAll(async () => {
  await closeTestDb();
});

/** Như `goiChat` nhưng trả về cả phần thân luồng đã gửi xuống client. */
async function goiChatVaDocLuong() {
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
        tier: "smart",
        messages: [{ id: "u1", role: "user", parts: [{ type: "text", text: "giá vàng?" }] }],
      }),
    })
  );

  return res.text();
}

async function goiChat() {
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
        tier: "smart",
        messages: [{ id: "u1", role: "user", parts: [{ type: "text", text: "giá vàng?" }] }],
      }),
    })
  );

  // Đọc hết luồng: `onFinish` chỉ chạy khi luồng đóng lại.
  await res.text();
  return chat.id;
}

async function traLoiCua(chatId: string) {
  const rows = await testDb.select().from(messages).where(eq(messages.chatId, chatId));
  return rows.find((row) => row.role === "assistant");
}

describe("khối gợi ý tìm kiếm đi từ luồng xuống database", () => {
  it("lưu nguyên bản HTML mà Google gửi về", async () => {
    const chatId = await goiChat();

    expect((await traLoiCua(chatId))?.searchEntryPoint).toBe(HTML_GOI_Y);
  });

  it("lượt không tra web thì cột là NULL, không phải chuỗi rỗng", async () => {
    coGoiY = false;

    const chatId = await goiChat();

    expect((await traLoiCua(chatId))?.searchEntryPoint).toBeNull();
  });

  it("gửi luôn xuống client trong CÙNG lượt, không đợi tải lại trang", async () => {
    // Lưu xuống database thôi là chưa đủ: đúng lúc người dùng đọc câu trả lời
    // vừa hiện ra là lúc khối gợi ý phải có mặt. Nếu nó chỉ xuất hiện sau khi
    // tải lại trang thì ở khoảnh khắc quan trọng nhất nó vắng mặt.
    const luong = await goiChatVaDocLuong();

    expect(luong).toContain("searchEntryPoint");
    expect(luong).toContain("giá vàng hôm nay");
  });

  it("vẫn lưu đúng nội dung câu trả lời", async () => {
    const chatId = await goiChat();

    expect((await traLoiCua(chatId))?.content).toContain("145 triệu");
  });
});
