import { describe, expect, it, vi } from "vitest";
import { generateText, streamText } from "ai";
import type { LanguageModelV3StreamPart } from "@ai-sdk/provider";
import { MockLanguageModelV3 } from "ai/test";
import { IMAGE_TOKENS, textTokens } from "@/lib/local-context";
import { withTokenCount, type TokenCount } from "@/lib/token-count";

/** Bộ đếm bọc quanh model: mỗi lần gọi model báo đúng MỘT lần, dù kết thúc kiểu gì. */

const NO_USAGE = {
  inputTokens: { total: undefined, noCache: undefined, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: undefined, text: undefined, reasoning: undefined },
};

function streaming(parts: LanguageModelV3StreamPart[]) {
  return new MockLanguageModelV3({
    doStream: async () => ({
      stream: new ReadableStream({
        start(controller) {
          parts.forEach((part) => controller.enqueue(part));
          controller.close();
        },
      }),
    }),
  });
}

const text = (delta: string): LanguageModelV3StreamPart[] => [
  { type: "text-start", id: "0" },
  { type: "text-delta", id: "0", delta },
  { type: "text-end", id: "0" },
];

describe("withTokenCount", () => {
  it("nhà cung cấp không báo số token: tự ước tính và đánh dấu", async () => {
    const counts: TokenCount[] = [];
    const model = withTokenCount(
      streaming([
        ...text("Câu trả lời"),
        { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage: NO_USAGE },
      ]),
      (count) => counts.push(count)
    );
    await streamText({ model, prompt: "Câu hỏi" }).consumeStream();
    expect(counts).toEqual([
      { inputTokens: textTokens("Câu hỏi"), cachedInputTokens: 0, outputTokens: textTokens("Câu trả lời"), estimated: true },
    ]);
  });

  it("lấy cả phần đầu vào mà model còn nhớ từ câu trước", async () => {
    const counts: TokenCount[] = [];
    const model = withTokenCount(
      streaming([
        ...text("ok"),
        {
          type: "finish",
          finishReason: { unified: "stop", raw: undefined },
          usage: {
            inputTokens: { total: 10_607, noCache: 35, cacheRead: 10_572, cacheWrite: undefined },
            outputTokens: { total: 140, text: 140, reasoning: 0 },
          },
        },
      ]),
      (count) => counts.push(count)
    );
    await streamText({ model, prompt: "Câu hỏi" }).consumeStream();
    expect(counts).toEqual([
      { inputTokens: 10_607, cachedInputTokens: 10_572, outputTokens: 140, estimated: false },
    ]);
  });

  it("ước tính đầu vào tính cả ảnh và tệp chữ", async () => {
    const counts: TokenCount[] = [];
    await streamText({
      model: withTokenCount(streaming(text("ok")), (count) => counts.push(count)),
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "Xem giúp" },
            { type: "image", image: new Uint8Array([137, 80, 78, 71]), mediaType: "image/png" },
            { type: "file", data: Buffer.from("một hai ba"), mediaType: "text/plain" },
          ],
        },
      ],
    }).consumeStream();
    expect(counts[0].inputTokens).toBe(textTokens("Xem giúp") + IMAGE_TOKENS + textTokens("một hai ba"));
  });

  it("bị từ chối (429) thì không đếm: model chưa chạy", async () => {
    const onCount = vi.fn();
    const model = new MockLanguageModelV3({
      doStream: async () => {
        throw new Error("429");
      },
      doGenerate: async () => {
        throw new Error("429");
      },
    });
    await streamText({ model: withTokenCount(model, onCount), prompt: "x", maxRetries: 0, onError() {} }).consumeStream();
    await generateText({ model: withTokenCount(model, onCount), prompt: "x", maxRetries: 0 }).catch(() => {});
    expect(onCount).not.toHaveBeenCalled();
  });

  // Tài liệu dài mất ~25 giây mới ra chữ đầu tiên, và GPU làm việc suốt lúc đó.
  it("bấm Dừng khi model còn đang đọc câu hỏi: vẫn đếm phần đầu vào", async () => {
    const counts: TokenCount[] = [];
    const stop = new AbortController();
    const model = new MockLanguageModelV3({
      doStream: ({ abortSignal }) =>
        new Promise((_, reject) => {
          abortSignal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
    });
    const done = streamText({
      model: withTokenCount(model, (count) => counts.push(count)),
      prompt: "Câu hỏi",
      abortSignal: stop.signal,
    }).consumeStream();
    setTimeout(() => stop.abort(), 10);
    await done;
    expect(counts).toEqual([{ inputTokens: textTokens("Câu hỏi"), cachedInputTokens: 0, outputTokens: 0, estimated: true }]);
  });

  it("đã ngắt từ trước khi gọi thì không đếm gì", async () => {
    const onCount = vi.fn();
    const model = new MockLanguageModelV3({
      doStream: async () => {
        throw new DOMException("aborted", "AbortError");
      },
    });
    await streamText({
      model: withTokenCount(model, onCount),
      prompt: "x",
      abortSignal: AbortSignal.abort(),
    }).consumeStream();
    expect(onCount).not.toHaveBeenCalled();
  });
});
