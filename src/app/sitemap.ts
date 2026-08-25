import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

/**
 * Sitemap chỉ gồm hai trang công khai và tĩnh của site.
 *
 * Cố ý KHÔNG liệt kê đoạn chat đã chia sẻ: id của link chính là lớp bảo vệ duy
 * nhất của nó, mà sitemap thì công khai — đăng chúng vào đây là tự tay giao
 * toàn bộ link riêng tư cho mọi bot.
 *
 * Không đặt `lastModified`: hai trang này chỉ đổi khi có người sửa code, nên
 * `new Date()` sẽ nói dối rằng chúng đổi mỗi lần build.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: SITE_URL, changeFrequency: "monthly", priority: 1 },
    { url: `${SITE_URL}/login`, changeFrequency: "yearly", priority: 0.5 },
  ];
}
