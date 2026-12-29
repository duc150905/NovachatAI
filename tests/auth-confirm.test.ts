import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables } from "./helpers/db";
import { AUTH_ATTEMPTS_PER_IP } from "@/lib/auth-attempt-gate";

/**
 * Link trong email mang mã `token_hash`, mở ở trình duyệt nào cũng dùng được.
 * Kiểu cũ (`/auth/callback?code=`) cần cookie của trình duyệt đã yêu cầu, nên yêu
 * cầu trên máy tính rồi mở thư bằng điện thoại thì không đặt lại được mật khẩu.
 */

const verifyOtp = vi.hoisted(() => vi.fn());
const logError = vi.hoisted(() => vi.fn());
vi.mock("@/lib/error-log", () => ({ logError }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { verifyOtp } }) }));

async function openLink(query: string): Promise<URL> {
  const { GET } = await import("@/app/auth/confirm/route");
  const res = await GET(
    new Request(`http://localhost:3000/auth/confirm${query}`, {
      headers: { host: "localhost:3000", "x-forwarded-for": "1.2.3.4" },
    })
  );
  return new URL(res.headers.get("location")!);
}

beforeAll(ensureTestSchema);
beforeEach(async () => {
  await resetTables();
  logError.mockReset();
  verifyOtp.mockReset();
  verifyOtp.mockResolvedValue({ data: {}, error: null });
});
afterAll(closeTestDb);

describe("mở link trong email", () => {
  it("xác nhận đăng ký: kiểm mã rồi vào chat", async () => {
    const target = await openLink("?token_hash=abc&type=email");
    expect(verifyOtp).toHaveBeenCalledWith({ type: "email", token_hash: "abc" });
    expect(target.pathname + target.search).toBe("/chat?verified=signup");
  });

  it("đặt lại mật khẩu: kiểm mã rồi tới trang mật khẩu mới", async () => {
    const target = await openLink("?token_hash=abc&type=recovery");
    expect(verifyOtp).toHaveBeenCalledWith({ type: "recovery", token_hash: "abc" });
    expect(target.pathname + target.search).toBe("/reset-password?verified=recovery");
  });

  it("mã hết hạn thì về trang đăng nhập kèm lý do", async () => {
    verifyOtp.mockResolvedValue({ data: {}, error: { code: "otp_expired" } });
    const target = await openLink("?token_hash=abc&type=recovery");
    expect(target.pathname + target.search).toBe("/login?error=link");
    expect(logError).not.toHaveBeenCalled();
  });

  it("Supabase hỏng thì ghi lại: người dùng chỉ thấy link không dùng được", async () => {
    const error = { code: undefined, message: "fetch failed" };
    verifyOtp.mockResolvedValue({ data: {}, error });
    const target = await openLink("?token_hash=abc&type=recovery");
    expect(target.pathname + target.search).toBe("/login?error=link");
    expect(logError).toHaveBeenCalledWith("auth/confirm", error);
  });

  it.each(["", "?type=email", "?token_hash=abc", "?token_hash=abc&type=magiclink"])(
    "link thiếu hoặc sai loại (%j) thì không gọi Supabase",
    async (query) => {
      const target = await openLink(query);
      expect(target.pathname + target.search).toBe("/login?error=link");
      expect(verifyOtp).not.toHaveBeenCalled();
    }
  );

  it("mở quá nhiều lần từ một IP thì dừng trước khi gọi Supabase", async () => {
    for (let i = 0; i < AUTH_ATTEMPTS_PER_IP; i++) await openLink(`?token_hash=x${i}&type=email`);
    verifyOtp.mockClear();

    const target = await openLink("?token_hash=moi&type=email");

    expect(target.pathname + target.search).toBe("/login?error=too-many");
    expect(verifyOtp).not.toHaveBeenCalled();
  });
});
