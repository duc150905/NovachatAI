import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

// Route GET này tiếp nhận callback từ Google OAuth, xác nhận email và link đặt lại mật khẩu
/**
 * Địa chỉ mà TRÌNH DUYỆT đã dùng để gọi tới đây.
 *
 * Không lấy từ `new URL(request.url).origin`: trong route handler, đó là địa
 * chỉ server tự nghĩ về mình — luôn là `localhost:3000` khi chạy dev. Mở app
 * trên điện thoại qua địa chỉ LAN thì callback trả về `http://localhost:3000`,
 * mà trên điện thoại `localhost` chính là cái điện thoại đó: đăng nhập xong
 * thành công nhưng màn hình báo "localhost đã từ chối kết nối".
 *
 * Header `host` mới là thứ trình duyệt gửi lên. Sau proxy (Vercel) thì bản gốc
 * nằm ở `x-forwarded-host`, nên ưu tiên nó trước.
 */
function getRequestOrigin(request: Request): string {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!host) return new URL(request.url).origin;
  // Không có x-forwarded-proto nghĩa là không qua proxy, tức là dev thuần http.
  const proto = request.headers.get("x-forwarded-proto") ?? "http";
  return `${proto}://${host}`;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const origin = getRequestOrigin(request);
  const code = searchParams.get("code");
  const type = searchParams.get("type") ?? "login";
  // Sau khi login thành công, chuyển hướng người dùng sang trang chat
  const next = searchParams.get("next") ?? "/chat";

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
