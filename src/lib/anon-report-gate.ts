import { sql } from "drizzle-orm";
import { db } from "@/db";
import { usageCounters } from "@/db/schema";

/**
 * Trần cho báo cáo lỗi của người CHƯA đăng nhập.
 *
 * Vì sao mở đường này ra dù server action vốn bắt buộc đăng nhập: trang chia sẻ
 * công khai `/share/[shareId]` gần như luôn được xem bởi người không có tài
 * khoản. Trang đó hỏng thì hiện nay hoàn toàn vô hình — không hàng nào trong
 * bảng, và người xem thì chẳng có cách nào báo cho chủ app.
 *
 * TRẦN THEO IP LÀ LỚP PHÒNG THỦ THẬT ở đây. Việc chặn gọi chéo site thì Next đã
 * làm sẵn cho MỌI server action: nó so `Origin` với `Host` (hoặc
 * `X-Forwarded-Host`) rồi huỷ request nếu lệch — xem
 * `node_modules/next/dist/docs/01-app/02-guides/data-security.md`. Nên KHÔNG
 * viết lại phép kiểm đó ở đây; nó sẽ là mảnh code chết thứ tư trong đợt này.
 * Nhưng cũng đừng nhầm: phép kiểm của Next chặn trình duyệt của người khác, nó
 * không chặn được curl. Trần dưới đây mới là thứ chặn curl.
 *
 * Dùng chung bảng `usage_counters` với phần trần lượt gọi model. Bảng đó là
 * bảng hệ thống, RLS bật và không có policy nào — xem AGENTS.md.
 */

/** Bao nhiêu báo cáo ẩn danh cho một IP trong một giờ. */
export const ANON_REPORTS_PER_HOUR = 20;

/**
 * Khoá đếm. Cắt theo GIỜ chứ không phải cửa sổ trượt: một hàng cho mỗi IP mỗi
 * giờ, hàng cũ tự hết tác dụng vì không ai hỏi tới nó nữa.
 *
 * IP không rõ thì gộp chung MỘT rổ. Từ chối thẳng nghĩa là tính năng không bao
 * giờ chạy lúc phát triển (localhost không có `x-forwarded-for`); cho mỗi kẻ lạ
 * một rổ riêng thì trần thành vô nghĩa.
 */
function counterKey(ip: string | null, now: Date): string {
  const hour = now.toISOString().slice(0, 13); // YYYY-MM-DDTHH
  return `anon-error:${ip?.trim() || "khong-ro"}:${hour}`;
}

export async function allowAnonymousReport(
  ip: string | null,
  now: Date = new Date()
): Promise<boolean> {
  const key = counterKey(ip, now);

  // Tăng rồi mới so, trong MỘT câu lệnh: hai request cùng lúc mà đọc trước rồi
  // ghi sau thì cả hai cùng thấy số cũ và cùng lọt.
  const [row] = await db
    .insert(usageCounters)
    .values({ key, count: 1 })
    .onConflictDoUpdate({
      target: usageCounters.key,
      set: { count: sql`${usageCounters.count} + 1`, updatedAt: new Date() },
    })
    .returning({ count: usageCounters.count });

  return (row?.count ?? Number.MAX_SAFE_INTEGER) <= ANON_REPORTS_PER_HOUR;
}
