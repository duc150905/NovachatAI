/**
 * Địa chỉ mà TRÌNH DUYỆT đã dùng để gọi tới server — và giới hạn của việc tin
 * vào nó.
 *
 * Vì sao không dùng `new URL(request.url).origin`: trong route handler, đó là
 * địa chỉ server tự nghĩ về mình, luôn là `localhost:3000` khi chạy dev. Mở app
 * trên điện thoại qua địa chỉ LAN thì callback đăng nhập trả về
 * `http://localhost:3000`, mà trên điện thoại `localhost` chính là cái điện
 * thoại đó: đăng nhập thành công nhưng màn hình báo "localhost đã từ chối kết
 * nối".
 *
 * Header `host` mới là thứ trình duyệt gửi lên. NHƯNG header thì do phía gọi
 * đặt, nên tin nó vô điều kiện ở bản deploy là mở một open redirect ngay trong
 * luồng xác thực: gửi một request kèm `Host: evil.com` là route đăng nhập
 * chuyển hướng sang đó. Cookie phiên vẫn gắn vào tên miền thật nên không mất
 * phiên, nhưng một trang auth chuyển hướng đi đâu cũng được là thứ không nên
 * mang lên production.
 *
 * Nên: DEV tin host (đó là mục đích), PRODUCTION chỉ nhận host nằm trong danh
 * sách cho phép, còn lại quay về địa chỉ công khai đã khai.
 *
 * Tách khỏi route thành hàm thuần để test được — cùng lý do với `chat-retry.ts`:
 * đây là chỗ một dòng sai không có biểu hiện gì cho tới lúc bị lợi dụng.
 */

export interface RequestOriginOptions {
  /** Header của request. Chỉ cần `get`, nên `Headers` thật hay đồ giả đều được. */
  headers: { get(name: string): string | null };
  /** `request.url` — dùng làm phương án cuối khi không có header nào. */
  requestUrl: string;
  /** Đang chạy bản production hay không. */
  isProduction: boolean;
  /** Địa chỉ công khai đã khai của site (xem `@/lib/site`). */
  siteUrl: string;
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

export function resolveRequestOrigin({
  headers,
  requestUrl,
  isProduction,
  siteUrl,
}: RequestOriginOptions): string {
  // Sau proxy (Vercel) thì host gốc nằm ở `x-forwarded-host`, nên ưu tiên nó.
  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  if (!host) return isProduction ? siteUrl : new URL(requestUrl).origin;

  // Không có `x-forwarded-proto` nghĩa là không đi qua proxy, tức dev thuần http.
  const proto = headers.get("x-forwarded-proto") ?? "http";
  const candidate = `${proto}://${host}`;

  // Dev: tin host, vì đó chính là mục đích — mở bằng địa chỉ LAN từ điện thoại.
  if (!isProduction) return candidate;

  // Production: chỉ nhận đúng tên miền của site, hoặc một domain của Vercel.
  // `*.vercel.app` được nhận để bản xem trước (preview deploy) không bị đá về
  // domain production — mỗi preview có một tên miền khác nhau, không khai trước
  // trong env được.
  const siteHost = hostOf(siteUrl);
  const trusted = host === siteHost || host.endsWith(".vercel.app");
  return trusted ? candidate : siteUrl;
}

/**
 * Đường dẫn nội bộ để tới sau khi đăng nhập; thứ gì trỏ ra ngoài thì về /chat.
 *
 * `next` nằm trên URL nên ai cũng sửa được, và nó được ghép thẳng sau origin:
 * `next=@evil.com` thành `https://site@evil.com`, tức là evil.com.
 *
 * Để `URL` phân giải rồi so origin, không tự dò chuỗi: trình duyệt coi `\` như
 * `/` và bỏ qua tab, xuống dòng, nên tự dò rất dễ sót.
 */
export function safeNextPath(next: string | null): string {
  const fallback = "/chat";
  if (!next?.startsWith("/")) return fallback;
  try {
    const base = "http://internal.invalid";
    const url = new URL(next, base);
    return url.origin === base ? url.pathname : fallback;
  } catch {
    return fallback;
  }
}
