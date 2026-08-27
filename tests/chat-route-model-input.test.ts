import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { chats, userSettings } from "@/db/schema";
import { BASE_SYSTEM_PROMPT } from "@/lib/system-prompt";
import type { ModelMessage, UIMessage } from "ai";

/**
 * Route CÓ THẬT SỰ cắt lịch sử trước khi gửi lên model không — và có giữ
 * nguyên bản đầy đủ cho màn hình người dùng không.
 *
 * `history-window.test.ts` đã chứng minh hàm cắt chạy đúng. Nó KHÔNG chứng
 * minh route gọi tới hàm đó, và cũng không chặn được lỗi ngược lại: ai đó đưa
 * luôn mảng đã cắt vào `originalMessages` cho gọn. Lỗi đó không làm đỏ bài test
 * nào, không sai kiểu, và triệu chứng của nó là tin nhắn cũ biến mất khỏi giao
 * diện giữa lúc đang trò chuyện — rất xa chỗ gây ra.
 */

let currentUserId = "";

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: currentUserId } }, error: null }),
    },
  }),
}));

/** Những gì route đưa cho AI SDK, bắt lại tại ranh giới. */
const captured: {
  modelMessages: ModelMessage[] | null;
  originalMessages: UIMessage[] | undefined;
  system: string | undefined;
} = { modelMessages: null, originalMessages: undefined, system: undefined };

/**
 * Giả lập ĐÚNG hai hàm chạm mạng, giữ nguyên phần còn lại của `ai` qua
 * `importOriginal` — `convertToModelMessages` và `isFileUIPart` phải là hàng
 * thật, vì chính kết quả của chúng là thứ bài test này đọc.
 */
vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>();
  return {
    ...actual,
    streamText: (options: { messages: ModelMessage[]; system?: string }) => {
      captured.modelMessages = options.messages;
      captured.system = options.system;
      return {
        consumeStream: () => {},
        toUIMessageStream: (streamOptions: { originalMessages?: UIMessage[] }) => {
          captured.originalMessages = streamOptions.originalMessages;
          return new ReadableStream({ start: (controller) => controller.close() });
        },
      };
    },
    createUIMessageStreamResponse: () => new Response("ok"),
  };
});

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";

/** Data URL base64 có đúng `bytes` byte gốc — xem history-window.test.ts. */
function dataUrl(bytes: number): string {
  return `data:image/png;base64,${"A".repeat((bytes * 4) / 3)}`;
}

function countFileParts(messages: ModelMessage[]): number {
  return messages.reduce((total, message) => {
    if (!Array.isArray(message.content)) return total;
    return total + message.content.filter((part) => part.type === "file").length;
  }, 0);
}

async function seedChat(userId: string) {
  const [chat] = await testDb
    .insert(chats)
    .values({ userId, title: "Đoạn chat thử" })
    .returning();
  return chat.id;
}

async function postChat(chatId: string, messages: unknown[]) {
  const { POST } = await import("@/app/api/chat/route");
  return POST(
    new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages, chatId }),
    })
  );
}

beforeAll(async () => {
  await ensureTestSchema();
});
beforeEach(async () => {
  await resetTables();
  captured.modelMessages = null;
  captured.originalMessages = undefined;
  captured.system = undefined;
});
afterAll(async () => {
  await closeTestDb();
});

