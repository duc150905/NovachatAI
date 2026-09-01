import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { chats, messages, sharedChats } from "@/db/schema";

/**
 * Ai đang "đăng nhập" trong lượt test hiện tại. Đổi biến này giữa các test chính
 * là cách chứng minh người này không đụng được dữ liệu người kia.
 */
let currentUserId = "";

// Supabase Auth là dịch vụ ngoài, cần mạng và một phiên đăng nhập thật. Đây là
// ranh giới DUY NHẤT bị giả lập: database thật, SQL thật, chỉ danh tính là dựng.
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: currentUserId } }, error: null }),
    },
  }),
}));

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";

/**
 * `messages.id` là khoá chính, nên hai đoạn chat trong CÙNG một test không được
 * dùng lại một id. Đếm theo từng test và đặt lại về 0 ở beforeEach: lần seed đầu
 * của mỗi test luôn ra m1/m2 (để các test một-đoạn-chat đọc cho dễ), lần thứ hai
 * ra m3/m4.
 */
let seedCount = 0;

async function seedConversation(userId: string) {
  const offset = seedCount * 2;
  seedCount += 1;

  const [chat] = await testDb
    .insert(chats)
    .values({ userId, title: "Bàn về Next.js" })
    .returning();
  await testDb.insert(messages).values([
    { id: `m${offset + 1}`, chatId: chat.id, role: "user", content: "Câu hỏi một" },
    {
      id: `m${offset + 2}`,
      chatId: chat.id,
      role: "assistant",
      content: "Trả lời một",
      feedback: "up",
    },
  ]);
  return chat.id;
}

beforeAll(async () => {
  await ensureTestSchema();
});
beforeEach(async () => {
  await resetTables();
  seedCount = 0;
});
afterAll(async () => {
  await closeTestDb();
});

describe("bảng shared_chats", () => {
  it("xoá đoạn chat gốc thì link chia sẻ biến mất theo", async () => {
    const [chat] = await testDb
      .insert(chats)
      .values({ userId: USER_A, title: "Đoạn chat thử" })
      .returning();

    const [share] = await testDb
      .insert(sharedChats)
      .values({
        userId: USER_A,
        chatId: chat.id,
        title: "Đoạn chat thử",
        messages: [
          {
            id: "m1",
            role: "user",
            content: "Xin chào",
            attachments: null,
            sources: null,
            searchEntryPoint: null,
            createdAt: new Date().toISOString(),
          },
        ],
      })
      .returning();

    expect(share.id).toBeTruthy();

    await testDb.delete(chats).where(eq(chats.id, chat.id));

    const rows = await testDb
      .select()
      .from(sharedChats)
      .where(eq(sharedChats.id, share.id));
    expect(rows).toHaveLength(0);
  });
});

