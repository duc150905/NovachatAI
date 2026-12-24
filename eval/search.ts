import { db } from "@/db";
import { chats } from "@/db/schema";
import type { Scope } from "@/lib/rag/store";
import { ensureTestSchema } from "../tests/helpers/db";

/** Người dùng có sẵn trong database test, xem `tests/helpers/db.ts`. */
export const EVAL_SCOPE: Scope = {
  userId: "11111111-1111-4111-8111-111111111111",
  chatId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
};

/**
 * Phần tìm đoạn lưu vector trong Postgres, nên cấu hình có RAG cần database Docker.
 * Từ chối mọi database khác: script này ghi dữ liệu mẫu vào.
 */
export async function prepareDatabase(): Promise<void> {
  const { hostname } = new URL(process.env.DATABASE_URL ?? "");
  if (!["localhost", "127.0.0.1"].includes(hostname)) {
    throw new Error("Chấm điểm RAG chỉ chạy với database Docker ở máy. Dùng `npm run eval`, đừng gọi tsx trực tiếp.");
  }
  await ensureTestSchema();
  await db.insert(chats).values({ id: EVAL_SCOPE.chatId, userId: EVAL_SCOPE.userId, title: "eval" }).onConflictDoNothing();
}
