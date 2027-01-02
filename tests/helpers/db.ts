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
    -- Cho migration 0028. tests/two-factor-rls.test.ts thay bằng bản có dữ liệu.
    CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb
      LANGUAGE sql STABLE AS $$ SELECT NULL::jsonb $$;
    CREATE TABLE IF NOT EXISTS auth.mfa_factors (user_id uuid, status text);
    -- Bản tối giản của auth.users: chỉ cần cột id để migration 0016 gắn được
    -- khoá ngoại. Postgres thuần không có schema auth như Supabase.
    CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY);
    -- Trang Token đọc email. Thêm bằng ALTER vì container test cũ đã có bảng.
    ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS email text;

    -- Bản TỐI GIẢN của storage.objects: chỉ đủ cho phép tra dung lượng trong
    -- storedObjectSizes. Nó KHÔNG chứng minh bất cứ điều gì về Storage thật —
    -- không có policy, không có tệp, không có trigger. Chỉ có đúng ba cột mà
    -- câu SELECT kia đọc tới, để một truy vấn hợp lệ không nổ giữa test.
    --
    -- (Không dùng dấu backtick trong khối này: cả câu SQL nằm trong một template
    -- literal của JS, nên một dấu backtick sẽ đóng chuỗi sớm và cả tệp helper
    -- không parse được.)
    --
    -- Phần quyền xem thì đã được kiểm ở nơi khác và bằng cách khác: bằng HTTP
    -- thật, ẩn danh, trên chính project Supabase (xem commit của bước 6).
    CREATE SCHEMA IF NOT EXISTS storage;
    CREATE TABLE IF NOT EXISTS storage.objects (
      bucket_id text,
      name text,
      metadata jsonb
    );
  `);

  await migrate(testDb, { migrationsFolder: "supabase/migrations" });
  await seedTestUsers();
  ready = true;
}

/**
 * Id người dùng mà bộ test dùng tới.
 *
 * Từ migration 0016, `chats.user_id` có khoá ngoại tới `auth.users` — nên một
 * test chèn chat với id chưa có ở đây sẽ hỏng ngay với lỗi vi phạm khoá ngoại.
 *
 * Cố ý KHÔNG bắt từng file test tự tạo người dùng: sáu id này là hằng số, và
 * khi thiếu thì test đỏ ngay lập tức kèm thông báo rõ ràng — không phải kiểu
 * hỏng âm thầm. Thêm id mới trong test thì thêm vào đây.
 */
const TEST_USER_IDS = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "11111111-1111-1111-1111-111111111111",
  "22222222-2222-2222-2222-222222222222",
  "39c5daf1-6865-4898-b864-0ab69ba23a56",
];

/**
 * Người dùng test KHÔNG bị xoá giữa các lần chạy: `resetTables` chỉ TRUNCATE
 * bảng của app, không đụng tới schema auth. Nên chỉ cần gieo một lần.
 */
async function seedTestUsers() {
  for (const id of TEST_USER_IDS) {
    await client`insert into auth.users (id) values (${id}) on conflict do nothing`;
  }
}

/**
 * Dọn sạch giữa các test. TRUNCATE thay vì lồng transaction rồi rollback: đơn
 * giản hơn nhiều, và với vài chục test thì chênh lệch tốc độ không đáng kể.
 * CASCADE để cuốn theo `messages` qua khoá ngoại.
 */
export async function resetTables() {
  await testDb.execute(
    sql`TRUNCATE TABLE storage.objects, "documents", "token_usage", "error_log", "user_settings", "usage_counters", "model_cooldowns", "shared_chats", "messages", "chats" RESTART IDENTITY CASCADE`
  );
}

export async function closeTestDb() {
  await client.end({ timeout: 5 });
}
