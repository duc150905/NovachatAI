"use server";

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { isOwner } from "@/lib/owner";
import { getRequiredUser } from "@/lib/require-user";
import { ForbiddenError } from "@/lib/action-errors";
import { loggedAction } from "@/lib/logged-action";

export type TokenTotals = {
  /** Số lần gọi model. */
  calls: number;
  input: number;
  output: number;
  /** Trong đó bao nhiêu lần là số ước tính (bấm Dừng, đứt giữa chừng). */
  estimated: number;
};

export type TokenUsageReport = {
  total: TokenTotals;
  /** Phần của riêng việc đặt tên đoạn chat, đã nằm trong `total`. */
  titles: TokenTotals;
  byModel: (TokenTotals & { model: string })[];
  /** `userId` và `email` là null khi tài khoản đã bị xoá. */
  byUser: (TokenTotals & { userId: string | null; email: string | null })[];
};

/**
 * Token đã tốn trong `days` ngày gần nhất, tính cả hôm nay, theo giờ Việt Nam —
 * CHỈ chủ app đọc được.
 *
 * Cộng ngay trong Postgres: mỗi lần gọi model là một hàng, kéo hết về rồi cộng
 * bằng JavaScript thì trang chậm dần theo thời gian.
 */
export async function getTokenUsage(days: number): Promise<TokenUsageReport> {
  return loggedAction("chat/đọc token", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;
    if (!isOwner(user.id)) {
      throw new ForbiddenError();
    }

    // Đây là HTTP endpoint, nên `days` có thể là bất cứ thứ gì.
    const range = Number.isInteger(days) ? Math.min(Math.max(days, 1), 30) : 1;
    const now = new Date().toISOString();
    const since = sql`(date_trunc('day', ${now}::timestamptz at time zone 'Asia/Ho_Chi_Minh')
      - make_interval(days => ${range - 1}::int)) at time zone 'Asia/Ho_Chi_Minh'`;
    // float8 chứ không để nguyên bigint: driver trả bigint về dạng chuỗi.
    const totals = sql`count(*)::float8 as calls,
      coalesce(sum(t.input_tokens), 0)::float8 as input,
      coalesce(sum(t.output_tokens), 0)::float8 as output,
      (count(*) filter (where t.estimated))::float8 as estimated`;
    const inRange = sql`t.created_at >= ${since}`;
    const mostFirst = sql`sum(t.input_tokens + t.output_tokens) desc`;

    const [total, titles, byModel, byUser] = await Promise.all([
      db.execute<TokenTotals>(sql`select ${totals} from token_usage t where ${inRange}`),
      db.execute<TokenTotals>(
        sql`select ${totals} from token_usage t where ${inRange} and t.kind = 'title'`
      ),
      db.execute<TokenTotals & { model: string }>(
        sql`select t.model, ${totals} from token_usage t where ${inRange} group by t.model order by ${mostFirst}`
      ),
      db.execute<TokenTotals & { userId: string | null; email: string | null }>(
        sql`select t.user_id as "userId", u.email, ${totals}
          from token_usage t left join auth.users u on u.id = t.user_id
          where ${inRange} group by t.user_id, u.email order by ${mostFirst}`
      ),
    ]);

    return { total: total[0], titles: titles[0], byModel: [...byModel], byUser: [...byUser] };
  });
}
