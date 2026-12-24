import { google } from "@ai-sdk/google";
import { embedMany } from "ai";
import { EMBEDDING_DIMENSIONS } from "@/db/schema";
import { embeddingModelFor, LOCAL_EMBEDDING_MODEL } from "@/lib/model-provider";

/** Đổi chữ thành vector. Tách ra kiểu riêng để thay được model khác, và để test không cần GPU. */
export type Embedder = {
  /** Ghi kèm mỗi tài liệu: vector của hai model không so được với nhau. */
  model: string;
  /** `tokens` là `null` khi server không báo. Ném lỗi khi hỏng, quá giờ hoặc `signal` bị ngắt. */
  embed(
    texts: string[],
    signal?: AbortSignal,
    purpose?: EmbedPurpose
  ): Promise<{ vectors: number[][]; tokens: number | null }>;
};

/** Mặc định là `document`. `bge-m3` không phân biệt, Gemini thì có. */
export type EmbedPurpose = "document" | "question";

/** Vector sai cỡ mà lọt xuống dưới thì hỏng ở câu INSERT, xa chỗ gây ra nó. */
function checkVectors(vectors: number[][], expected: number) {
  const wrong = vectors.find((vector) => vector.length !== EMBEDDING_DIMENSIONS);
  if (wrong || vectors.length !== expected) {
    throw new Error(
      `Embedding trả về ${vectors.length}/${expected} vector, số chiều ${wrong?.length ?? EMBEDDING_DIMENSIONS}, cần ${EMBEDDING_DIMENSIONS}`
    );
  }
}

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

      checkVectors(vectors, texts.length);
      return { vectors, tokens };
    },
  };
}

export const novaEmbedder = createNovaEmbedder();

const GEMINI_EMBEDDING_MODEL = "gemini-embedding-2";
/** Có người đang chờ câu hỏi: lâu hơn chừng này thì đọc cả tệp còn nhanh hơn. */
const GEMINI_TIMEOUT_MS = { question: 5_000, document: 60_000 };

/**
 * Embedding cho hai bậc Gemini. KHÔNG tự thử lại và không tự giãn nhịp: gói miễn phí
 * chỉ cho 100 đoạn mỗi phút, việc đó `background.ts` lo.
 */
export const geminiEmbedder: Embedder = {
  model: GEMINI_EMBEDDING_MODEL,
  async embed(texts, signal, purpose = "document") {
    const { embeddings } = await embedMany({
      model: google.embeddingModel(GEMINI_EMBEDDING_MODEL),
      // Model này nhận nhiệm vụ qua lời dặn trong chữ, không qua `taskType`.
      values: texts.map((text) =>
        purpose === "question" ? `task: question answering | query: ${text}` : `title: none | text: ${text}`
      ),
      maxRetries: 0,
      abortSignal: AbortSignal.any([AbortSignal.timeout(GEMINI_TIMEOUT_MS[purpose]), ...(signal ? [signal] : [])]),
      providerOptions: { google: { outputDimensionality: EMBEDDING_DIMENSIONS } },
    });
    checkVectors(embeddings, texts.length);
    // Google không báo số token của embedding.
    return { vectors: embeddings, tokens: null };
  },
};
