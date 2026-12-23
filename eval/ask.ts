import { convertToModelMessages, streamText, type FileUIPart, type ModelMessage } from "ai";
import { filePartsForModel } from "@/lib/attachment-bytes";
import { languageModelFor, localModelMessages, pickActiveModel } from "@/lib/model-provider";
import { MODEL_TIERS, type ModelChainLink, type ModelTier } from "@/lib/models";
import { buildSystemPrompt } from "@/lib/system-prompt";
import { DOCUMENTS, readDocument } from "./documents";
import { pagesInPrompt, type Question } from "./grade";

/** `nova-khong-tep`: hỏi Nova mà không đưa tài liệu, để biết model đã thuộc sẵn bao nhiêu câu. */
export const CONFIGS = ["nova", "gemini", "nova-khong-tep"] as const;
export type Config = (typeof CONFIGS)[number];

export type Row = {
  id: string;
  config: Config;
  model: string;
  answer: string;
  firstTextMs: number;
  totalMs: number;
  inputTokens: number;
  outputTokens: number;
  /** Phần đầu vào model đã đọc sẵn từ lượt trước. Lớn thì thời gian chờ ngắn giả. */
  cachedTokens: number;
  pagesSent: number[];
};

const TIER: Record<Config, ModelTier> = { nova: "local", gemini: "fast", "nova-khong-tep": "local" };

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

  const parts = [];
  if (config !== "nova-khong-tep") {
    const { mediaType } = DOCUMENTS[q.doc];
    const part: FileUIPart = { type: "file", mediaType, filename: q.doc, url: "" };
    const options = selected.provider === "ollama" ? { forLocalModel: { question: q.question } } : {};
    parts.push(...(await filePartsForModel(part, { data: readDocument(q.doc), mediaType }, options)));
  }
  const converted = await convertToModelMessages([
    { role: "user", parts: [...parts, { type: "text", text: q.question }] },
  ]);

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
  return {
    id: q.id,
    config,
    model: link.id,
    answer,
    firstTextMs,
    totalMs: Date.now() - started,
    inputTokens: usage.inputTokens ?? 0,
    outputTokens: usage.outputTokens ?? 0,
    cachedTokens: usage.inputTokenDetails.cacheReadTokens ?? 0,
    pagesSent: pagesInPrompt(promptText(messages)),
  };
}
