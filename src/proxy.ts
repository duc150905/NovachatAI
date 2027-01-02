import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/session";
import { logError } from "@/lib/error-log";
import { buildCsp } from "@/lib/csp";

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

/**
 * Gắn CSP cho trang, rồi làm mới phiên.
 *
 * Cùng một chuỗi đi hai nơi: vào header của REQUEST để Next đọc ra nonce và gắn vào
 * các thẻ script của nó, và vào header của RESPONSE để trình duyệt thi hành.
 */
export async function proxy(request: NextRequest) {
  const csp = buildCsp(Buffer.from(crypto.randomUUID()).toString("base64"), {
    isDev: process.env.NODE_ENV === "development",
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL!,
  });
  request.headers.set("Content-Security-Policy", csp);

  // Trang chia sẻ là công khai: không có phiên nào để kiểm, nên không bắt người xem
  // chờ một vòng gọi Supabase.
  const isPublicShare = request.nextUrl.pathname.startsWith("/share/");
  const response = isPublicShare ? NextResponse.next({ request }) : await refreshSession(request);
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

async function refreshSession(request: NextRequest): Promise<NextResponse> {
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

    // CHO REQUEST ĐI TIẾP, không ném.
    //
    // Ném tiếp nghĩa là Supabase Auth chết thì MỌI trang đều trắng, kể cả
    // trang công khai và trang đăng nhập — người dùng không còn đường nào vào.
    // Cho đi tiếp thì họ gặp màn hình đăng nhập, thứ tệ hơn nhiều nhưng vẫn
    // dùng được.
    //
    // Điều này CHỈ an toàn vì chốt chặn thật không nằm ở đây: layout của
    // /chat tự chuyển hướng khi không có người dùng, /chat/account tự chuyển
    // hướng, /chat/errors, /chat/tokens và /chat/feedback tự trả 404 cho người không phải
    // chủ app. Đã rà từng trang trước khi đổi. Thêm một trang mới dưới /chat
    // mà không có chốt riêng thì layout vẫn phủ — đừng bỏ chốt ở layout đi.
    return NextResponse.next({ request });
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
     * - manifest.webmanifest, robots.txt, sitemap.xml — ba tệp do trình duyệt
     *   và bot tải về, không bao giờ kèm phiên đăng nhập. Để proxy chạy ở đây
     *   thì mỗi lượt bot ghé qua lại tốn một vòng gọi Supabase để kiểm một
     *   phiên không tồn tại.
     */
    "/((?!api/|_next/static|_next/image|favicon.ico|manifest.webmanifest|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
