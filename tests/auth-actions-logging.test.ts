import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { errorLog } from "@/db/schema";

/**
 * Hai server action của phần mật khẩu chạy KHI ĐÃ ĐĂNG NHẬP, nên chúng đáng
 * được ghi log — khác với login/signup vốn chạy lúc chưa có phiên và ai cũng
 * gọi được bằng curl.
 *
 * Chúng trả về `{ error }` cho những chuyện bình thường (mật khẩu sai, phiên
 * hết hạn) chứ không ném. Chỉ khi có gì đó thật sự hỏng — Supabase không dựng
 * được client, mạng chết giữa chừng — mới có ngoại lệ, và đó đúng là thứ cần
 * ghi lại.
 */

let clientImpl: () => unknown = () => ({});

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => clientImpl(),
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
// Đổi mật khẩu đọc IP để đếm lượt thử, xem `@/lib/auth-attempt-gate`.
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

beforeAll(async () => {
  await ensureTestSchema();
});

beforeEach(async () => {
  await resetTables();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await closeTestDb();
});

function actions() {
  return import("@/app/(auth)/actions");
}

async function rows() {
  return testDb.select().from(errorLog);
}

describe("đổi mật khẩu", () => {
  it("ghi lại khi có thứ gì đó thật sự hỏng, rồi ném tiếp", async () => {
    clientImpl = () => {
      throw new Error("không dựng được Supabase client");
    };

    await expect((await actions()).changePassword("cu", "moimoi")).rejects.toThrow();

    const [row] = await rows();
    expect(row.context).toBe("auth/đổi mật khẩu");
  });

  it("KHÔNG ghi gì khi chỉ là mật khẩu hiện tại sai", async () => {
    // Gõ sai mật khẩu là chuyện bình thường của người dùng, không phải app
    // hỏng. Ghi lại thì bảng lỗi đầy những thứ không ai cần sửa.
    clientImpl = () => ({
      auth: {
        getUser: async () => ({ data: { user: { id: "u1", email: "a@b.c" } } }),
        signInWithPassword: async () => ({ error: { message: "Invalid login credentials" } }),
      },
    });

    const ket_qua = await (await actions()).changePassword("sai", "moimoi");

    expect(ket_qua).toHaveProperty("error");
    expect(await rows()).toHaveLength(0);
  });
});

describe("đăng xuất", () => {
  it("KHÔNG ghi hàng nào cho lần chuyển hướng bình thường", async () => {
    // `redirect` hoạt động bằng cách ném lỗi nội bộ của Next. Không phân biệt
    // thì mỗi lần đăng xuất thành công lại đẻ một hàng "lỗi".
    clientImpl = () => ({ auth: { signOut: async () => ({}) } });

    await expect((await actions()).logout()).rejects.toThrow();

    expect(await rows()).toHaveLength(0);
  });

  it("ghi lại khi đăng xuất thật sự hỏng", async () => {
    clientImpl = () => ({
      auth: {
        signOut: async () => {
          throw new Error("Supabase không trả lời");
        },
      },
    });

    await expect((await actions()).logout()).rejects.toThrow();

    const [row] = await rows();
    expect(row.context).toBe("auth/đăng xuất");
  });
});
