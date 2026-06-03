import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Route GET này sẽ tiếp nhận callback từ các dịch vụ đăng nhập như Google, GitHub, Apple
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  // Sau khi login thành công, chuyển hướng người dùng sang trang chat
  const next = searchParams.get("next") ?? "/chat";

  if (code) {
    const supabase = await createClient();
    // Đổi mã code lấy Session đăng nhập (Lưu cookies trên trình duyệt)
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(`${origin}${next}`);
    }
  }

  // Chuyển hướng về trang đăng nhập kèm thông báo lỗi nếu thất bại
  return NextResponse.redirect(`${origin}/login?error=Đăng nhập liên kết thất bại.`);
}
