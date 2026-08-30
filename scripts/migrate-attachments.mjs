/**
 * Chuyển tệp đính kèm cũ từ data URL trong database lên Supabase Storage.
 *
 * CHẠY MỘT LẦN, chạy tay. Không có test — cùng lẽ với make-app-icons.mjs: đây
 * là một việc làm đúng một lượt trên dữ liệu thật, và phép kiểm thật sự là chạy
 * thử rồi soi lại database, chứ không phải một bộ mock.
 *
 *   node scripts/migrate-attachments.mjs            # chỉ xem, không ghi gì
 *   node scripts/migrate-attachments.mjs --apply    # ghi thật
 *
 * CẦN `SUPABASE_SERVICE_ROLE_KEY` trong .env.local. Nạp tệp lên Storage đòi một
 * danh tính, mà script chạy ngoài app thì không có phiên đăng nhập của ai cả.
 * Khoá này đi vòng qua RLS — đó chính là thứ cần ở đây (phải ghi được vào thư
 * mục của MỌI người), và cũng chính là lý do nó không được lọt vào bất cứ chỗ
 * nào trong `src/`.
 *
 * LUẬT QUAN TRỌNG NHẤT: nạp hỏng thì GIỮ NGUYÊN data URL. Chuỗi base64 trong
 * cột là bản DUY NHẤT của tấm ảnh — bỏ nó đi trước khi chắc chắn bản mới đã nằm
 * trên Storage là mất ảnh vĩnh viễn, không có nơi nào khôi phục. Vì vậy `url`
 * chỉ bị bỏ SAU khi lượt nạp trả về không lỗi.
 *
 * CHẠY LẠI ĐƯỢC nhiều lần: đính kèm đã có `path` thì bỏ qua.
 */

import * as dotenv from "dotenv";
import postgres from "postgres";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

dotenv.config({ path: ".env.local" });

const APPLY = process.argv.includes("--apply");
const BUCKET = "attachments";

/** Giữ khớp với ACCEPTED_FILE_TYPES và EXTENSIONS trong src/lib. */
const EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "text/plain": "txt",
  "text/markdown": "md",
  "text/csv": "csv",
};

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

function isDataUrl(value) {
  return typeof value === "string" && value.startsWith("data:");
}

let moved = 0;
let skipped = 0;
let failed = 0;
let freedBytes = 0;

try {
  const rows = await sql`
    select m.id, m.chat_id, c.user_id, m.attachments
    from messages m
    join chats c on c.id = m.chat_id
    where m.attachments is not null
    order by m.created_at`;

  console.log(`${APPLY ? "GHI THẬT" : "CHỈ XEM (thêm --apply để ghi)"}`);
  console.log(`Tìm thấy ${rows.length} tin nhắn có đính kèm.\n`);

  for (const row of rows) {
    const next = [];
    let changed = false;

    for (const attachment of row.attachments) {
      // Đã ở dạng Storage rồi.
      if (attachment.path) {
        next.push(attachment);
        skipped += 1;
        continue;
      }

      if (!isDataUrl(attachment.url)) {
        next.push(attachment);
        skipped += 1;
        continue;
      }

      const extension = EXTENSIONS[attachment.mediaType];
      if (!extension) {
        // Kiểu tệp không còn nằm trong danh sách được duyệt. Giữ nguyên hàng
        // cũ — nó vẫn hiển thị được, chỉ là không chuyển đi đâu cả.
        console.log(`  BỎ QUA (kiểu lạ ${attachment.mediaType}) trong ${row.id}`);
        next.push(attachment);
        failed += 1;
        continue;
      }

      const base64 = attachment.url.slice(attachment.url.indexOf(",") + 1);
      const buffer = Buffer.from(base64, "base64");
      const path = `${row.user_id}/${row.chat_id}/${randomUUID()}.${extension}`;

      if (!APPLY) {
        console.log(
          `  SẼ CHUYỂN ${(buffer.length / 1024).toFixed(0)} kB` +
            ` — ${attachment.filename ?? "(không tên)"} → ${path}`
        );
        next.push(attachment);
        moved += 1;
        freedBytes += attachment.url.length;
        continue;
      }

      const { error } = await supabase.storage
        .from(BUCKET)
        .upload(path, buffer, { contentType: attachment.mediaType });

      if (error) {
        console.error(`  HỎNG ${attachment.filename ?? path}: ${error.message}`);
        next.push(attachment);
        failed += 1;
        continue;
      }

      // CHỈ tới đây mới bỏ `url`. Đây là dòng lấy lại dung lượng, và là dòng
      // duy nhất trong tệp này có thể làm mất dữ liệu nếu đặt sai chỗ.
      next.push({
        mediaType: attachment.mediaType,
        ...(attachment.filename ? { filename: attachment.filename } : {}),
        path,
        bytes: buffer.length,
      });
      moved += 1;
      freedBytes += attachment.url.length;
      changed = true;
      console.log(`  ĐÃ CHUYỂN ${attachment.filename ?? "(không tên)"} → ${path}`);
    }

    if (changed) {
      await sql`update messages set attachments = ${sql.json(next)} where id = ${row.id}`;
    }
  }

  console.log(
    `\nChuyển: ${moved} — Bỏ qua: ${skipped} — Hỏng: ${failed}` +
      ` — Dung lượng gỡ khỏi database: ~${(freedBytes / 1024 / 1024).toFixed(2)} MB`
  );
  if (!APPLY) {
    console.log("Chưa ghi gì cả. Thêm --apply để chạy thật.");
  } else if (moved > 0) {
    // NỬA SAU CỦA VIỆC NÀY, và là nửa dễ quên. Postgres đánh dấu tuple cũ là
    // chết chứ không trả chỗ lại cho hệ điều hành, nên ngay sau lượt chạy này
    // bảng `messages` vẫn to y như trước và trông như migration không làm gì.
    // Đo thật lần chạy đầu: 9792 kB trước VACUUM, 120 kB sau.
    console.log("\n" + "Còn một bước nữa — chạy lệnh này để lấy lại dung lượng:");
    console.log("  VACUUM FULL messages;");
  }
} finally {
  await sql.end();
}
