import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { chats, messages } from "@/db/schema";
import { MAX_FEEDBACK_REASON_LENGTH } from "@/lib/feedback";

/**
 * Ai đang "đăng nhập" trong lượt test hiện tại. Đổi biến này giữa các test chính
 * là cách chứng minh người này không đụng được dữ liệu người kia.
 */
let currentUserId = "";

// Supabase Auth là dịch vụ ngoài, cần mạng và một phiên đăng nhập thật — thứ
// không thể có trong test. Đây là RANH GIỚI DUY NHẤT bị giả lập: database là
// thật, câu SQL là thật, chỉ danh tính người gọi là dựng lên.
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: currentUserId } }, error: null }),
    },
  }),
}));

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";

async function seedChat(userId: string, messageId: string) {
  const [chat] = await testDb
    .insert(chats)
    .values({ userId, title: "Đoạn chat thử" })
    .returning();
  await testDb.insert(messages).values({
    id: messageId,
    chatId: chat.id,
    role: "assistant",
    content: "Câu trả lời của trợ lý",
  });
  return chat.id;
}

const readMessage = (id: string) =>
  testDb.select().from(messages).where(eq(messages.id, id)).limit(1);

beforeAll(async () => {
  await ensureTestSchema();
});
beforeEach(async () => {
  await resetTables();
});
afterAll(async () => {
  await closeTestDb();
});

describe("setMessageFeedback", () => {
  it("người khác KHÔNG đặt được phản hồi lên tin nhắn của mình", async () => {
    const { setMessageFeedback } = await import("@/app/chat/feedback-actions");
    await seedChat(USER_A, "msg-cua-a");

    currentUserId = USER_B;
    await expect(setMessageFeedback("msg-cua-a", "up")).rejects.toThrow();

    // Quan trọng hơn cả việc nó ném lỗi: hàng trong DB phải không đổi.
    const [row] = await readMessage("msg-cua-a");
    expect(row.feedback).toBeNull();
  });

  it("chủ sở hữu đặt được phản hồi", async () => {
    const { setMessageFeedback } = await import("@/app/chat/feedback-actions");
    await seedChat(USER_A, "msg-1");

    currentUserId = USER_A;
    await setMessageFeedback("msg-1", "up");

    const [row] = await readMessage("msg-1");
    expect(row.feedback).toBe("up");
  });

  it("chuyển từ không thích sang thích thì XOÁ lý do cũ", async () => {
    const { setMessageFeedback } = await import("@/app/chat/feedback-actions");
    await seedChat(USER_A, "msg-2");
    currentUserId = USER_A;

    await setMessageFeedback("msg-2", "down", "Không đúng sự thật");
    let [row] = await readMessage("msg-2");
    expect(row.feedbackReason).toBe("Không đúng sự thật");

    await setMessageFeedback("msg-2", "up");
    [row] = await readMessage("msg-2");
    // Để lại lý do cũ ở đây là để trong DB một câu giải thích mồ côi, không còn
    // gắn với đánh giá nào.
    expect(row.feedback).toBe("up");
    expect(row.feedbackReason).toBeNull();
  });

  it("bỏ dấu thì xoá cả hai cột", async () => {
    const { setMessageFeedback } = await import("@/app/chat/feedback-actions");
    await seedChat(USER_A, "msg-3");
    currentUserId = USER_A;

    await setMessageFeedback("msg-3", "down", "Khác");
    await setMessageFeedback("msg-3", null);

    const [row] = await readMessage("msg-3");
    expect(row.feedback).toBeNull();
    expect(row.feedbackReason).toBeNull();
  });

  it("từ chối giá trị lạ trước khi ghi", async () => {
    const { setMessageFeedback } = await import("@/app/chat/feedback-actions");
    await seedChat(USER_A, "msg-4");
    currentUserId = USER_A;

    // Server action là một HTTP endpoint: kiểu khai báo chỉ là lời hứa của
    // client TypeScript, không phải ràng buộc lúc chạy.
    await expect(
      setMessageFeedback("msg-4", "wat" as never)
    ).rejects.toThrow();

    const [row] = await readMessage("msg-4");
    expect(row.feedback).toBeNull();
  });

  it("cắt lý do quá dài xuống đúng trần dùng chung với ô nhập", async () => {
    const { setMessageFeedback } = await import("@/app/chat/feedback-actions");
    await seedChat(USER_A, "msg-5");
    currentUserId = USER_A;

    await setMessageFeedback("msg-5", "down", "x".repeat(MAX_FEEDBACK_REASON_LENGTH * 5));
    const [row] = await readMessage("msg-5");
    // Đọc hằng số chứ không gõ lại con số: ô nhập ở client giới hạn theo đúng
    // hằng số này, nên nếu ai đó đổi nó mà quên một bên, test phải đỏ chứ không
    // được im lặng đi theo.
    expect(row.feedbackReason).toHaveLength(MAX_FEEDBACK_REASON_LENGTH);
  });
});

describe("ràng buộc CHECK trong database", () => {
  it("chặn giá trị lạ kể cả khi ghi thẳng, không qua server action", async () => {
    await seedChat(USER_A, "msg-6");

    // Đây là lớp bảo vệ độc lập với code: nếu ai đó thêm một đường ghi mới mà
    // quên kiểm, database vẫn từ chối.
    await expect(
      testDb.update(messages).set({ feedback: "wat" as never }).where(eq(messages.id, "msg-6"))
    ).rejects.toThrow();
  });

  it("vẫn cho phép NULL, nghĩa là chưa bấm", async () => {
    await seedChat(USER_A, "msg-7");
    await expect(
      testDb.update(messages).set({ feedback: null }).where(eq(messages.id, "msg-7"))
    ).resolves.not.toThrow();
  });
});

describe("migration", () => {
  it("chạy được toàn bộ và dựng đúng các cột phản hồi", async () => {
    // Test này tồn tại vì thư mục migration là code chưa từng được test. Một
    // migration sinh ra SQL hỏng sẽ làm beforeAll đỏ ngay tại đây.
    const [chat] = await testDb.insert(chats).values({ userId: USER_A, title: "x" }).returning();
    expect(chat.id).toBeTruthy();
    const cols = await testDb.select().from(messages).where(and(eq(messages.chatId, chat.id)));
    expect(cols).toEqual([]);
  });
});
