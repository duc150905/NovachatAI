import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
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
  allowedDevOrigins: ["192.168.*.*"],
};

export default nextConfig;