describe("POST /api/chat — cửa sổ lịch sử", () => {
  it("bỏ ảnh cũ vượt trần trước khi gửi lên model, nhưng KHÔNG bỏ ảnh vừa gửi", async () => {
    const chatId = await seedChat(USER_A);
    currentUserId = USER_A;

    // 5MB — một mình đã vượt trần 4MB của lịch sử, nên phải bị bỏ.
    const messages = [
      {
        id: "u0",
        role: "user",
        parts: [
          { type: "text", text: "ảnh này là gì" },
          { type: "file", mediaType: "image/png", url: dataUrl(5 * 1024 * 1024) },
        ],
      },
      { id: "a0", role: "assistant", parts: [{ type: "text", text: "một con mèo" }] },
      {
        id: "u1",
        role: "user",
        parts: [
          { type: "text", text: "còn ảnh này" },
          { type: "file", mediaType: "image/png", url: dataUrl(1024) },
        ],
      },
    ];

    const res = await postChat(chatId, messages);
    expect(res.status).toBe(200);

    // Đúng MỘT tệp đi lên model: của lượt vừa gửi. Ảnh 5MB của lượt cũ đã rụng.
    expect(countFileParts(captured.modelMessages!)).toBe(1);
  });

  /**
   * Nửa còn lại, và là nửa dễ hỏng hơn: bản gửi cho model bị cắt, bản gửi về
   * client thì KHÔNG. Hai đường phải tách nhau.
   */
  it("client vẫn nhận đủ toàn bộ lịch sử, không phải bản đã cắt", async () => {
    const chatId = await seedChat(USER_A);
    currentUserId = USER_A;

    // Dài hơn hẳn trần 30 tin nhắn, để bản cắt và bản đầy đủ chắc chắn khác nhau.
    const messages = Array.from({ length: 60 }, (_, i) => ({
      id: `m${i}`,
      role: i % 2 === 0 ? "user" : "assistant",
      parts: [{ type: "text", text: `tin nhắn ${i}` }],
    }));

    const res = await postChat(chatId, messages);
    expect(res.status).toBe(200);

    expect(captured.modelMessages!.length).toBeLessThanOrEqual(30);
    expect(captured.originalMessages).toHaveLength(60);
  });
});

describe("POST /api/chat — lời dặn riêng", () => {
  const sampleMessages = [
    { id: "u1", role: "user", parts: [{ type: "text", text: "Xin chào" }] },
  ];

  it("chưa đặt lời dặn thì system prompt đúng bằng bản gốc", async () => {
    const chatId = await seedChat(USER_A);
    currentUserId = USER_A;

    await postChat(chatId, sampleMessages);

    expect(captured.system).toBe(BASE_SYSTEM_PROMPT);
  });

  /**
   * `user_settings` là bảng RIÊNG, nối vào bằng LEFT JOIN trong chính truy vấn
   * kiểm quyền sở hữu. Bài test này là thứ duy nhất chứng minh mối nối đó tồn
   * tại — một lỗi ở điều kiện JOIN sẽ không sai kiểu và không làm đỏ gì khác,
   * nó chỉ lặng lẽ khiến lời dặn của mọi người không bao giờ có tác dụng.
   */
  it("đã đặt lời dặn thì nó tới được model, sau prompt gốc", async () => {
    const chatId = await seedChat(USER_A);
    currentUserId = USER_A;
    await testDb
      .insert(userSettings)
      .values({ userId: USER_A, customInstructions: "Luôn trả lời bằng tiếng Anh." });

    await postChat(chatId, sampleMessages);

    expect(captured.system).toContain(BASE_SYSTEM_PROMPT);
    expect(captured.system).toContain("Luôn trả lời bằng tiếng Anh.");
    expect(captured.system!.trimEnd().endsWith("Luôn trả lời bằng tiếng Anh.")).toBe(true);
  });

  /**
   * LEFT JOIN nối user_settings theo `chats.user_id`. Viết nhầm điều kiện đó
   * thành một phép nối rộng hơn sẽ khiến lời dặn của người này rò sang cuộc trò
   * chuyện của người kia — im lặng, và không ai phát hiện ra.
   */
  it("lời dặn của người khác KHÔNG rò sang", async () => {
    const chatId = await seedChat(USER_A);
    currentUserId = USER_A;
    await testDb
      .insert(userSettings)
      .values({ userId: USER_B, customInstructions: "BÍ MẬT CỦA NGƯỜI KHÁC" });

    await postChat(chatId, sampleMessages);

    expect(captured.system).toBe(BASE_SYSTEM_PROMPT);
    expect(captured.system).not.toContain("BÍ MẬT");
  });
});
