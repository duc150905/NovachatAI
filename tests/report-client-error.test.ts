import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { errorLog } from "@/db/schema";

/**
 * Lỗi phía trình duyệt không tự đi được vào database — client không có kết nối
 * và không được phép có. Nó phải đi qua một server action, và server action đó
 * là một cửa MỞ RA INTERNET, nên file này canh cả hai mặt: nó có ghi được lỗi
 * thật không, và nó có từ chối những gì phải từ chối không.
 */

let currentUser: { id: string } | null = null;

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: currentUser }, error: null }),
    },
  }),
}));

const USER_A = "11111111-1111-1111-1111-111111111111";

beforeAll(async () => {
  await ensureTestSchema();
});

beforeEach(async () => {
  await resetTables();
  currentUser = { id: USER_A };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterAll(async () => {
  vi.restoreAllMocks();
  await closeTestDb();
});

async function report(...args: Parameters<typeof import("@/app/actions").reportClientError>) {
  const { reportClientError } = await import("@/app/actions");
  return reportClientError(...args);
}

async function rows() {
  return testDb.select().from(errorLog);
}

describe("reportClientError", () => {
  it("ghi lỗi của trình duyệt kèm người đang đăng nhập", async () => {
    await report({
      context: "thanh bên",
      message: "useRef is not defined",
      stack: "ReferenceError: useRef is not defined\n    at ChatSidebar",
    });

    const [row] = await rows();
    expect(row.message).toContain("useRef is not defined");
    expect(row.stack).toContain("ChatSidebar");
    expect(row.userId).toBe(USER_A);
  });

  it("luôn đóng dấu client/ vào nhãn ngữ cảnh", async () => {
    // Nhãn đến từ trình duyệt, tức là từ thứ người lạ sửa được. Không đóng dấu
    // thì một request tự ghép tay có thể rải hàng mang nhãn "api/chat" và bảng
    // log không còn phân biệt nổi lỗi máy chủ thật với lỗi bịa.
    await report({ context: "api/chat", message: "bịa" });

    const [row] = await rows();
    expect(row.context).toBe("client/api/chat");
  });

  it("cắt nhãn ngữ cảnh dài và bỏ xuống dòng trong đó", async () => {
    // Nhãn này hiện thành một cột trên trang xem lỗi. Client gửi được chuỗi dài
    // tuỳ ý kèm xuống dòng, đủ để làm bảng không đọc nổi.
    await report({ context: "a".repeat(200) + "\nxuống dòng", message: "hỏng" });

    const [row] = await rows();
    expect(row.context.length).toBeLessThanOrEqual(64);
    expect(row.context).not.toContain("\n");
  });

  it("giữ lại chi tiết kèm theo, ví dụ digest của Next", async () => {
    // Ở production Next CẮT `message` trước khi gửi xuống trình duyệt và chỉ
    // để lại `digest`. Mất digest nghĩa là hàng log của ranh giới lỗi không
    // còn nối được với lỗi máy chủ đã sinh ra nó — tức là gần như vô dụng.
    await report({ context: "ranh giới lỗi", message: "Server error", detail: "digest=1a2b3c" });

    const [row] = await rows();
    expect(row.message).toContain("digest=1a2b3c");
  });

  it("không ghi gì khi chưa đăng nhập", async () => {
    // Cửa này mở ra internet. Cho người chưa đăng nhập ghi nghĩa là ai cũng bơm
    // được rác vào bảng log cho tới khi nó vô dụng.
    currentUser = null;

    await report({ context: "thanh bên", message: "spam" });

    expect(await rows()).toHaveLength(0);
  });

  it("không ném khi chưa đăng nhập, vì chỗ gọi đang nằm trong catch", async () => {
    currentUser = null;

    await expect(report({ context: "thanh bên", message: "spam" })).resolves.toBeUndefined();
  });

  it("bỏ qua báo cáo rỗng thay vì ghi một hàng không nói lên gì", async () => {
    await report({ context: "thanh bên", message: "   " });

    expect(await rows()).toHaveLength(0);
  });
});
