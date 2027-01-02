import { readFileSync } from "node:fs";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeTestDb, ensureTestSchema } from "./helpers/db";
import { TEST_DATABASE_URL } from "./setup";

/**
 * Người có mật khẩu và khoá anon gọi thẳng được API của Supabase, không qua app. Ở đó
 * chỉ có policy chặn, nên bài này hỏi database bằng đúng vai trò `authenticated`.
 *
 * Mọi thứ nằm trong một transaction và được rollback.
 */
const ON = "11111111-1111-4111-8111-111111111111";
const OFF = "22222222-2222-4222-8222-222222222222";
const TABLES = ["chats", "messages", "shared_chats", "user_settings"];
const chatOf = (userId: string) => userId.replace(/^.{8}/, "cccccccc");

const db = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} });

beforeAll(async () => {
  await ensureTestSchema();
  const storage = readFileSync("docs/supabase-storage-setup.sql", "utf8").replace(/^(begin|commit);\s*$/gm, "");
  await db.unsafe("begin");
  await db.unsafe(`
    create role anon;
    create or replace function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create or replace function auth.jwt() returns jsonb language sql stable
      as $$ select jsonb_build_object('aal', current_setting('test.aal', true)) $$;
    create table storage.buckets (id text primary key, name text, public boolean,
      file_size_limit bigint, allowed_mime_types text[]);
    create function storage.foldername(name text) returns text[] language sql immutable
      as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
    truncate storage.objects, chats, user_settings cascade;
    alter table storage.objects add column created_at timestamptz default now();
    alter table storage.objects enable row level security;
    grant usage on schema storage, auth, public to authenticated;
    grant select, insert, update, delete on storage.objects, ${TABLES.join(", ")} to authenticated;
    insert into auth.mfa_factors values ('${ON}', 'verified'), ('${OFF}', 'unverified');
  `);
  await db.unsafe(storage);
  for (const user of [ON, OFF]) {
    await db.unsafe(`
      insert into chats (id, user_id, title) values ('${chatOf(user)}', '${user}', 'a');
      insert into messages (id, chat_id, role, content) values ('m-${user}', '${chatOf(user)}', 'user', 'a');
      insert into shared_chats (id, user_id, chat_id, title, messages)
        values ('${user}', '${user}', '${chatOf(user)}', 'a', '[]');
      insert into user_settings (user_id) values ('${user}');
      insert into storage.objects (bucket_id, name, metadata)
        values ('attachments', '${user}/c/a.png', '{"size": 1}');
    `);
  }
});
afterAll(async () => {
  await db.unsafe("rollback");
  await db.end();
  await closeTestDb();
});

/** Số hàng câu lệnh chạm tới, hoặc lỗi, khi chạy với tư cách người dùng. */
async function as(userId: string, aal: "aal1" | "aal2", statement: string): Promise<number | string> {
  await db.unsafe(`savepoint s; select set_config('test.uid', '${userId}', true), set_config('test.aal', '${aal}', true);
    set local role authenticated`);
  try {
    return (await db.unsafe(statement)).count;
  } catch (error) {
    return (error as Error).message;
  } finally {
    await db.unsafe("rollback to savepoint s");
  }
}

describe("policy của xác thực 2 lớp", () => {
  it.each([...TABLES, "storage.objects"])("%s: mới qua mật khẩu thì không thấy gì, nhập mã xong thì thấy", async (table) => {
    expect(await as(ON, "aal1", `select 1 from ${table}`)).toBe(0);
    expect(await as(ON, "aal2", `select 1 from ${table}`)).toBe(1);
  });

  it.each([...TABLES, "storage.objects"])("%s: người không bật, hoặc mới quét mã dở, vẫn dùng như cũ", async (table) => {
    expect(await as(OFF, "aal1", `select 1 from ${table}`)).toBe(1);
  });

  it("mới qua mật khẩu thì cũng không ghi, không xoá được", async () => {
    const insertChat = `insert into chats (user_id, title) values ('${ON}', 'b')`;
    const upload = `insert into storage.objects (bucket_id, name, metadata)
      values ('attachments', '${ON}/c/b.png', '{"size": 1}')`;
    for (const statement of [insertChat, upload]) {
      expect(await as(ON, "aal1", statement)).toMatch(/row-level security/);
      expect(await as(ON, "aal2", statement)).toBe(1);
    }
    for (const table of ["chats", "storage.objects"]) {
      expect(await as(ON, "aal1", `delete from ${table}`)).toBe(0);
      expect(await as(ON, "aal2", `delete from ${table}`)).toBe(1);
    }
  });

  it("qua hai lớp vẫn không thấy dữ liệu của người khác", async () => {
    expect(await as(ON, "aal2", `select 1 from chats where user_id = '${OFF}'`)).toBe(0);
  });
});
