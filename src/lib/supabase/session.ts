import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { missingSecondFactor } from "@/lib/two-factor";

const VERIFY_CODE_PATH = "/verify-code";

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          // Cookie trên `request` cố tình KHÔNG nhận options: đây chỉ là bản ghi
          // tạm để đoạn code phía dưới trong cùng request đọc lại được giá trị
          // mới. Options thật (maxAge, path, sameSite...) chỉ có ý nghĩa với thứ
          // gửi về trình duyệt, tức `supabaseResponse` bên dưới.
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({
            request,
          });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // QUAN TRỌNG: Không xóa đoạn code dưới đây!
  // Gọi getUser() giúp Supabase làm mới JWT session cookie nếu nó hết hạn.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // BẢO MẬT: Nếu chưa đăng nhập mà truy cập trang `/chat/*`, chuyển hướng về `/login`
  if (!user && request.nextUrl.pathname.startsWith("/chat")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  // BẢO MẬT: đã qua mật khẩu nhưng chưa nhập mã của lớp thứ hai. Cả trang đặt mật khẩu
  // mới cũng vậy: ai chiếm được hộp thư thì vẫn chưa có điện thoại.
  const { pathname } = request.nextUrl;
  if (
    user &&
    (["/", "/login", "/reset-password"].includes(pathname) || pathname.startsWith("/chat")) &&
    (await missingSecondFactor(supabase, user))
  ) {
    const url = request.nextUrl.clone();
    url.pathname = VERIFY_CODE_PATH;
    url.search = "";
    if (pathname !== "/" && pathname !== "/login") url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  // TIỆN ÍCH: Nếu đã đăng nhập mà truy cập trang `/login` hoặc trang chủ `/`,
  // chuyển hướng thẳng vào trang `/chat`
  if (
    user &&
    (request.nextUrl.pathname === "/login" || request.nextUrl.pathname === "/")
  ) {
    const url = request.nextUrl.clone();
    url.pathname = "/chat";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}
