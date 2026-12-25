import { wrapLanguageModel } from "ai";
import type { ChatModel } from "./model-provider";
import { IMAGE_TOKENS, textTokens } from "./local-context";

export type TokenCount = {
  inputTokens: number;
  /**
   * Phần của `inputTokens` mà model còn nhớ từ câu trước nên không phải đọc lại.
   * 0 khi nhà cung cấp không báo, kể cả lúc bấm Dừng.
   */
  cachedInputTokens: number;
  outputTokens: number;
  estimated: boolean;
};

type Middleware = Parameters<typeof wrapLanguageModel>[0]["middleware"];
type OneMiddleware = Exclude<Middleware, unknown[]>;
type CallOptions = Parameters<NonNullable<OneMiddleware["wrapStream"]>>[0]["params"];
type Usage = Awaited<
  ReturnType<Parameters<NonNullable<OneMiddleware["wrapGenerate"]>>[0]["doGenerate"]>
>["usage"];

/**
 * Bọc một model để biết mỗi lần gọi tốn bao nhiêu token. `onCount` được gọi
 * ĐÚNG MỘT LẦN cho mỗi lần model thật sự chạy.
 *
 * Đặt ở tầng model chứ không dùng `onFinish`/`onAbort` của `streamText`: chỉ ở
 * đây mới thấy đủ cả ba kết cục — xong, bị ngắt, đứt giữa chừng — và cùng một
 * hàm dùng được cho lượt đặt tên. `onAbort` không nói model đã viết được gì.
 *
 * Nhà cung cấp chỉ báo số token ở phần CUỐI luồng. Không có phần đó thì ước tính
 * từ chữ và đánh dấu `estimated`.
 */
export function withTokenCount(model: ChatModel, onCount: (count: TokenCount) => void) {
  const settle = (params: CallOptions, output: string, usage?: Usage) => {
    const input = usage?.inputTokens.total;
    const out = usage?.outputTokens.total;
    onCount({
      inputTokens: input ?? promptTokens(params.prompt),
      cachedInputTokens: usage?.inputTokens.cacheRead ?? 0,
      outputTokens: out ?? textTokens(output),
      estimated: input === undefined || out === undefined,
    });
  };

  return wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: "v3",

      wrapGenerate: async ({ doGenerate, params }) => {
        const result = await doGenerate();
        const text = result.content.map((part) => (part.type === "text" ? part.text : "")).join("");
        settle(params, text, result.usage);
        return result;
      },

      wrapStream: async ({ doStream, params }) => {
        const sent = !params.abortSignal?.aborted;
        let result: Awaited<ReturnType<typeof doStream>>;
        try {
          result = await doStream();
        } catch (error) {
          // Bấm Dừng khi model còn đang đọc câu hỏi: đã tốn phần đầu vào. Mọi
          // lỗi khác ở đây (429, 503) là bị từ chối, model chưa chạy.
          if (sent && params.abortSignal?.aborted) settle(params, "");
          throw error;
        }

        let output = "";
        let usage: Usage | undefined;
        let settled = false;
        const settleOnce = () => {
          if (settled) return;
          settled = true;
          settle(params, output, usage);
        };

        // Tự đọc từng phần thay vì `TransformStream`: khi luồng gốc báo lỗi
        // (chính là lúc bấm Dừng), `flush` của nó không chạy.
        const reader = result.stream.getReader();
        return {
          ...result,
          stream: new ReadableStream({
            async pull(controller) {
              try {
                const { done, value } = await reader.read();
                if (done) {
                  settleOnce();
                  controller.close();
                  return;
                }
                if (value.type === "text-delta" || value.type === "reasoning-delta") {
                  output += value.delta;
                }
                // Chốt sổ TRƯỚC khi chuyển phần cuối đi, để route kịp chờ lệnh ghi.
                if (value.type === "finish") {
                  usage = value.usage;
                  settleOnce();
                }
                controller.enqueue(value);
              } catch (error) {
                settleOnce();
                // Bấm Dừng: để SDK tự nhận ra lệnh ngắt.
                if (params.abortSignal?.aborted) {
                  controller.error(error);
                  return;
                }
                // Đứt kết nối giữa câu (GPU chết, rớt mạng). Ném tiếp thì cả
                // luồng vỡ và `onError` của route KHÔNG chạy: không ghi lỗi,
                // app vẫn tin GPU còn thức. Đưa nó thành một phần lỗi bình
                // thường thì mọi xử lý sẵn có đều chạy.
                controller.enqueue({ type: "error", error });
                controller.close();
              }
            },
            cancel(reason) {
              settleOnce();
              return reader.cancel(reason);
            },
          }),
        };
      },
    },
  });
}

/**
 * Ước tính token đầu vào. Dùng tỉ lệ đo trên model tự host; với Gemini thì chỉ
 * gần đúng, và PDF gửi thẳng cho Gemini chỉ tính bằng một tấm ảnh vì ở đây
 * không biết nó có mấy trang.
 */
function promptTokens(prompt: CallOptions["prompt"]): number {
  let tokens = 0;
  for (const message of prompt) {
    if (typeof message.content === "string") {
      tokens += textTokens(message.content);
      continue;
    }
    for (const part of message.content) {
      if (part.type === "text") tokens += textTokens(part.text);
      else if (part.type === "file") {
        const isText = part.mediaType.startsWith("text/") && !(part.data instanceof URL);
        tokens += isText ? textTokens(decodeText(part.data as string | Uint8Array)) : IMAGE_TOKENS;
      }
    }
  }
  return tokens;
}

function decodeText(data: string | Uint8Array): string {
  return (typeof data === "string" ? Buffer.from(data, "base64") : Buffer.from(data)).toString("utf8");
}
