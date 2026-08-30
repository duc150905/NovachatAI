/**
 * Tìm và xoá object trong bucket `attachments` mà KHÔNG tin nhắn nào trỏ tới.
 *
 *   node scripts/sweep-orphan-attachments.mjs            # chỉ xem
 *   node scripts/sweep-orphan-attachments.mjs --apply    # xoá thật
 *
 * VÌ SAO CÓ MỒ CÔI: client nạp tệp lên Storage TRƯỚC rồi mới gửi tin nhắn. Giữa
 * hai việc đó có thể xảy ra bất cứ chuyện gì — chạm trần lượt gọi, mất mạng,
 * đóng tab. Khi ấy tệp đã nằm trên Storage mà không hàng nào trỏ tới nó.
 *
 * Không thể sửa bằng cách nạp SAU khi gửi: model cần thấy ảnh ngay trong chính
 * lượt đó. Cũng không nên bắt client tự dọn khi gửi hỏng — nó sẽ bỏ sót đúng
 * những lần hỏng nặng nhất (đóng tab, mất điện), tức là những lần cần nhất.
 * Nên đây là một lượt quét, chạy định kỳ.
 *
 * NGƯỠNG TUỔI là phần quan trọng nhất của tệp này. Một tệp vừa nạp lên mà tin
 * nhắn CHƯA kịp ghi xuống trông y hệt một tệp mồ côi — xoá nó là xoá đúng tấm
 * ảnh người dùng vừa gửi, ngay trước mắt họ. Chỉ đụng tới thứ đã cũ hơn ngưỡng.
 */

import * as dotenv from "dotenv";
import postgres from "postgres";
import { createClient } from "@supabase/supabase-js";

dotenv.config({ path: ".env.local" });

const APPLY = process.argv.includes("--apply");
const BUCKET = "attachments";

/**
 * Chỉ xét object cũ hơn ngần này. Rộng rãi có chủ đích: cái giá của việc chờ
 * thêm là vài tệp mồ côi nằm lại thêm một ngày, còn cái giá của việc xoá nhầm
 * là mất ảnh của người dùng.
 */
const MIN_AGE_HOURS = 24;

const required = ["DATABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"];
for (const name of required) {
  if (!process.env[name]) {
    console.error(`Thiếu ${name} trong .env.local`);
    process.exit(1);
  }
}

const sql = postgres(process.env.DATABASE_URL, { max: 1, ssl: "require" });
const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } }
);

try {
  /**
   * Đối chiếu với CẢ HAI nơi có thể trỏ tới một object:
   *
   *   messages.attachments      — cuộc trò chuyện đang sống
   *   shared_chats.messages     — bản chụp đông cứng của link công khai
   *
   * Bỏ sót bảng thứ hai là xoá mất ảnh trong một link đã gửi cho người khác,
   * trong khi cuộc trò chuyện gốc có thể đã bị xoá từ lâu. Bản chụp CỐ Ý không
   * được đụng tới (xem spec), nên nó vẫn giữ tham chiếu riêng của nó.
   */
  const orphans = await sql`
    select o.name, o.created_at, (o.metadata->>'size')::bigint as size
    from storage.objects o
    where o.bucket_id = ${BUCKET}
      and o.created_at < now() - ${`${MIN_AGE_HOURS} hours`}::interval
      and not exists (
        select 1 from messages m, jsonb_array_elements(m.attachments) a
        where m.attachments is not null and a->>'path' = o.name
      )
      and not exists (
        select 1 from shared_chats s,
             jsonb_array_elements(s.messages) sm,
             jsonb_array_elements(sm->'attachments') sa
        where sm->'attachments' is not null
          and jsonb_typeof(sm->'attachments') = 'array'
          and sa->>'path' = o.name
      )
    order by o.created_at`;

  const total = await sql`select count(*)::int n from storage.objects where bucket_id = ${BUCKET}`;

  console.log(APPLY ? "XOÁ THẬT" : "CHỈ XEM (thêm --apply để xoá)");
  console.log(`Bucket có ${total[0].n} object. Cũ hơn ${MIN_AGE_HOURS}h và không ai trỏ tới: ${orphans.length}\n`);

  if (orphans.length === 0) {
    console.log("Không có gì để dọn.");
  } else {
    let bytes = 0;
    for (const o of orphans) {
      bytes += Number(o.size ?? 0);
      console.log(`  ${o.name}  (${((Number(o.size ?? 0)) / 1024).toFixed(0)} kB, ${o.created_at.toISOString()})`);
    }
    console.log(`\nTổng: ${(bytes / 1024 / 1024).toFixed(2)} MB`);

    if (APPLY) {
      const names = orphans.map((o) => o.name);
      // Cắt lô: Storage API có trần số đường dẫn cho mỗi lượt gọi remove.
      for (let i = 0; i < names.length; i += 100) {
        const batch = names.slice(i, i + 100);
        const { error } = await supabase.storage.from(BUCKET).remove(batch);
        if (error) {
          console.error(`  Lỗi khi xoá lô ${i / 100 + 1}: ${error.message}`);
        } else {
          console.log(`  Đã xoá ${batch.length} object.`);
        }
      }
    } else {
      console.log("Chưa xoá gì cả. Thêm --apply để xoá thật.");
    }
  }
} finally {
  await sql.end();
}
