import { describe, expect, it } from "vitest";
import type { ModelMessage } from "ai";
import { pickActiveModel } from "@/lib/model-provider";
import { MODEL_TIERS } from "@/lib/models";

const text: ModelMessage[] = [{ role: "user", content: "chào" }];
const withImage: ModelMessage[] = [
  {
    role: "user",
    content: [
      { type: "text", text: "đây là gì" },
      { type: "file", mediaType: "image/png", data: "data:image/png;base64,AAAA" },
    ],
  },
];

describe("pickActiveModel", () => {
  const nova = MODEL_TIERS.local.chain[0];
  const code = MODEL_TIERS["local-code"].chain[0];

  it("lượt chữ thường giữ model đã chọn", () => {
    expect(pickActiveModel("local", nova, text, false)).toBe(nova);
    expect(pickActiveModel("local-code", code, text, false)).toBe(code);
  });

  it("có ảnh gần đây thì sang model nhìn ảnh", () => {
    expect(pickActiveModel("local", nova, withImage, false).id).toBe("qwen3-vl:8b-instruct");
  });

  it("Nova Code có kết quả tìm web thì sang qwen3", () => {
    expect(pickActiveModel("local-code", code, text, true).id).toBe("qwen3:14b");
  });

  it("vừa có ảnh vừa có web thì ảnh được ưu tiên", () => {
    expect(pickActiveModel("local-code", code, withImage, true).id).toBe("qwen3-vl:8b-instruct");
  });

  // Bậc vẫn là "local" nhưng GPU chết nên lượt này đã chuyển sang Gemini.
  it("đã rơi sang Gemini thì không quay lại model tự host", () => {
    const gemini = MODEL_TIERS.fast.chain[0];
    expect(pickActiveModel("local", gemini, withImage, true)).toBe(gemini);
  });
});
