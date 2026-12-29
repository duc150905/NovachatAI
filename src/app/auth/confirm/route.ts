import { NextResponse } from "next/server";
import { consumeAuthAttempt } from "@/lib/auth-attempt-gate";
import { clientIp } from "@/lib/client-ip";
import type { LoginLinkError } from "@/lib/auth-errors";
import { logError } from "@/lib/error-log";
import { resolveRequestOrigin } from "@/lib/request-origin";
import { SITE_URL } from "@/lib/site";
import { createClient } from "@/lib/supabase/server";

/**
 * Link trong email xác nhận đăng ký và email đặt lại mật khẩu.
 *
 * Khác `/auth/callback`: ở đó Supabase đưa một `code`, và chỉ trình duyệt đã bấm
 * nút mới đổi được, vì nửa còn lại nằm trong cookie của nó (PKCE). Hợp với Google,
 * nơi đi và về cùng một trình duyệt. Email thì không: yêu cầu trên máy tính, mở
 * thư bằng điện thoại là chuyện thường. `token_hash` tự nó đủ để kiểm, nên mở ở
 * đâu cũng được.
 *
 * Link này do mẫu email trong Supabase dashboard tạo ra, không phải do code. Nội
 * dung mẫu nằm ở `docs/deploy-lan-dau.md`, mục 4.
 */

// Nơi đến suy từ loại link, không nhận từ URL: URL thì ai cũng sửa được.
const DESTINATIONS = {
  email: "/chat?verified=signup",
  recovery: "/reset-password?verified=recovery",
} as const;

function isLinkType(type: string | null): type is keyof typeof DESTINATIONS {
  return type === "email" || type === "recovery";
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const origin = resolveRequestOrigin({
    headers: request.headers,
    requestUrl: request.url,
    isProduction: process.env.NODE_ENV === "production",
    siteUrl: SITE_URL,
  });
  const backToLogin = (reason: LoginLinkError) =>
    NextResponse.redirect(`${origin}/login?error=${reason}`);

  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type");
  if (!tokenHash || !isLinkType(type)) return backToLogin("link");

  // Lời gọi dưới đây xuất phát từ máy chủ, nên Supabase đếm nó vào rổ chung của
  // cả app. Không có trần theo IP thì một người gửi dồn là khoá link của mọi người.
  const attempt = await consumeAuthAttempt({ ip: clientIp(request.headers), email: null });
  if (!attempt.allowed) return backToLogin("too-many");

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
  if (error) {
    // Hết hạn hoặc đã dùng là chuyện thường. Lỗi khác là Supabase hoặc app hỏng.
    if (error.code !== "otp_expired") await logError("auth/confirm", error);
    return backToLogin("link");
  }

  return NextResponse.redirect(`${origin}${DESTINATIONS[type]}`);
}
