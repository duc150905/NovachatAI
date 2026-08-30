import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/session";
import { logError } from "@/lib/error-log";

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
 * TRƯỚC ứng dụng, có thể nằm gần người dùng và tách khỏi vùng máy chủ.
 * "Proxy" mô tả đúng chỗ đứng đó.
 *
 * CHÚ THÍCH NÀY TỪNG GHI "mặc định trên Edge Runtime". Sai kể từ Next 16, và
 * cái sai đó tốn thật: nó là lý do khiến việc ghi lỗi ở đây bị coi là bất khả
 * thi (driver postgres không chạy trên Edge). Tài liệu đi kèm bản này nói
 * thẳng trong `node_modules/next/dist/docs/.../proxy.md`, mục "Runtime":
 * proxy MẶC ĐỊNH chạy trên Node.js runtime, và khai `runtime` ở đây còn bị
 * ném lỗi. Nhờ vậy `logError` — vốn cần TCP tới Postgres — dùng được.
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
/**
 * Khoảng cách tối thiểu giữa hai lần ghi log của proxy.
 *
 * Đây là chỗ DUY NHẤT trong dự án mà `logError` bị bóp lại, và lý do nằm ở chỗ
 * đứng của file này: nó chạy trước TỪNG lượt tải trang của TỪNG người, nên một
 * sự cố ở tầng này không lặp năm lần mà lặp vô hạn. Không có trần thì bảng đầy
 * trong vài phút — và tệ hơn, mỗi request còn phải chờ thêm một lệnh ghi
 * database đúng lúc database có thể chính là thứ đang hỏng.
 *
 * Một phút là đủ: hàng thứ hai không cho biết thêm gì về nguyên nhân, nó chỉ
 * cho biết sự cố vẫn đang tiếp diễn — và một phút một lần đã trả lời được điều
 * đó rồi.
 */
const PROXY_LOG_INTERVAL_MS = 60_000;

let lastLoggedAt = 0;

export async function proxy(request: NextRequest) {
  try {
    return await updateSession(request);
  } catch (error) {
    const now = Date.now();
    if (now - lastLoggedAt >= PROXY_LOG_INTERVAL_MS) {
      lastLoggedAt = now;
      await logError("proxy/làm mới phiên", error, {
        detail: `path=${request.nextUrl.pathname}`,
      });
    }

    // NÉM TIẾP. Nuốt ở đây nghĩa là phiên đăng nhập không được làm mới mà
    // request vẫn đi tiếp như thường — hỏng im lặng ở đúng tầng canh cửa.
    //
    // (Có một lựa chọn khác: bắt lỗi rồi cho request đi tiếp như người chưa
    // đăng nhập, để Supabase chết không kéo cả app xuống 500. Đó là một thay
    // đổi HÀNH VI ở tầng canh quyền, không phải việc của một commit về ghi
    // log, nên cố ý không làm ở đây.)
    throw error;
  }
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
