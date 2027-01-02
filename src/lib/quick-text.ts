import { google } from "@ai-sdk/google";
import { generateText } from "ai";
import { logError } from "./error-log";
import { withTokenCount } from "./token-count";
import { recordTokenUsage } from "./token-usage";

/**
 * KHÔNG dùng chung `TITLE_MODEL` (gemini-3.1-flash-lite): đo ngày 29/12/2026, model đó
 * có 10 trên 39 lượt quá 3 giây, model này 1 trên 32.
 */
const MODEL = "gemini-3.5-flash-lite";
const TIMEOUT_MS = 3_000;

/**
 * Nhờ Gemini viết lại một câu để đem đi tìm, người dùng đang chờ. Trả dòng đầu tiên,
 * có thể rỗng. `null` khi hỏng hoặc quá 3 giây: KHÔNG BAO GIỜ ném lỗi, vì thiếu bước
 * này thì vẫn tìm được bằng câu gốc.
 */
export async function quickText(
  prompt: string,
  { context, userId, signal }: { context: string; userId: string; signal?: AbortSignal }
): Promise<string | null> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  try {
    let tokenWrite: Promise<void> | undefined;
    const { text } = await generateText({
      model: withTokenCount(google(MODEL), (count) => {
        tokenWrite = recordTokenUsage({ userId, kind: "search", model: MODEL, ...count });
      }),
      maxRetries: 0,
      temperature: 0,
      abortSignal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      prompt,
    });
    await tokenWrite;
    return text.trim().split("\n")[0].replace(/^["'“”]+|["'“”]+$/g, "").trim();
  } catch (error) {
    // Người dùng bấm Dừng thì không phải lỗi.
    if (!signal?.aborted) await logError(context, error, { userId });
    return null;
  }
}
