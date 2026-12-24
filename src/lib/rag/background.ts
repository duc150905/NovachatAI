import { setTimeout as sleep } from "node:timers/promises";
import { APICallError } from "ai";
import { DOCX_MEDIA_TYPE, extractDocxBodyImages } from "@/lib/docx-text";
import { logError } from "@/lib/error-log";
import { textTokens } from "@/lib/local-context";
import { pdfHasFigures } from "@/lib/pdf-text";
import { consumeEmbedding } from "@/lib/rate-limit";
import { chunkDocument, MAX_CHUNKS } from "./chunk";
import { type Embedder, geminiEmbedder } from "./embed";
import { indexDocument, loadDocument, type Scope } from "./store";
import { filesToSearch, type ReadFile, readFiles, type TurnFile } from "./turn";

/**
 * Nạp tệp dài cho Gemini SAU khi câu trả lời đã gửi xong, để những câu hỏi sau chỉ
 * cần gửi vài đoạn. Không ai chờ việc này: hỏng thì Gemini vẫn đọc cả tệp.
 */

/**
 * Gói miễn phí: 100 đoạn và 30.000 token mỗi phút cho cả app (AI Studio,
 * 24/12/2026). Chừa lại một ít cho câu hỏi của người đang chờ.
 */
const CHUNKS_PER_MINUTE = 80;
const TOKENS_PER_MINUTE = 24_000;
const WINDOW_MS = 61_000;

/** Mỗi việc đang chờ giữ bytes của tệp trong bộ nhớ. Đầy thì câu hỏi sau sẽ nhờ lại. */
const MAX_WAITING = 5;
const MAX_REMEMBERED = 1_000;

/** Đoạn trích chỉ có chữ, nên tệp có hình thì để Gemini đọc bản gốc. */
async function hasFigures({ data, mediaType }: ReadFile): Promise<boolean> {
  if (mediaType === "application/pdf") return pdfHasFigures(data);
  if (mediaType === DOCX_MEDIA_TYPE) return (await extractDocxBodyImages(data)).length > 0;
  return false;
}

/** Chia theo CẢ số đoạn lẫn số token: mỗi chữ số tốn một token, nên bảng số liệu nặng gấp ba. */
function batchesOf(texts: string[]): { texts: string[]; tokens: number }[] {
  const batches: { texts: string[]; tokens: number }[] = [];
  for (const text of texts) {
    const tokens = textTokens(text);
    const last = batches.at(-1);
    if (last && last.texts.length < CHUNKS_PER_MINUTE && last.tokens + tokens <= TOKENS_PER_MINUTE) {
      last.texts.push(text);
      last.tokens += tokens;
    } else {
      batches.push({ texts: [text], tokens });
    }
  }
  return batches;
}

/** Gọi `embedder` đúng nhịp mà gói miễn phí cho phép, tính chung mọi tệp. */
function paced(embedder: Embedder, wait: (ms: number) => Promise<unknown>): Embedder {
  let startedAt = -Infinity;
  let used = { chunks: 0, tokens: 0 };

  const nextWindow = async (ms: number) => {
    if (ms > 0) await wait(ms);
    startedAt = Date.now();
    used = { chunks: 0, tokens: 0 };
  };

  return {
    model: embedder.model,
    async embed(texts, signal, purpose) {
      const vectors: number[][] = [];
      for (const batch of batchesOf(texts)) {
        const left = startedAt + WINDOW_MS - Date.now();
        const isFull =
          used.chunks + batch.texts.length > CHUNKS_PER_MINUTE || used.tokens + batch.tokens > TOKENS_PER_MINUTE;
        if (left <= 0 || isFull) await nextWindow(left);
        used.chunks += batch.texts.length;
        used.tokens += batch.tokens;
        try {
          vectors.push(...(await embedder.embed(batch.texts, signal, purpose)).vectors);
        } catch (error) {
          if (!APICallError.isInstance(error) || error.statusCode !== 429) throw error;
          await nextWindow(WINDOW_MS);
          used = { chunks: batch.texts.length, tokens: batch.tokens };
          vectors.push(...(await embedder.embed(batch.texts, signal, purpose)).vectors);
        }
      }
      return { vectors, tokens: null };
    },
  };
}

/**
 * Hàm trả về không bao giờ ném lỗi. Việc chạy LẦN LƯỢT, nên hai câu hỏi về cùng một
 * tệp không nạp nó hai lần.
 */
export function createBackgroundIndexer(options: { embedder: Embedder; wait?: (ms: number) => Promise<unknown> }) {
  const embedder = paced(options.embedder, options.wait ?? sleep);
  /** Những nhóm tệp đã xét và biết là không nạp được: ngắn, có hình, hoặc quá dài. */
  const unsuitable = new Set<string>();
  const waiting = new Set<string>();
  let queue: Promise<void> = Promise.resolve();

  async function run(scope: Scope, files: TurnFile[], key: string): Promise<void> {
    let isSuitable = false;
    for (const file of filesToSearch(await readFiles(files))) {
      if (await loadDocument(scope, file.path, embedder)) {
        isSuitable = true;
        continue;
      }
      const { length } = chunkDocument(file.text);
      // Chạm trần nghĩa là phần cuối tệp bị bỏ, mà Gemini thì đọc được cả tệp.
      if (length >= MAX_CHUNKS || (await hasFigures(file))) continue;
      isSuitable = true;
      if (await consumeEmbedding(scope.userId, length)) await indexDocument(scope, file.path, file.text, embedder);
    }
    if (isSuitable) return;
    if (unsuitable.size >= MAX_REMEMBERED) unsuitable.clear();
    unsuitable.add(key);
  }

  return function indexInBackground(scope: Scope, files: TurnFile[]): Promise<void> {
    const key = files.map((file) => file.path).join("\n");
    if (unsuitable.has(key) || waiting.has(key) || waiting.size >= MAX_WAITING) return Promise.resolve();
    waiting.add(key);
    queue = queue
      .then(() => run(scope, files, key))
      .catch((error) => logError("rag/background", error, { userId: scope.userId }))
      .finally(() => waiting.delete(key));
    return queue;
  };
}

export const indexInBackground = createBackgroundIndexer({ embedder: geminiEmbedder });
