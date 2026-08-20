import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

// Hàm middleware chạy trên mọi request để kiểm tra/làm mới session
export async function middleware(request: NextRequest) {
  return await updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Khớp với tất cả các đường dẫn yêu cầu ngoại trừ các đường dẫn bắt đầu bằng:
     * - _next/static (tệp tĩnh như CSS, JS)
     * - _next/image (tệp tối ưu hóa hình ảnh)
     * - favicon.ico (tệp favicon)
     * - Các tệp hình ảnh tĩnh (svg, png, jpg, jpeg, gif, webp)
     * - api/* — các route handler tự xác thực bằng supabase.auth.getUser().
     *   Để middleware chạy ở đây nghĩa là mỗi request chat phải chờ THÊM một
     *   vòng gọi mạng tới Supabase trước khi model được gọi, làm chậm rõ rệt
     *   thời gian bắt đầu trả lời. (`/auth/callback` không nằm dưới /api nên
     *   vẫn được middleware xử lý bình thường.)
     * - share/* — trang công khai, người xem KHÔNG có phiên đăng nhập. Để
     *   middleware chạy ở đây nghĩa là mỗi lượt xem phải chờ thêm một vòng gọi
     *   Supabase để kiểm một phiên vốn không tồn tại.
     */
    "/((?!api/|share/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
