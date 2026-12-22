import { createHash } from "node:crypto";
import { tryConsume } from "./usage-counter";

/**
 * Trần số lần thử đăng nhập, đăng ký, gửi mail đặt lại và đổi mật khẩu.
 *
 * Supabase Auth cũng có trần, nhưng nó đếm theo IP của BÊN GỌI. Các thao tác
 * này chạy trong server action, nên bên gọi luôn là máy chủ: cả app chung một rổ,
 * và mặc định rổ đó chỉ có 30 lượt mỗi 5 phút. Một người gửi dồn là đủ để không
 * ai đăng nhập được nữa. Supabase có cách đếm theo IP thật (header
 * `sb-forwarded-for`), nhưng nó đòi khoá bí mật, thứ bỏ qua mọi RLS, mà `src/`
 * không được đọc loại khoá đó. Nên app tự đếm, theo IP thật của người dùng.
 *
 * Hai rổ, xét cả hai:
 * - Theo IP: chặn một máy thử dồn nhiều tài khoản.
 * - Theo email: chặn nhiều máy cùng dò một tài khoản. Cái giá là kẻ phá có thể
 *   khoá đăng nhập của một người trong tối đa một cửa sổ. Chấp nhận được: cửa sổ
 *   ngắn, và họ vẫn vào được bằng Google.
 *
 * Đếm mọi lượt thử chứ không chỉ lượt sai: đếm sau khi biết kết quả là "đọc rồi
 * mới ghi", và gửi dồn song song sẽ lọt qua đúng khe đó.
 */

export const AUTH_WINDOW_MINUTES = 15;
export const AUTH_ATTEMPTS_PER_IP = 20;
export const AUTH_ATTEMPTS_PER_EMAIL = 10;

export type AuthAttemptDecision = { allowed: true } | { allowed: false; retryAfterMinutes: number };

/**
 * Email đi vào khoá đếm dưới dạng băm: bảng đếm không cần biết ai đã thử, và kẻ
 * dò mật khẩu gõ vào đủ thứ email của người không dùng app.
 */
function emailHash(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex").slice(0, 32);
}

/**
 * Ghi một lượt thử. Hết lượt thì không ghi gì thêm và trả số phút phải đợi.
 *
 * IP không rõ thì gộp chung một rổ, như `anon-report-gate`.
 */
export async function consumeAuthAttempt(
  { ip, email }: { ip: string | null; email: string | null },
  now: Date = new Date()
): Promise<AuthAttemptDecision> {
  const windowMs = AUTH_WINDOW_MINUTES * 60_000;
  const window = Math.floor(now.getTime() / windowMs);
  const blocked: AuthAttemptDecision = {
    allowed: false,
    retryAfterMinutes: Math.max(1, Math.ceil(((window + 1) * windowMs - now.getTime()) / 60_000)),
  };

  if (!(await tryConsume(`auth:ip:${ip?.trim() || "khong-ro"}:${window}`, 1, AUTH_ATTEMPTS_PER_IP))) {
    return blocked;
  }
  if (email?.trim() && !(await tryConsume(`auth:email:${emailHash(email)}:${window}`, 1, AUTH_ATTEMPTS_PER_EMAIL))) {
    return blocked;
  }
  return { allowed: true };
}

export function authAttemptBlockedMessage(retryAfterMinutes: number): string {
  return `Bạn đã thử quá nhiều lần. Hãy đợi khoảng ${retryAfterMinutes} phút rồi thử lại.`;
}