describe("createSharedChat", () => {
  it("chép NGUỒN vào bản sao đông cứng", async () => {
    // `shared_chats.messages` là bản CHÉP chứ không phải view (xem AGENTS.md),
    // và phần chép liệt kê từng trường một CÓ CHỦ Ý để cột mới không tự rò ra
    // trang công khai. Mặt trái của chủ ý đó: cột mới cũng không tự đi theo,
    // nên phải thêm bằng tay — và phải có bài test canh, vì quên thì người xem
    // link thấy số liệu mà không có gì kiểm chứng.
    currentUserId = USER_A;
    const chatId = await seedConversation(USER_A);
    await testDb.insert(messages).values({
      id: "m-nguon",
      chatId,
      role: "assistant",
      content: "Giá vàng hôm nay là 145 triệu.",
      sources: [{ url: "https://g/x", title: "giavang.org" }],
    });

    const { createSharedChat } = await import("@/app/chat/share-actions");
    const shareId = await createSharedChat(chatId);

    const [row] = await testDb.select().from(sharedChats).where(eq(sharedChats.id, shareId));
    const coNguon = row.messages.find((m) => m.id === "m-nguon");
    expect(coNguon?.sources).toEqual([{ url: "https://g/x", title: "giavang.org" }]);
  });

  it("chép đúng tiêu đề và tin nhắn, theo đúng thứ tự", async () => {
    currentUserId = USER_A;
    const chatId = await seedConversation(USER_A);
    const { createSharedChat } = await import("@/app/chat/share-actions");

    const shareId = await createSharedChat(chatId);

    const [row] = await testDb
      .select()
      .from(sharedChats)
      .where(eq(sharedChats.id, shareId));
    expect(row.title).toBe("Bàn về Next.js");
    expect(row.messages.map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(row.messages[1].content).toBe("Trả lời một");
  });

  it("KHÔNG chép like/dislike ra bản công khai", async () => {
    currentUserId = USER_A;
    const chatId = await seedConversation(USER_A);
    const { createSharedChat } = await import("@/app/chat/share-actions");

    const shareId = await createSharedChat(chatId);

    const [row] = await testDb
      .select()
      .from(sharedChats)
      .where(eq(sharedChats.id, shareId));
    for (const message of row.messages) {
      expect(message).not.toHaveProperty("feedback");
      expect(message).not.toHaveProperty("feedbackReason");
    }
  });

  it("không chia sẻ được đoạn chat của người khác", async () => {
    currentUserId = USER_A;
    const chatId = await seedConversation(USER_A);
    const { createSharedChat } = await import("@/app/chat/share-actions");

    currentUserId = USER_B;
    await expect(createSharedChat(chatId)).rejects.toThrow();

    const rows = await testDb.select().from(sharedChats);
    expect(rows).toHaveLength(0);
  });

  it("sửa tin nhắn trong đoạn chat gốc KHÔNG làm đổi bản đã chia sẻ", async () => {
    currentUserId = USER_A;
    const chatId = await seedConversation(USER_A);
    const { createSharedChat } = await import("@/app/chat/share-actions");
    const shareId = await createSharedChat(chatId);

    // Đúng thứ api/chat/route.ts làm khi người dùng sửa một tin nhắn cũ:
    // xoá tin nhắn phía sau rồi ghi lại nội dung mới.
    await testDb.delete(messages).where(eq(messages.id, "m2"));
    await testDb
      .update(messages)
      .set({ content: "Câu hỏi đã sửa" })
      .where(eq(messages.id, "m1"));

    const [row] = await testDb
      .select()
      .from(sharedChats)
      .where(eq(sharedChats.id, shareId));
    expect(row.messages.map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(row.messages[0].content).toBe("Câu hỏi một");
  });

  it("bấm chia sẻ hai lần tạo ra hai link khác nhau", async () => {
    currentUserId = USER_A;
    const chatId = await seedConversation(USER_A);
    const { createSharedChat } = await import("@/app/chat/share-actions");

    const first = await createSharedChat(chatId);
    const second = await createSharedChat(chatId);

    expect(first).not.toBe(second);
    expect(await testDb.select().from(sharedChats)).toHaveLength(2);
  });
});

describe("getSharedChats", () => {
  it("chỉ trả link của chính mình", async () => {
    currentUserId = USER_A;
    const chatA = await seedConversation(USER_A);
    const { createSharedChat, getSharedChats } = await import("@/app/chat/share-actions");
    await createSharedChat(chatA);

    currentUserId = USER_B;
    const chatB = await seedConversation(USER_B);
    await createSharedChat(chatB);

    const mine = await getSharedChats();
    expect(mine).toHaveLength(1);
    expect(mine[0].title).toBe("Bàn về Next.js");

    currentUserId = USER_A;
    expect(await getSharedChats()).toHaveLength(1);
  });
});

describe("deleteSharedChat", () => {
  it("người khác KHÔNG xoá được link của mình", async () => {
    currentUserId = USER_A;
    const chatId = await seedConversation(USER_A);
    const { createSharedChat, deleteSharedChat } = await import("@/app/chat/share-actions");
    const shareId = await createSharedChat(chatId);

    currentUserId = USER_B;
    await deleteSharedChat(shareId);

    const rows = await testDb
      .select()
      .from(sharedChats)
      .where(eq(sharedChats.id, shareId));
    expect(rows).toHaveLength(1);
  });

  it("chủ sở hữu xoá được link của mình", async () => {
    currentUserId = USER_A;
    const chatId = await seedConversation(USER_A);
    const { createSharedChat, deleteSharedChat } = await import("@/app/chat/share-actions");
    const shareId = await createSharedChat(chatId);

    await deleteSharedChat(shareId);

    expect(await testDb.select().from(sharedChats)).toHaveLength(0);
  });
});

describe("deleteAllSharedChats", () => {
  it("chỉ xoá link của người gọi, không đụng của người khác", async () => {
    currentUserId = USER_A;
    const chatA = await seedConversation(USER_A);
    const { createSharedChat, deleteAllSharedChats } = await import("@/app/chat/share-actions");
    await createSharedChat(chatA);
    await createSharedChat(chatA);

    currentUserId = USER_B;
    const chatB = await seedConversation(USER_B);
    await createSharedChat(chatB);

    currentUserId = USER_A;
    await deleteAllSharedChats();

    const left = await testDb.select().from(sharedChats);
    expect(left).toHaveLength(1);
    expect(left[0].userId).toBe(USER_B);
  });
});
