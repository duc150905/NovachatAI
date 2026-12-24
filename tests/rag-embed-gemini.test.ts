import { MockEmbeddingModelV3 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { geminiEmbedder } from "@/lib/rag/embed";

const state = vi.hoisted(() => ({ calls: [] as { values: string[]; providerOptions?: unknown }[], size: 1024 }));
vi.mock("@ai-sdk/google", () => ({
  google: {
    embeddingModel: (modelId: string) =>
      new MockEmbeddingModelV3({
        modelId,
        maxEmbeddingsPerCall: 100,
        doEmbed: async ({ values, providerOptions }) => {
          state.calls.push({ values, providerOptions });
          return { embeddings: values.map(() => Array(state.size).fill(0.5)), warnings: [] };
        },
      }),
  },
}));
beforeEach(() => {
  state.calls = [];
  state.size = 1024;
});

describe("geminiEmbedder", () => {
  // Model này nhận nhiệm vụ qua lời dặn trong chữ. Nhầm lời dặn thì vẫn ra vector,
  // chỉ là tìm kém đi mà không có gì báo.
  it("dặn khác nhau cho câu hỏi và cho tài liệu, kể cả khi tài liệu chỉ có một đoạn", async () => {
    await geminiEmbedder.embed(["Nghỉ mấy ngày?"], undefined, "question");
    await geminiEmbedder.embed(["Điều 115"]);
    expect(state.calls.map((call) => call.values)).toEqual([
      ["task: question answering | query: Nghỉ mấy ngày?"],
      ["title: none | text: Điều 115"],
    ]);
    expect(state.calls[0].providerOptions).toEqual({ google: { outputDimensionality: 1024 } });
  });

  it("không có số token để báo, nên để chỗ gọi tự ước lượng", async () => {
    expect((await geminiEmbedder.embed(["a", "b"])).tokens).toBeNull();
  });

  it("báo lỗi khi vector sai số chiều", async () => {
    state.size = 768;
    await expect(geminiEmbedder.embed(["a"])).rejects.toThrow("768");
  });
});
