import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  /**
   * Đóng gói để tự host bằng Docker (xem `Dockerfile`, `deploy/`).
   *
   * `next build` gom vào `.next/standalone` đúng những tệp mà server cần, kèm
   * một `server.js` tối giản, nên image không phải chở cả `node_modules` (vài
   * trăm MB công cụ build). Vercel bỏ qua tuỳ chọn này, nên nó không đổi gì ở đó.
   */
  output: "standalone",
  compress: false,
  turbopack: {
    root: path.resolve("."),
  },
  experimental: {
    /**
     * Giữ lại nội dung trang đã tải trong bộ nhớ đệm router phía client.
     *
     * Mặc định của Next cho trang ĐỘNG là 0 giây — không đệm gì cả — nên mỗi
     * lần chuyển sang một đoạn chat là một vòng gọi server đầy đủ kèm màn hình
     * chờ, kể cả đoạn vừa mở xong. Đặt số dương thì từ lần thứ hai trở đi lấy
     * thẳng từ bộ nhớ: chuyển qua lại tức thì, không nhấp nháy dấu ba chấm.
     *
     * AN TOÀN ở app này vì router.refresh() được gọi sau MỖI tin nhắn
     * (chat-client.tsx) — mà refresh xoá sạch bộ đệm này. Nên đoạn chat vừa có
     * tin mới luôn được tải lại; chỉ đoạn KHÔNG đổi gì mới lấy từ đệm. Bỏ lời
     * gọi refresh đó đi thì con số này sẽ làm tin nhắn vừa gửi biến mất khi
     * quay lại.
     *
     * static giữ mặc định 5 phút, không đụng tới.
     */
    staleTimes: {
      dynamic: 300,
    },
  },
  // Mở app trên điện thoại qua địa chỉ LAN (http://192.168.x.x:3000) thì Next
  // dev coi đó là "khác nguồn" — nó chỉ tin đúng hostname mà server khởi động
  // cùng, mặc định là localhost. Bị chặn thì WebSocket HMR không nối được và
  // trang KHÔNG hydrate: mọi nút đều bấm không ăn, không báo lỗi gì cả.
  //
  // Ký tự `*` khớp theo từng đoạn ngăn bởi dấu chấm (xem matchWildcardDomain
  // trong next/dist/server/app-render/csrf-protection.js), nên mẫu này vẫn đúng
  // khi router cấp lại IP khác.
  //
  // Chỉ có tác dụng ở chế độ dev — production không có cơ chế chặn này, nên nó
  // không nới lỏng gì trên bản deploy.
  /**
   * Giữ `public/fonts` lại cho hai route xuất tài liệu.
   *
   * Cả bản PDF (`lib/pdf/fonts.ts`) lẫn bản Word (`lib/docx/fonts.ts`) đều ĐỌC
   * TỆP FONT LÚC CHẠY bằng `fs.readFileSync`. Bộ dò phụ thuộc của Next chỉ lần
   * theo lệnh `import`, nên nó không thấy những tệp này và có thể bỏ chúng lại
   * khi đóng gói. Lúc đó bản PDF trả 500 cho mọi lượt xuất, còn bản Word thì
   * âm thầm tụt về font mặc định.
   *
   * Khai ở đây từ trước khi deploy vì đây là hỏng hóc không hiện ra ở máy dev:
   * `process.cwd()` lúc chạy `next dev` luôn là gốc dự án, nơi thư mục vẫn nằm
   * nguyên đó.
   */
  outputFileTracingIncludes: {
    "/api/chat/[chatId]/pdf": ["./public/fonts/**"],
    "/api/chat/[chatId]/docx": ["./public/fonts/**"],
  },

  allowedDevOrigins: ["192.168.*.*"],

  /**
   * `@napi-rs/canvas` (vẽ trang PDF thành ảnh cho model tự host, xem
   * lib/pdf-text.ts) mang một tệp nhị phân riêng cho từng hệ điều hành.
   * Turbopack cố gói tệp đó vào bundle và build VỠ ("1 errors" ở
   * js-binding.js) — khai nó ở đây để Next `require` nó lúc chạy như một gói
   * Node bình thường. `sharp` không cần khai: Next đã có sẵn trong danh sách.
   */
  serverExternalPackages: ["@napi-rs/canvas"],

  /**
   * Header bảo mật cho MỌI đường dẫn.
   *
   * Trang `/share/*` là lý do cấp bách nhất: nó công khai, không cần đăng nhập,
   * và trước đây nhúng được vào iframe của bất kỳ ai — tức là dựng một trang
   * giả bọc quanh nội dung thật của người dùng là chuyện dễ dàng.
   *
   * CSP ở đây CỐ Ý chưa có `script-src`. Next chèn script khởi động nội tuyến,
   * nên một `script-src` đúng nghĩa phải đi kèm nonce sinh theo từng request
   * (làm trong proxy.ts, không làm được ở tệp cấu hình tĩnh này). Đặt bừa một
   * `script-src` mà không có nonce sẽ hoặc phải mở `unsafe-inline` — tức là
   * không bảo vệ gì — hoặc làm trắng toàn bộ ứng dụng. Bốn chỉ thị dưới đây thì
   * không đụng gì tới việc nạp script, nên chúng an toàn tuyệt đối và vẫn đóng
   * được những cửa thật:
   *
   *   frame-ancestors  — không ai nhúng được app vào iframe (gồm cả /share)
   *   base-uri         — chặn thẻ <base> bị chèn để đổi đích của mọi URL tương đối
   *   form-action      — form chỉ gửi được về chính origin này
   *   object-src       — không <object>/<embed>, những thứ không nơi nào cần
   *
   * Muốn CSP đầy đủ thì việc tiếp theo là sinh nonce trong proxy.ts rồi thêm
   * `script-src 'self' 'nonce-...'`.
   */
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value:
              "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
          },
          // Trùng vai trò với `frame-ancestors` ở trên nhưng vẫn giữ: trình
          // duyệt cũ không hiểu CSP level 2 thì header này là thứ duy nhất còn
          // chặn được.
          { key: "X-Frame-Options", value: "DENY" },
          // Chặn trình duyệt tự đoán kiểu tệp. Đáng kể ở đây vì app cho tải
          // xuống tệp đính kèm do người dùng nạp lên.
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Ra ngoài thì chỉ gửi origin, và chỉ khi đích cũng là HTTPS. Không
          // để đường dẫn — `/chat/<uuid>` là một mã đoạn chat, không phải thứ
          // đáng gửi cho bên thứ ba.
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // App không dùng ba quyền này ở đâu cả. Khai báo để một script bị
          // chèn vào cũng không xin được.
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
          },
          // Trình duyệt BỎ QUA header này khi trang phục vụ qua HTTP, nên nó
          // không ảnh hưởng gì tới localhost — chỉ có tác dụng sau khi deploy.
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
