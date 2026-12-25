import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { chats, errorLog, messages } from "@/db/schema";
import { ChatNotFoundError, NotSignedInError } from "@/lib/action-errors";

/**
 * Lỗi ghi được thì mới sửa được — nhưng chỉ khi đường đi tới `logError` thật sự
 * tồn tại. File này canh đúng chỗ đó cho ba đường trả 500 và cho lần chuyển
 * hướng âm thầm của trang đoạn chat: mỗi bài đều làm request HỎNG THẬT rồi hỏi
 * database xem có hàng nào không.
 *
 * Không bài nào ở đây kiểm nội dung message hay stack: đó là việc của
 * error-log.test.ts. Ở đây chỉ hỏi một câu — lỗi có được ghi lại không, và có
 * đúng nhãn ngữ cảnh không.
 */

let currentUserId = "";
let authBroken = false;

// Ranh giới duy nhất bị giả lập, y hệt chat-route.test.ts: database thật, route
// thật, chỉ danh tính người gọi là dựng lên.
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => {
        if (authBroken) throw new Error("Supabase không trả lời");
        return { data: { user: { id: currentUserId } }, error: null };
      },
    },
  }),
}));

// Bản dựng PDF ném lỗi, phần còn lại của module giữ nguyên: `chat-document.tsx`
// import các thành phần thật từ chính module này, mock trọn gói sẽ làm hỏng nó
// trước khi route kịp chạy.
vi.mock("@react-pdf/renderer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@react-pdf/renderer")>()),
  renderToBuffer: () => {
    throw new Error("hết bộ nhớ khi dựng PDF");
  },
}));

vi.mock("@/lib/docx/chat-document", () => ({
  buildChatDocx: () => {
    throw new Error("hết bộ nhớ khi dựng Word");
  },
}));

// Trang đoạn chat chỉ dùng đúng một hàm từ module actions; thay nó để bắt được
// nhánh hỏng mà không phải làm cả database chết.
let getChatMessagesImpl: () => never = () => {
  throw new Error("chưa đặt");
};
vi.mock("@/app/chat/actions", () => ({
  getChatMessages: async () => getChatMessagesImpl(),
}));

const USER_A = "11111111-1111-1111-1111-111111111111";

beforeAll(async () => {
  await ensureTestSchema();
});

beforeEach(async () => {
  await resetTables();
  currentUserId = USER_A;
  authBroken = false;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterAll(async () => {
  vi.restoreAllMocks();
  await closeTestDb();
});

async function seedChatWithMessage() {
  const [chat] = await testDb
    .insert(chats)
    .values({ userId: USER_A, title: "Đoạn chat thử" })
    .returning();
  await testDb
    .insert(messages)
    .values({ id: "m1", chatId: chat.id, role: "user", content: "Xin chào" });
  return chat.id;
}

async function logged() {
  return testDb.select().from(errorLog);
}

describe("route /api/chat", () => {
  // Thân request hỏng KHÔNG còn là cách kích lỗi ở đây: đó là lỗi của bên gửi,
  // route trả 400 và không ghi gì (chat-route-bad-body.test.ts).
  it("ghi lại lỗi khi Supabase hỏng giữa chừng, và vẫn trả 500", async () => {
    authBroken = true;
    const { POST } = await import("@/app/api/chat/route");

    const res = await POST(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chatId: "c1", messages: [{ id: "u", role: "user", parts: [] }] }),
      })
    );

    expect(res.status).toBe(500);
    const rows = await logged();
    expect(rows).toHaveLength(1);
    expect(rows[0].context).toBe("api/chat");
  });
});

