import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/session";

/**
 * Chạy trước mọi request khớp `config.matcher` bên dưới, để kiểm và làm mới
 * phiên đăng nhập Supabase.
 *
 * Tên file và tên hàm là `proxy`, KHÔNG phải `middleware`: Next 16 khai tử quy
 * ước `middleware` và đổi tên thành `proxy` (v16.0.0). Cùng một tính năng, chỉ
 * khác tên — nhưng để tên cũ thì mỗi lần build in ra một dòng cảnh báo.
 *
 * Vì sao họ đổi: "middleware" hay bị nhầm với middleware của Express, vốn là
 * một mắt xích BÊN TRONG ứng dụng. Thứ này thì chạy ở ranh giới mạng phía
 * TRƯỚC ứng dụng, mặc định trên Edge Runtime, có thể nằm gần người dùng và
 * tách khỏi vùng máy chủ. "Proxy" mô tả đúng chỗ đứng đó.
 *
 * Hàm làm việc thật nằm ở `@/lib/supabase/session`. File đó KHÔNG phải quy ước
 * của Next — nó chỉ là một helper của dự án, Next không biết nó tồn tại. Tên cũ
 * của nó là `middleware.ts` (theo bố cục trong tài liệu `@supabase/ssr`), nhưng
 * để lại thì dự án còn đúng một file tên "middleware" mà lại không phải
 * middleware — chính chỗ đó gây nhầm. Đặt tên theo việc nó làm: làm mới phiên.
 *
 * Cũng KHÔNG đặt tên nó là `proxy.ts`: nó không phải proxy, và gọi vậy sẽ khiến
 * người sau tưởng dự án có hai proxy.
 */
export async function proxy(request: NextRequest) {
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
     *   Để proxy chạy ở đây nghĩa là mỗi request chat phải chờ THÊM một
     *   vòng gọi mạng tới Supabase trước khi model được gọi, làm chậm rõ rệt
     *   thời gian bắt đầu trả lời. (`/auth/callback` không nằm dưới /api nên
     *   vẫn được proxy xử lý bình thường.)
     * - share/* — trang công khai, người xem KHÔNG có phiên đăng nhập. Để
     *   proxy chạy ở đây nghĩa là mỗi lượt xem phải chờ thêm một vòng gọi
     *   Supabase để kiểm một phiên vốn không tồn tại.
     * - manifest.webmanifest, robots.txt, sitemap.xml — ba tệp do trình duyệt
     *   và bot tải về, không bao giờ kèm phiên đăng nhập. Cùng lý do với
     *   share/*: để proxy chạy ở đây thì mỗi lượt bot ghé qua lại tốn một
     *   vòng gọi Supabase để kiểm một phiên không tồn tại.
     */
    "/((?!api/|share/|_next/static|_next/image|favicon.ico|manifest.webmanifest|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
