/**
 * CSP: danh sách những gì trình duyệt được phép chạy và tải trên trang của app.
 *
 * Là lớp chặn CUỐI cho XSS. App đã không hiển thị HTML thô, nhưng nếu một ngày có
 * chỗ sót thì script bị chèn vào vẫn không chạy, vì nó không có `nonce`: một mã
 * ngẫu nhiên sinh mới cho từng lượt tải trang (`proxy.ts`), kẻ chèn không đoán được.
 *
 * Nonce chỉ gắn được vào trang dựng theo từng request. Một trang tĩnh (dựng sẵn lúc
 * build) thì mọi script của nó bị chặn, nên layout gốc đọc header ở mỗi request.
 */

export function buildCsp(
  nonce: string,
  { isDev, supabaseUrl }: { isDev: boolean; supabaseUrl: string }
): string {
  const supabase = new URL(supabaseUrl).origin;
  return [
    "default-src 'self'",
    // `strict-dynamic`: script có nonce được tạo tiếp các script khác. Next cần nó để
    // tải từng phần của app và để chạy script đổi màu nền (`@/lib/theme`).
    // `unsafe-eval` chỉ lúc dev, React cần nó để hiện lỗi dễ đọc.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // CSS nội tuyến thì phải mở: thuộc tính `style` có ở khắp app, trong công thức
    // toán và trong khối gợi ý tìm kiếm của Google. CSS không chạy được lệnh.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    // Ảnh đính kèm đi qua /api/attachments rồi được chuyển hướng sang Supabase.
    `img-src 'self' blob: data: ${supabase}`,
    // Trình duyệt gọi thẳng Supabase để đăng nhập và nạp tệp.
    `connect-src 'self' ${supabase}${isDev ? " ws:" : ""}`,
    // Ô CAPTCHA của Cloudflare chạy trong một khung riêng (`components/auth/captcha.tsx`).
    "frame-src https://challenges.cloudflare.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}
