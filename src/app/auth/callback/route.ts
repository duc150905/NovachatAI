import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { resolveRequestOrigin, safeNextPath } from "@/lib/request-origin";
import { SITE_URL } from "@/lib/site";

// Route GET này tiếp nhận callback từ Google OAuth, xác nhận email và link đặt lại mật khẩu
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  // Địa chỉ trình duyệt thật sự đã gọi tới, KHÔNG phải địa chỉ server tự nghĩ
  // về mình — xem @/lib/request-origin để biết vì sao và tin tới đâu.
  const origin = resolveRequestOrigin({
    headers: request.headers,
    requestUrl: request.url,
    isProduction: process.env.NODE_ENV === "production",
    siteUrl: SITE_URL,
  });
  const code = searchParams.get("code");
  const type = searchParams.get("type") ?? "login";
  // Sau khi login thành công, chuyển hướng người dùng sang trang chat
  const next = safeNextPath(searchParams.get("next"));

  if (code) {
    const cookieStore = await cookies();
    const response = NextResponse.redirect(`${origin}${next}?verified=${type}`);

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
          setAll(cookiesToSet) {
            try {
              cookiesToSet.forEach(({ name, value, options }) => {
                cookieStore.set(name, value, options);
                response.cookies.set(name, value, options);
              });
            } catch {
              // Bỏ qua: `cookieStore.set` ném lỗi khi được gọi từ ngữ cảnh chỉ
              // đọc. Cookie vẫn được gắn vào `response` ở dòng trên, nên phiên
              // đăng nhập không bị mất.
            }
          },
        },
      }
    );

    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return response;
    }
  }

  // Chuyển hướng về trang đăng nhập kèm thông báo lỗi nếu thất bại
  return NextResponse.redirect(`${origin}/login?error=Đăng nhập liên kết thất bại.`);
}
