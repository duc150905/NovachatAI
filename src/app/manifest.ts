import type { MetadataRoute } from "next";
import { SITE_DESCRIPTION, SITE_NAME, SITE_SHORT_NAME } from "@/lib/site";

/**
 * Web app manifest — thứ cho phép Chrome/Android mời người dùng "Cài đặt" app
 * lên màn hình chính và mở nó không kèm thanh địa chỉ.
 *
 * Các tệp PNG được dựng từ `src/app/icon.svg` bằng `scripts/make-app-icons.mjs`.
 * Chrome KHÔNG nhận SVG cho tiêu chí cài đặt: phải có PNG, và phải có cỡ 192
 * lẫn 512 — thiếu một cỡ thì nút cài đặt lặng lẽ không hiện ra, không báo lỗi.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: SITE_NAME,
    short_name: SITE_SHORT_NAME,
    description: SITE_DESCRIPTION,
    lang: "vi",
    // "/" chứ không phải "/chat": proxy đã tự đưa người đã đăng nhập từ "/" sang
    // "/chat", và đưa người chưa đăng nhập từ "/chat" về "/login". Mở ở "/" nên
    // luôn đúng cho cả hai, còn "/chat" thì đá người chưa đăng nhập qua một
    // vòng chuyển hướng ngay khi vừa bấm icon.
    start_url: "/",
    display: "standalone",
    // Màu nền màn hình chờ và màu thanh trạng thái. Lấy nền tối của app
    // (--nc-outer-bg trong globals.css) — app mặc định chạy giao diện tối, và
    // manifest chỉ khai được MỘT màu nên không thể chạy theo lựa chọn sáng/tối
    // của từng người.
    background_color: "#0a0a0f",
    theme_color: "#0a0a0f",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // Bản tràn viền, để Android cắt theo hình icon của máy mà không cắt mất
      // góc bo của logo. Xem ghi chú trong scripts/make-app-icons.mjs.
      {
        src: "/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
