import { describe, expect, it } from "vitest";
import type { ModelMessage } from "ai";
import { languageModelFor, textOnlyMessages } from "@/lib/model-provider";
import { MODEL_TIERS } from "@/lib/models";

describe("languageModelFor", () => {
  it("mắt xích Gemini đi qua provider Google", () => {
    const model = languageModelFor(MODEL_TIERS.fast.chain[0]);
    expect(typeof model === "object" && model.provider).toMatch(/google/);
  });

  it("mắt xích local đi qua provider Ollama với đúng id", () => {
    const link = MODEL_TIERS.local.chain[0];
    const model = languageModelFor(link);
    expect(typeof model === "object" && model.provider).toMatch(/^ollama/);
    expect(typeof model === "object" && model.modelId).toBe(link.id);
  });
});

describe("textOnlyMessages", () => {
  const messages: ModelMessage[] = [
    { role: "system", content: "hệ thống" },
    {
      role: "user",
      content: [
        { type: "text", text: "tóm tắt giúp" },
        { type: "file", mediaType: "application/pdf", filename: "bao-cao.pdf", data: "AAAA" },
        { type: "file", mediaType: "text/plain", filename: "ghi-chu.txt", data: "AAAA" },
        { type: "image", image: "AAAA", mediaType: "image/png" },
      ],
    },
    { role: "assistant", content: "đã rõ" },
  ];

  const result = textOnlyMessages(messages);
  const userParts = result[1].content as Exclude<ModelMessage["content"], string>;

  it("đổi PDF và ảnh thành ghi chú có tên tệp", () => {
    expect(userParts[1]).toMatchObject({ type: "text" });
    expect(JSON.stringify(userParts[1])).toContain("bao-cao.pdf");
    expect(userParts[3]).toMatchObject({ type: "text" });
  });

  it("giữ nguyên tệp chữ — provider tự giải mã chúng", () => {
    expect(userParts[2]).toEqual(
      expect.objectContaining({ type: "file", mediaType: "text/plain" })
    );
  });

  it("không đụng tới tin nhắn hệ thống và trợ lý", () => {
    expect(result[0]).toBe(messages[0]);
    expect(result[2]).toBe(messages[2]);
  });
});
