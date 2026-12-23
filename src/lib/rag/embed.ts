import { embedMany } from "ai";
import { EMBEDDING_DIMENSIONS } from "@/db/schema";
import { embeddingModelFor, LOCAL_EMBEDDING_MODEL } from "@/lib/model-provider";

/** Đổi chữ thành vector. Tách ra kiểu riêng để thay được model khác, và để test không cần GPU. */
export type Embedder = {
  /** Ghi kèm mỗi tài liệu: vector của hai model không so được với nhau. */
  model: string;
  /** `tokens` là `null` khi server không báo. Ném lỗi khi hỏng, quá giờ hoặc `signal` bị ngắt. */
  embed(texts: string[], signal?: AbortSignal): Promise<{ vectors: number[][]; tokens: number | null }>;
};

/** Số đoạn mỗi lần gọi. Chia lô để bấm Dừng giữa một tệp dài thì phần còn lại không chạy nữa. */
export const EMBED_BATCH = 64;

type Limits = {
  /** Một lô lâu hơn chừng này nghĩa là GPU đang hỏng, không phải đang chậm. */
  batchMs: number;
  /** Cả tệp. Người dùng đang ngồi chờ câu trả lời trong lúc này. */
  totalMs: number;
};

/** Quá giờ thì ném lỗi, và chỗ gọi chuyển sang tìm theo từ khoá. */
export function createNovaEmbedder(limits: Limits = { batchMs: 20_000, totalMs: 60_000 }): Embedder {
  return {
    model: LOCAL_EMBEDDING_MODEL.id,
    async embed(texts, signal) {
      const total = AbortSignal.timeout(limits.totalMs);
      const vectors: number[][] = [];
      let tokens: number | null = 0;

      for (let start = 0; start < texts.length; start += EMBED_BATCH) {
        const { embeddings, usage } = await embedMany({
          model: embeddingModelFor(LOCAL_EMBEDDING_MODEL),
          values: texts.slice(start, start + EMBED_BATCH),
          maxRetries: 1,
          abortSignal: AbortSignal.any([total, AbortSignal.timeout(limits.batchMs), ...(signal ? [signal] : [])]),
        });
        vectors.push(...embeddings);
        tokens = tokens === null || !Number.isFinite(usage.tokens) ? null : tokens + usage.tokens;
      }

      const wrong = vectors.find((vector) => vector.length !== EMBEDDING_DIMENSIONS);
      if (wrong || vectors.length !== texts.length) {
        throw new Error(
          `Embedding trả về ${vectors.length}/${texts.length} vector, số chiều ${wrong?.length ?? EMBEDDING_DIMENSIONS}, cần ${EMBEDDING_DIMENSIONS}`
        );
      }
      return { vectors, tokens };
    },
  };
}

export const novaEmbedder = createNovaEmbedder();
