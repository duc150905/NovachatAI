import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { errorLog } from "@/db/schema";
import { ANON_REPORTS_PER_HOUR } from "@/lib/anon-report-gate";

/**
 * Lỗi phía trình duyệt không tự đi được vào database — client không có kết nối
 * và không được phép có. Nó phải đi qua một server action, và server action đó
 * là một cửa MỞ RA INTERNET, nên file này canh cả hai mặt: nó có ghi được lỗi
 * thật không, và nó có từ chối những gì phải từ chối không.
 */

let currentUser: { id: string } | null = null;

// IP giả cho phần trần theo IP. Header thật do Vercel đặt.
let forwardedFor: string | null = "1.2.3.4";
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (name: string) => (name === "x-forwarded-for" ? forwardedFor : null) }),
}));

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
  forwardedFor = "1.2.3.4";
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

  it("VẪN ghi cho người chưa đăng nhập, nhưng không gắn ai vào", async () => {
    // Đổi so với bản đầu, có chủ ý: trang chia sẻ công khai gần như luôn được
    // xem bởi người không có tài khoản, nên nếu bỏ qua họ thì trang đó hỏng là
    // hoàn toàn vô hình. Thứ giữ cho cửa này không thành chỗ bơm rác là TRẦN
    // THEO IP ở bài kế tiếp, không phải việc từ chối thẳng.
    currentUser = null;

    await report({ context: "trang chia sẻ", message: "hỏng khi dựng trang" });

    const [row] = await rows();
    expect(row.context).toBe("client/trang chia sẻ");
    expect(row.userId).toBeNull();
  });

  it("thôi ghi khi một IP ẩn danh vượt trần trong giờ đó", async () => {
    currentUser = null;

    for (let i = 0; i < ANON_REPORTS_PER_HOUR; i++) {
      await report({ context: "trang chia sẻ", message: `lỗi ${i}` });
    }
    await report({ context: "trang chia sẻ", message: "giọt tràn ly" });

    expect(await rows()).toHaveLength(ANON_REPORTS_PER_HOUR);
  });

  it("người ĐÃ đăng nhập không bị trần ẩn danh chạm tới", async () => {
    // Trần đó để chặn người lạ, không phải để bóp người dùng thật.
    currentUser = { id: USER_A };

    for (let i = 0; i < ANON_REPORTS_PER_HOUR + 3; i++) {
      await report({ context: "thanh bên", message: `lỗi ${i}` });
    }

    expect(await rows()).toHaveLength(ANON_REPORTS_PER_HOUR + 3);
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
