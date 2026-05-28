import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is missing from environment variables");
}

// Cấu hình postgres client.
// Thiết lập prepare: false cực kỳ quan trọng khi kết nối tới Supabase qua Transaction Pooler (PgBouncer),
// giúp tránh lỗi liên quan đến prepared statements trong môi trường Serverless.
const client = postgres(process.env.DATABASE_URL, { prepare: false });

export const db = drizzle(client, { schema });
export type DbType = typeof db;
