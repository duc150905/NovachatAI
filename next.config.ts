import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  compress: false,
  turbopack: {
    root: path.resolve("."),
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
