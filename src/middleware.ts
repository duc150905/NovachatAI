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
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
