"use server";

import { eq, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { errorLog } from "@/db/schema";
import { isOwner } from "@/lib/owner";
import { getRequiredUser } from "@/lib/require-user";
import { ForbiddenError } from "@/lib/action-errors";
import { loggedAction } from "@/lib/logged-action";

/**
 * Bao lâu thì một hàng log hết giá trị.
 *
 * Ba mươi ngày vì một lỗi chưa ai nhìn tới sau một tháng thì hoặc đã tự hết,
 * hoặc sẽ xảy ra lại — trong cả hai trường hợp, hàng cũ không giúp gì thêm mà
 * chỉ làm bảng nặng lên. Bảng này KHÔNG có ai dọn hộ: không cron, không job
 * nền, nên chính lượt mở trang phải làm việc đó (xem `getErrorLogEntries`).
 */
const ERROR_LOG_RETENTION_DAYS = 30;

/**
 * Trần số NHÓM hiển thị, không phải số hàng. Gom nhóm đã ép một lỗi lặp năm
 * trăm lần xuống còn một dòng, nên hai trăm nhóm là hai trăm lỗi KHÁC NHAU —
 * nhiều hơn thế thì vấn đề không nằm ở trang này nữa.
 */
const ERROR_LOG_PAGE_SIZE = 200;

export type ErrorLogGroup = {
  fingerprint: string;
  context: string;
  message: string;
  stack: string | null;
  /** Lần xảy ra gần nhất của nhóm. */
  occurredAt: Date;
  /** Tổng số lần đã ghi được. */
  total: number;
  /** Trong đó bao nhiêu lần chủ app chưa xem. */
  unseen: number;
  /**
   * Một lỗi KHÁC của cùng người dùng, xảy ra sát ngay lúc đó.
   *
   * Là GỢI Ý, không phải bằng chứng — trang hiển thị phải nói đúng như vậy.
   * Nó có mặt vì khi một server action hỏng, phía client ghi một hàng chỉ có
   * `digest` còn phía server ghi một hàng có nguyên nhân thật. Hai hàng đó
   * KHÔNG nối được bằng digest: Next sinh digest sau khi mình đã bắt lỗi, và
   * cách sinh không được tài liệu hoá — dựa vào đó là chọn một thứ sẽ hỏng
   * trong im lặng ở bản Next kế tiếp. Cái nối được là thứ cả hai hàng đều đã
   * có sẵn: cùng một người, cách nhau vài giây.
   */
  related: { context: string; message: string } | null;
};

/**
 * Danh sách lỗi để chủ app đọc, ĐÃ GOM NHÓM theo fingerprint.
 *
 * Gom nhóm không phải để cho đẹp: một lỗi lặp năm trăm lần mà hiện năm trăm
 * dòng sẽ đẩy mọi lỗi khác ra khỏi tầm mắt, và trang này chỉ còn nói được
 * đúng một điều — chính là điều đã biết ngay từ dòng đầu.
 *
 * Nội dung lấy từ lần xảy ra GẦN NHẤT của nhóm (DISTINCT ON): stack cũ nhất
 * thường trỏ vào code đã sửa rồi.
 */
export async function getErrorLogEntries(): Promise<ErrorLogGroup[]> {
  return loggedAction("chat/đọc bảng lỗi", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;
    if (!isOwner(user.id)) {
      throw new ForbiddenError();
    }

    // Dọn TRƯỚC khi đọc, ngay trong lượt mở trang. Không có cron nào chạy trên
    // bản triển khai này, nên đây là chỗ duy nhất bảng có thể nhỏ lại.
    const cutoff = new Date(Date.now() - ERROR_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    await db.delete(errorLog).where(lt(errorLog.occurredAt, cutoff));

    // Viết thẳng SQL vì DISTINCT ON và hàm cửa sổ là thứ query builder không
    // diễn đạt nổi. Gom nhóm PHẢI nằm trong database: kéo hết hàng về rồi gom
    // bằng JavaScript nghĩa là đúng lúc bảng đầy lỗi nhất thì trang nặng nhất.
    // Thời điểm lấy về dưới dạng SỐ MILI GIÂY, không phải timestamptz, và đó là
    // điều dễ sai nhất ở đây.
    //
    // `db.execute` với SQL thô không đi qua phần ánh xạ kiểu của drizzle, nên
    // timestamptz về nguyên dạng chuỗi của Postgres — "2026-08-30 15:15:26+00",
    // dấu cách thay vì T và offset "+00" thiếu phút. Khai đại kiểu generic là
    // Date thì tsc tin ngay, và trang chết lúc chạy thật ở
    // `occurredAt.toISOString()`; đã xảy ra đúng như vậy một lần. Vá bằng
    // `new Date(chuỗi)` thì còn tệ hơn: chuỗi đó cho ra Invalid Date, mà Invalid
    // Date VẪN qua được `instanceof Date`, nên lỗi chỉ dời sang chỗ khác.
    // Đổi ở tầng SQL là hết đường sai: float8 luôn về JavaScript như một số.
    const rows = await db.execute<{
      fingerprint: string;
      context: string;
      message: string;
      stack: string | null;
      occurred_ms: number;
      total: number;
      unseen: number;
      related_context: string | null;
      related_message: string | null;
    }>(sql`
      select
        nhom.*,
        lien_quan.context as related_context,
        lien_quan.message as related_message
      from (
        select distinct on (fingerprint)
          fingerprint,
          context,
          message,
          stack,
          user_id,
          occurred_at,
          (extract(epoch from occurred_at) * 1000)::float8 as occurred_ms,
          count(*) over (partition by fingerprint)::int as total,
          count(*) filter (where seen = false) over (partition by fingerprint)::int as unseen
        from error_log
        order by fingerprint, occurred_at desc
      ) nhom
      -- Gợi ý "có thể cùng lúc với": một lỗi KHÁC của CÙNG người dùng, cách vài
      -- giây.
      --
      -- Hàng ẩn danh (user_id NULL) tự động bị loại, và loại nhờ chính phép so
      -- bằng: trong SQL, NULL = NULL cho ra NULL chứ không phải true. Bản đầu
      -- có thêm một dòng "e.user_id is not null" cho rõ ý — phá nó đi thì
      -- không test nào đỏ, nên đó là code chết và đã bỏ (lần thứ tư trong đợt
      -- này). Điều đó chỉ đúng chừng nào phép so vẫn là dấu bằng; đổi sang
      -- "is not distinct from" thì hai hàng ẩn danh trùng giờ sẽ nối vào nhau,
      -- tức là bịa ra một mối liên hệ không có.
      --
      -- (Chú thích này KHÔNG được chứa dấu backtick: cả câu SQL nằm trong một
      -- template literal, một dấu backtick lạc vào là đóng chuỗi ngay giữa
      -- chừng. Đã vấp đúng một lần.)
      left join lateral (
        select e.context, e.message
        from error_log e
        where e.user_id = nhom.user_id
          and e.fingerprint <> nhom.fingerprint
          and e.occurred_at between nhom.occurred_at - interval '10 seconds'
                                and nhom.occurred_at + interval '10 seconds'
        order by abs(extract(epoch from (e.occurred_at - nhom.occurred_at))) asc
        limit 1
      ) lien_quan on true
      order by nhom.occurred_ms desc
      limit ${ERROR_LOG_PAGE_SIZE}
    `);

    return rows.map((row) => ({
      fingerprint: row.fingerprint,
      context: row.context,
      message: row.message,
      stack: row.stack,
      occurredAt: new Date(row.occurred_ms),
      total: row.total,
      unseen: row.unseen,
      related:
        row.related_context && row.related_message
          ? { context: row.related_context, message: row.related_message }
          : null,
    }));
  });
}

/**
 * Số lần lỗi chủ app chưa xem — nguồn cho huy hiệu trên thanh bên.
 *
 * TRẢ 0 thay vì ném lỗi khi người gọi không phải chủ app: hàm này chạy trong
 * layout của MỌI trang chat, nên ném ở đây là làm hỏng cả app cho người dùng
 * bình thường chỉ vì một huy hiệu họ không bao giờ thấy.
 */
export async function countUnseenErrors(): Promise<number> {
  const user = await getRequiredUser();
  if (!isOwner(user.id)) return 0;

  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(errorLog)
    .where(eq(errorLog.seen, false));

  return row?.count ?? 0;
}

/** Đánh dấu đã xem hết. Gọi khi chủ app mở trang lỗi. */
export async function markErrorsSeen(): Promise<void> {
  return loggedAction("chat/đánh dấu đã xem lỗi", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;
    if (!isOwner(user.id)) {
      throw new ForbiddenError();
    }

    await db.update(errorLog).set({ seen: true }).where(eq(errorLog.seen, false));
  });
}