describe("route xuất tài liệu", () => {
  it("ghi lại lỗi khi dựng PDF hỏng, và vẫn trả 500", async () => {
    const chatId = await seedChatWithMessage();
    const { GET } = await import("@/app/api/chat/[chatId]/pdf/route");

    const res = await GET(new Request(`http://localhost/api/chat/${chatId}/pdf`), {
      params: Promise.resolve({ chatId }),
    });

    expect(res.status).toBe(500);
    const rows = await logged();
    expect(rows).toHaveLength(1);
    expect(rows[0].context).toBe("export/pdf");
  });

  it("ghi lại lỗi khi dựng Word hỏng, và vẫn trả 500", async () => {
    const chatId = await seedChatWithMessage();
    const { GET } = await import("@/app/api/chat/[chatId]/docx/route");

    const res = await GET(new Request(`http://localhost/api/chat/${chatId}/docx`), {
      params: Promise.resolve({ chatId }),
    });

    expect(res.status).toBe(500);
    const rows = await logged();
    expect(rows).toHaveLength(1);
    expect(rows[0].context).toBe("export/docx");
  });
});

describe("trang mở một đoạn chat", () => {
  it("ghi lại lỗi TRƯỚC khi âm thầm chuyển hướng về /chat", async () => {
    // Đường đi này là điểm mù kinh điển: getChatMessages hỏng thì người dùng
    // chỉ thấy mình bị đá về trang chủ, không có thông báo nào, và không có gì
    // trong log để lần ra. Trước đây khối catch ở đây trống trơn.
    getChatMessagesImpl = () => {
      throw new Error("database không trả lời");
    };
    const { default: ChatPage } = await import("@/app/chat/[chatId]/page");

    await expect(
      ChatPage({ params: Promise.resolve({ chatId: "bất-kỳ" }) })
    ).rejects.toThrow();

    const rows = await logged();
    expect(rows).toHaveLength(1);
    expect(rows[0].context).toBe("chat/mở đoạn chat");
  });
});

describe("trang mở một đoạn chat không có, hoặc của người khác", () => {
  it("KHÔNG ghi hàng nào, chỉ đưa về /chat", async () => {
    getChatMessagesImpl = () => {
      throw new ChatNotFoundError();
    };
    const { default: ChatPage } = await import("@/app/chat/[chatId]/page");

    const loi = await ChatPage({ params: Promise.resolve({ chatId: "abc" }) }).then(
      () => null,
      (error: unknown) => error as { digest?: string }
    );

    expect(loi?.digest).toContain(";/chat;");
    expect(await logged()).toHaveLength(0);
  });
});

describe("trang đoạn chat với khách chưa đăng nhập", () => {
  it("KHÔNG ghi hàng nào, chỉ đưa về trang đăng nhập", async () => {
    // Layout của /chat và trang này dựng song song, nên khi proxy đã được nới
    // ra (hỏng thì cho đi tiếp), một khách chưa đăng nhập vẫn chạy tới đây
    // trước khi layout kịp chuyển hướng. Ghi log ở đó là biến một chuyện bình
    // thường — phiên hết hạn — thành rác trong bảng lỗi, và ai cũng kích được.
    getChatMessagesImpl = () => {
      throw new NotSignedInError();
    };
    const { default: ChatPage } = await import("@/app/chat/[chatId]/page");

    const loi = await ChatPage({ params: Promise.resolve({ chatId: "abc" }) }).then(
      () => null,
      (error: unknown) => error as { digest?: string }
    );

    expect(loi?.digest).toContain("/login");
    expect(await logged()).toHaveLength(0);
  });
});

describe("lỗi ghi được thì phải ghi kèm ai gặp phải", () => {
  it("gắn userId vào hàng log của bản xuất PDF", async () => {
    // Không có cột này thì "một người báo lỗi" và "cả app hỏng" trông giống hệt
    // nhau trên bảng log.
    const chatId = await seedChatWithMessage();
    const { GET } = await import("@/app/api/chat/[chatId]/pdf/route");

    await GET(new Request(`http://localhost/api/chat/${chatId}/pdf`), {
      params: Promise.resolve({ chatId }),
    });

    const [row] = await logged();
    expect(row.userId).toBe(USER_A);
  });
});
