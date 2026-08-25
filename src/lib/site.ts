/**
 * Những gì site tự khai về mình: tên, mô tả, địa chỉ công khai.
 *
 * Gom về một chỗ vì bốn nơi cần đúng cùng bộ giá trị này — thẻ metadata trong
 * layout, manifest, robots và sitemap. Ba trong bốn nơi đó là file quy ước của
 * Next, nằm rải rác trong `src/app/`, nên nếu mỗi nơi tự khai một bản thì
 * chuyện lệch nhau sẽ chỉ lộ ra ở kết quả tìm kiếm của Google hoặc ở màn hình
 * chính điện thoại — những nơi không ai nhìn khi sửa code.
 */

export const SITE_NAME = "NovaChat AI";

/** Tên ngắn cho màn hình chính điện thoại: chỗ đó chỉ đủ ~12 ký tự. */
export const SITE_SHORT_NAME = "NovaChat";

export const SITE_TITLE = "NovaChat AI — Trợ lý thông minh";

export const SITE_DESCRIPTION =
  "Ứng dụng trò chuyện thế hệ mới tích hợp trí tuệ nhân tạo, xây dựng trên Next.js và Gemini.";

/**
 * Địa chỉ công khai của site, cần cho `metadataBase`: các thẻ Open Graph phải
 * mang URL tuyệt đối, và một đường dẫn tương đối mà không có metadataBase sẽ làm
 * build hỏng. robots.txt và sitemap.xml cũng bắt buộc URL tuyệt đối.
 *
 * Ưu tiên NEXT_PUBLIC_SITE_URL để còn dùng được domain riêng. Không đặt biến đó
 * thì lấy domain production mà Vercel tự cấp (VERCEL_PROJECT_PRODUCTION_URL —
 * không kèm scheme). Cuối cùng mới về localhost, để `npm run build` ở máy không
 * cần env nào cả.
 */
export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "http://localhost:3000");
