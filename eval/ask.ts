import path from "node:path";
import { convertToModelMessages, streamText, type ModelMessage, type UIMessage } from "ai";
import { inlineFileParts } from "@/lib/attachment-bytes";
import { languageModelFor, localModelMessages, pickActiveModel } from "@/lib/model-provider";
import { MODEL_TIERS, type ModelChainLink, type ModelTier } from "@/lib/models";
import { indexInBackground } from "@/lib/rag/background";
import { type Embedder, geminiEmbedder, novaEmbedder } from "@/lib/rag/embed";
import type { TurnFile } from "@/lib/rag/turn";
import { buildSystemPrompt } from "@/lib/system-prompt";
import { DOCUMENTS, readDocument } from "./documents";
import { pagesInPrompt, type Question } from "./grade";
import { rephraseForDocument } from "@/lib/rag/rephrase";
import { EVAL_SCOPE } from "./search";

/**
 * - `nova`: tệp dài bị cắt từ đầu, như app trước khi có RAG.
 * - `nova-rag`: như app hiện tại.
 * - `gemini`: đọc cả tệp, như app ở câu hỏi đầu tiên về một tệp.
 * - `gemini-rag`: như app ở những câu sau, khi tệp dài đã được nạp xong.
 * - `nova-khong-tep`: không đưa tài liệu, để biết model đã thuộc sẵn bao nhiêu câu.
 */
export const CONFIGS = ["nova", "nova-rag", "gemini", "gemini-rag", "nova-khong-tep"] as const;
export type Config = (typeof CONFIGS)[number];

export type Row = {
  id: string;
  config: Config;
  model: string;
  answer: string;
  /** Đọc tệp, nạp đoạn (lần đầu) và tìm, trước khi gọi model. Các lượt chạy trước 23/12/2026 chiều không có. */
  prepareMs?: number;
  firstTextMs: number;
  /** Khác `stop` là câu trả lời bị ngừng giữa chừng. Các lượt chạy đầu không ghi. */
  finishReason?: string;
  totalMs: number;
  inputTokens: number;
  outputTokens: number;
  /** Phần đầu vào model đã đọc sẵn từ lượt trước. Lớn thì thời gian chờ ngắn giả. */
  cachedTokens: number;
  pagesSent: number[];
};

const TIER: Record<Config, ModelTier> = {
  nova: "local",
  "nova-rag": "local",
  gemini: "fast",
  "gemini-rag": "fast",
  "nova-khong-tep": "local",
};
const EMBEDDER: Partial<Record<Config, Embedder>> = { "nova-rag": novaEmbedder, "gemini-rag": geminiEmbedder };

export const usesSearch = (config: Config) => config in EMBEDDER;

/** Đường dẫn Storage giả, đúng khuôn mà app nhận. */
function storagePath(doc: string): string {
  const number = String(Object.keys(DOCUMENTS).indexOf(doc) + 1).padStart(12, "0");
  return `${EVAL_SCOPE.userId}/${EVAL_SCOPE.chatId}/00000000-0000-4000-8000-${number}${path.extname(doc)}`;
}

/**
 * Dựng đúng thứ app gửi cho model khi người dùng đính tệp vào câu hỏi đầu tiên,
 * bằng CHÍNH các hàm của app. Chỉ khác ở chỗ tệp đọc từ đĩa thay vì từ Storage.
 */
export async function buildPrompt(
  config: Config,
  q: Question
): Promise<{ link: ModelChainLink; system: string; messages: ModelMessage[] }> {
  const tier = TIER[config];
  const selected = MODEL_TIERS[tier].chain[0];
  const system = buildSystemPrompt(null);

  const parts: UIMessage["parts"] = [{ type: "text", text: q.question }];
  const { mediaType } = DOCUMENTS[q.doc];
  const file = storagePath(q.doc);
  if (config !== "nova-khong-tep") {
    parts.unshift({ type: "file", mediaType, filename: q.doc, url: `/api/attachments/${file}` });
  }
  const embedder = EMBEDDER[config];
  const isLocal = selected.provider === "ollama";
  let notIndexed: TurnFile[] = [];
  const inline = () =>
    inlineFileParts(
      [{ id: q.id, role: "user", parts }],
      new Map([[file, { data: readDocument(q.doc), mediaType }]]),
      {
        forLocalModel: isLocal ? { question: q.question } : undefined,
        search: embedder && {
          question: q.question,
          scope: EVAL_SCOPE,
          embedder,
          rephrase: isLocal
            ? (query: string) => rephraseForDocument(query, { userId: EVAL_SCOPE.userId })
            : undefined,
          indexLater: isLocal ? undefined : (files) => void (notIndexed = files),
        },
      }
    );
  let inlined = await inline();
  if (notIndexed.length > 0) {
    // App nạp sau khi trả lời câu đầu. Ở đây nạp ngay, để chấm đúng những câu sau.
    await indexInBackground(EVAL_SCOPE, notIndexed);
    inlined = await inline();
  }
  const converted = await convertToModelMessages(inlined);

  const link = pickActiveModel(tier, selected, converted, false);
  if (link.provider !== "ollama") return { link, system, messages: converted };
  return {
    link,
    system,
    messages: localModelMessages(converted, {
      keepImages: link.acceptsImages === true,
      systemChars: system.length,
    }),
  };
}

/** Mọi chữ trong các tin nhắn, kể cả chữ nằm trong tệp dạng văn bản. */
export function promptText(messages: ModelMessage[]): string {
  const out: string[] = [];
  for (const { content } of messages) {
    if (typeof content === "string") {
      out.push(content);
      continue;
    }
    for (const part of content) {
      if (part.type === "text") out.push(part.text);
      if (part.type === "file" && part.mediaType.startsWith("text/")) {
        out.push(Buffer.from(String(part.data).split(",").at(-1)!, "base64").toString("utf8"));
      }
    }
  }
  return out.join("\n");
}

export async function ask(config: Config, q: Question): Promise<Row> {
  const preparing = Date.now();
  const { link, system, messages } = await buildPrompt(config, q);
  const started = Date.now();
  let firstTextMs = 0;
  let answer = "";
  let failure: unknown;
  const result = streamText({
    model: languageModelFor(link),
    system,
    messages,
    // Tự thử lại ở run.ts: SDK thử lại ngầm thì thời gian đo được bị sai.
    maxRetries: 0,
    onError: ({ error }) => {
      failure = error;
    },
  });
  for await (const text of result.textStream) {
    if (answer === "" && text !== "") firstTextMs = Date.now() - started;
    answer += text;
  }
  if (failure) throw failure;
  const usage = await result.usage;
  const finishReason = await result.finishReason;
  const raw = await result.rawFinishReason;
  return {
    id: q.id,
    config,
    model: link.id,
    answer,
    prepareMs: started - preparing,
    firstTextMs,
    finishReason: finishReason === "stop" ? finishReason : `${finishReason} (${raw})`,
    totalMs: Date.now() - started,
    inputTokens: usage.inputTokens ?? 0,
    outputTokens: usage.outputTokens ?? 0,
    cachedTokens: usage.inputTokenDetails.cacheReadTokens ?? 0,
    pagesSent: pagesInPrompt(promptText(messages)),
  };
}
