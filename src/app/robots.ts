import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

/**
 * Chỉ cho bot thấy trang giới thiệu và trang đăng nhập.
 *
 * `/chat` bị chặn vì nó luôn đá người chưa đăng nhập về `/login` — để bot bò
 * vào đó chỉ tốn request cho một chuỗi chuyển hướng, không thêm được gì vào
 * kết quả tìm kiếm.
 *
 * `/share` bị chặn vì đó là nội dung riêng của người dùng. Trang đó đã tự khai
 * `noindex` bằng thẻ meta, nhưng thẻ meta chỉ có tác dụng SAU khi bot tải trang
 * — nghĩa là link đã bị đọc rồi mới bị bỏ. Chặn ở đây là chặn từ trước. Hai lớp
 * này bổ sung cho nhau, đừng bỏ lớp nào: robots.txt là tệp công khai, ai cũng
 * đọc được, nên nó KHÔNG phải cơ chế bảo mật — bí mật thật sự nằm ở id ngẫu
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
      disallow: ["/chat", "/share", "/api", "/auth", "/reset-password"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
