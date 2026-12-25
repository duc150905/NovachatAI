import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is missing from environment variables");
}

// Cấu hình postgres client.
// Thiết lập prepare: false cực kỳ quan trọng khi kết nối tới Supabase qua Transaction Pooler (PgBouncer),
// giúp tránh lỗi liên quan đến prepared statements trong môi trường Serverless.
const connect = (url: string) => postgres(url, { prepare: false });

/**
 * Dev server nạp lại tệp này sau mỗi lần sửa code, còn nhóm kết nối cũ thì không ai
 * đóng: mỗi lần sửa mất thêm 10-20 kết nối, tới 200 là Supabase từ chối. `globalThis`
 * sống qua các lần nạp lại nên giữ nhóm cũ ở đó. Bản chạy thật không nạp lại code.
 *
 * Giữ kèm URL: .env.local đổi thì phải nối sang database mới.
 */
const devGlobal = globalThis as typeof globalThis & {
  devDb?: { url: string; client: ReturnType<typeof connect> };
};

function devClient(url: string) {
  if (devGlobal.devDb?.url !== url) {
    void devGlobal.devDb?.client.end();
    devGlobal.devDb = { url, client: connect(url) };
  }
  return devGlobal.devDb.client;
}

const url = process.env.DATABASE_URL;
const client = process.env.NODE_ENV === "production" ? connect(url) : devClient(url);

export const db = drizzle(client, { schema });
export type DbType = typeof db;
