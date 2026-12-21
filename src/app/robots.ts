import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

/**
 * Chỉ cho bot thấy trang giới thiệu và trang đăng nhập.
 *
 * `/chat` bị chặn vì nó luôn đá người chưa đăng nhập về `/login` — để bot bò
 * vào đó chỉ tốn request cho một chuỗi chuyển hướng, không thêm được gì vào
 * kết quả tìm kiếm.
 *
 * `/share` KHÔNG nằm trong danh sách chặn, và đó là cố ý. Trang đó khai `noindex`
 * bằng thẻ meta, mà bot phải TẢI được trang thì mới đọc được thẻ. Chặn ở đây là
 * che mất thẻ đó: link chia sẻ bị đăng ở nơi công khai vẫn có thể hiện địa chỉ
 * trên kết quả tìm kiếm. Bản trước chặn cả hai nơi vì tưởng hai lớp bổ sung
 * cho nhau. Cả hai đều không phải cơ chế bảo mật: bí mật thật sự nằm ở id ngẫu
 * nhiên 122 bit của link.
 *
 * `/api`, `/auth` và `/reset-password` không phải trang để đọc: hai cái đầu
 * chỉ trả dữ liệu hoặc chuyển hướng, cái cuối chỉ có nghĩa khi đi kèm token
 * trong link gửi qua email.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/chat", "/api", "/auth", "/reset-password"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
