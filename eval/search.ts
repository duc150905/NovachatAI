import { setTimeout as sleep } from "node:timers/promises";
import { google } from "@ai-sdk/google";
import { embedMany } from "ai";
import { db } from "@/db";
import { chats, EMBEDDING_DIMENSIONS } from "@/db/schema";
import type { Embedder } from "@/lib/rag/embed";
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

/** Gói miễn phí cho 100 đoạn mỗi phút, tính chung cả app. */
const GEMINI_CHUNKS_PER_MINUTE = 90;
let windowStart = 0;
let used = 0;

async function takeQuota(count: number): Promise<void> {
  if (Date.now() - windowStart > 61_000) {
    windowStart = Date.now();
    used = 0;
  }
  if (used + count > GEMINI_CHUNKS_PER_MINUTE) {
    await sleep(windowStart + 61_000 - Date.now());
    windowStart = Date.now();
    used = 0;
  }
  used += count;
}

/** Embedding của Gemini, CHỈ để thử trong script này: app không dùng. */
export const geminiEmbedder: Embedder = {
  model: "gemini-embedding-2",
  async embed(texts) {
    // Model này nhận nhiệm vụ qua lời dặn trong chữ. Câu hỏi luôn đi một mình, còn
    // tài liệu phải tìm thì dài, nên không bao giờ chỉ có một đoạn.
    const values =
      texts.length === 1
        ? [`task: question answering | query: ${texts[0]}`]
        : texts.map((text) => `title: none | text: ${text}`);
    const vectors: number[][] = [];
    for (let start = 0; start < values.length; start += GEMINI_CHUNKS_PER_MINUTE) {
      const batch = values.slice(start, start + GEMINI_CHUNKS_PER_MINUTE);
      await takeQuota(batch.length);
      const { embeddings } = await embedMany({
        model: google.embeddingModel("gemini-embedding-2"),
        values: batch,
        maxRetries: 0,
        providerOptions: { google: { outputDimensionality: EMBEDDING_DIMENSIONS } },
      });
      vectors.push(...embeddings);
    }
    return { vectors, tokens: null };
  },
};
