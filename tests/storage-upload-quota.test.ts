import { readFileSync } from "node:fs";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeTestDb, ensureTestSchema } from "./helpers/db";
import { TEST_DATABASE_URL } from "./setup";

/**
 * Chạy CHÍNH tệp docs/supabase-storage-setup.sql rồi thử ghi với vai trò
 * `authenticated`, để kiểm phép tính 50 MB / 24 giờ.
 *
 * Bảng storage ở đây là bản dựng tạm, nên bài này KHÔNG chứng minh Storage thật
 * gọi policy đúng lúc. Mọi thứ nằm trong một transaction và được rollback.
 */
const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";
const USER_C = "33333333-3333-3333-3333-333333333333";
const MB = 1024 * 1024;

const db = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} });

beforeAll(async () => {
  await ensureTestSchema();
  const setup = readFileSync("docs/supabase-storage-setup.sql", "utf8").replace(/^(begin|commit);\s*$/gm, "");
  await db.unsafe("begin");
  await db.unsafe(`
    create role anon;
    create or replace function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table storage.buckets (id text primary key, name text, public boolean,
      file_size_limit bigint, allowed_mime_types text[]);
    create function storage.foldername(name text) returns text[] language sql immutable
      as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
    truncate storage.objects;
    alter table storage.objects add column created_at timestamptz default now();
    alter table storage.objects enable row level security;
    grant usage on schema storage, auth to authenticated;
    grant select, insert, update, delete on storage.objects to authenticated;
  `);
  // Bản cũ đang nằm trên Supabase thật: hàm không tham số, và policy dùng nó.
  await db.unsafe(`
    create function private.attachment_upload_allowed() returns boolean language sql as 'select true';
    create policy "attachments_owner_insert" on storage.objects for insert to authenticated
      with check ((select private.attachment_upload_allowed()));
  `);
  await db.unsafe(setup);
});
afterAll(async () => {
  await db.unsafe("rollback");
  await db.end();
  await closeTestDb();
});

/** Gieo tệp đã có sẵn, không đi qua policy. */
async function seed(userId: string, megabytes: number, hoursAgo: number) {
  await db`insert into storage.objects (bucket_id, name, metadata, created_at)
    values ('attachments', ${`${userId}/c/${crypto.randomUUID()}.png`},
      jsonb_build_object('size', ${megabytes * MB}::bigint), now() - ${hoursAgo} * interval '1 hour')`;
}

/** Chạy một câu lệnh với tư cách người dùng; trả về số hàng đổi, hoặc lỗi. */
async function as(userId: string, statement: string): Promise<number | string> {
  await db.unsafe(`savepoint s; select set_config('test.uid', '${userId}', true); set local role authenticated`);
  try {
    return (await db.unsafe(statement)).count;
  } catch (error) {
    return (error as Error).message;
  } finally {
    await db.unsafe("rollback to savepoint s");
  }
}
const upload = (userId: string, { folder = userId, metadata = '{"size": 1}' } = {}) =>
  as(userId, `insert into storage.objects (bucket_id, name, metadata)
    values ('attachments', '${folder}/c/${crypto.randomUUID()}.png', '${metadata}')`);

describe("mức tải lên 50 MB trong 24 giờ", () => {
  it("còn chỗ thì nhận, đủ 50 MB thì từ chối, và người khác không bị ảnh hưởng", async () => {
    await seed(USER_A, 49, 1);
    expect(await upload(USER_A)).toBe(1);
    await seed(USER_A, 1, 1);
    expect(await upload(USER_A)).toMatch(/row-level security/);
    expect(await upload(USER_B)).toBe(1);
  });

  it("tính cả tệp đang tới: vừa khít thì nhận, dư một byte thì từ chối", async () => {
    await seed(USER_C, 47, 1);
    expect(await upload(USER_C, { metadata: `{"size": ${3 * MB}}` })).toBe(1);
    expect(await upload(USER_C, { metadata: `{"size": ${3 * MB + 1}}` })).toMatch(/row-level security/);
  });

  it("hết chỗ thì từ chối ngay ở lần hỏi trước khi nạp, lúc chưa biết dung lượng", async () => {
    // Storage hỏi policy hai lần: trước khi nhận tệp (chưa có `size`) và lúc ghi.
    const beforeUpload = { metadata: '{"mimetype": "image/png"}' };
    expect(await upload(USER_C, beforeUpload)).toBe(1);
    await seed(USER_C, 3, 1);
    expect(await upload(USER_C, beforeUpload)).toMatch(/row-level security/);
  });

  it("chạy lại tệp SQL trên một project đã có bản cũ thì hàm cũ biến mất", async () => {
    const functions = await db`select pg_get_function_identity_arguments(oid) as args from pg_proc
      where proname = 'attachment_upload_allowed'`;
    expect(functions.map((row) => row.args)).toEqual(["new_size bigint"]);
  });

  it("tệp cũ hơn 24 giờ không tính", async () => {
    await seed(USER_B, 500, 25);
    expect(await upload(USER_B)).toBe(1);
  });

  it("vẫn không ghi được vào thư mục của người khác", async () => {
    expect(await upload(USER_B, { folder: USER_A })).toMatch(/row-level security/);
  });

  it("không ghi đè được tệp cũ để né mức, nhưng vẫn xoá được tệp của mình", async () => {
    expect(await as(USER_B, `update storage.objects set metadata = '{"size": 5}'`)).toBe(0);
    expect(await as(USER_B, `delete from storage.objects`)).toBe(1);
  });
});
