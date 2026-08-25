import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { sql } from "drizzle-orm";
import { TEST_DATABASE_URL } from "../setup";
import * as schema from "@/db/schema";

/**
 * Kết nối riêng cho phần dựng schema và dọn bảng. Tách khỏi `@/db` để helper này
 * không phụ thuộc vào thứ tự import của app.
 */
const client = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} });
export const testDb = drizzle(client, { schema });

let ready = false;

/**
 * Dựng schema cho database test bằng cách chạy CHÍNH các migration trong
 * `supabase/migrations/`, không phải `drizzle-kit push`.
 *
 * Đây là điểm mấu chốt: nó biến thư mục migration thành code ĐƯỢC TEST. Một
 * migration sinh ra SQL hỏng sẽ làm test đỏ ngay, thay vì chỉ vỡ lúc deploy.
 * (Đã có tiền lệ: một migration từng sinh ra `IN ($1, $2)` với tham số không
 * được thay giá trị — loại lỗi này sẽ bị bắt ở đây.)
 *
 * Trước khi chạy migration phải dựng hai thứ mà Supabase có sẵn còn Postgres
 * thuần thì không, nếu không `0006_rls_policies.sql` sẽ nổ:
 *   - role `authenticated` (policy khai `TO authenticated`)
 *   - hàm `auth.uid()` (policy dùng nó để so chủ sở hữu)
 * Bản giả `auth.uid()` luôn trả NULL — test không đi qua RLS, vì app kết nối
 * bằng vai trò sở hữu bảng và tự kiểm quyền trong code (xem AGENTS.md).
 */
export async function ensureTestSchema() {
  if (ready) return;

  try {
    await client`SELECT 1`;
  } catch (cause) {
    throw new Error(
      [
        "",
        "Không kết nối được database test ở localhost:5433.",
        "Nhiều khả năng container chưa bật. Chạy:",
        "",
        "    docker compose up -d",
        "",
        "rồi chạy lại test. (Docker Desktop phải đang chạy.)",
        "",
      ].join("\n"),
      { cause }
    );
  }

  await client.unsafe(`
    DO $$ BEGIN
      CREATE ROLE authenticated;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
      LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
  `);

  await migrate(testDb, { migrationsFolder: "supabase/migrations" });
  ready = true;
}

/**
 * Dọn sạch giữa các test. TRUNCATE thay vì lồng transaction rồi rollback: đơn
 * giản hơn nhiều, và với vài chục test thì chênh lệch tốc độ không đáng kể.
 * CASCADE để cuốn theo `messages` qua khoá ngoại.
 */
export async function resetTables() {
  await testDb.execute(
    sql`TRUNCATE TABLE "usage_counters", "model_cooldowns", "shared_chats", "messages", "chats" RESTART IDENTITY CASCADE`
  );
}

export async function closeTestDb() {
  await client.end({ timeout: 5 });
}
