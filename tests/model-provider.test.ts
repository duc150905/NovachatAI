import { ANSWER_RESERVE_TOKENS, CHARS_PER_TOKEN, IMAGE_TOKENS, LOCAL_CONTEXT_TOKENS } from "@/lib/local-context";
import { describe, expect, it } from "vitest";
import type { ModelMessage } from "ai";
import {
  hasRecentImage,
  languageModelFor,
  localModelMessages,
  RECENT_IMAGE_TURNS,
} from "@/lib/model-provider";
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

const PNG = { type: "file" as const, mediaType: "image/png", filename: "anh.png", data: "AAAA" };

function userParts(message: ModelMessage) {
  return message.content as Exclude<ModelMessage["content"], string>;
}

describe("localModelMessages — model chỉ đọc chữ", () => {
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

  const result = localModelMessages(messages, { keepImages: false });
  const parts = userParts(result[1]);

  it("đổi PDF và ảnh thành ghi chú có tên tệp", () => {
    expect(parts[1]).toMatchObject({ type: "text" });
    expect(JSON.stringify(parts[1])).toContain("bao-cao.pdf");
    expect(parts[3]).toMatchObject({ type: "text" });
  });

  it("giữ nguyên tệp chữ — provider tự giải mã chúng", () => {
    expect(parts[2]).toEqual(expect.objectContaining({ type: "file", mediaType: "text/plain" }));
  });

  it("không đụng tới tin nhắn hệ thống và trợ lý", () => {
    expect(result[0]).toBe(messages[0]);
    expect(result[2]).toBe(messages[2]);
  });
});

describe("localModelMessages — model nhìn ảnh", () => {
  // Ba lượt hỏi, mỗi lượt một ảnh. Chỉ RECENT_IMAGE_TURNS lượt cuối giữ ảnh.
  const messages: ModelMessage[] = [
    { role: "user", content: [{ type: "text", text: "lượt 1" }, { ...PNG, filename: "cu.png" }] },
    { role: "assistant", content: "ok" },
    { role: "user", content: [{ type: "text", text: "lượt 2" }, { ...PNG, filename: "giua.png" }] },
    { role: "assistant", content: "ok" },
    {
      role: "user",
      content: [
        { type: "text", text: "lượt 3" },
        { ...PNG, filename: "moi.png" },
        { type: "file", mediaType: "application/pdf", filename: "hong.pdf", data: "AAAA" },
      ],
    },
  ];
  const result = localModelMessages(messages, { keepImages: true });

  it("giữ ảnh của các lượt gần nhất", () => {
    expect(RECENT_IMAGE_TURNS).toBe(2);
    expect(userParts(result[2])[1]).toMatchObject({ type: "file", filename: "giua.png" });
    expect(userParts(result[4])[1]).toMatchObject({ type: "file", filename: "moi.png" });
  });

  // Mỗi ảnh ~1100 token trong ngữ cảnh 4096: giữ hết là tràn.
  it("ảnh cũ hơn thành ghi chú mời gửi lại", () => {
    const old = userParts(result[0])[1];
    expect(old).toMatchObject({ type: "text" });
    expect(JSON.stringify(old)).toContain("cu.png");
    expect(JSON.stringify(old)).toContain("gửi lại");
  });

  it("PDF không bóc được chữ vẫn thành ghi chú, kể cả với model nhìn ảnh", () => {
    expect(userParts(result[4])[2]).toMatchObject({ type: "text" });
  });
});

describe("hasRecentImage", () => {
  const text = (t: string): ModelMessage => ({ role: "user", content: [{ type: "text", text: t }] });
  const withImage: ModelMessage = { role: "user", content: [{ type: "text", text: "ảnh" }, PNG] };
  const reply: ModelMessage = { role: "assistant", content: "ok" };

  it("có ảnh ở lượt vừa gửi", () => {
    expect(hasRecentImage([withImage])).toBe(true);
  });

  // Câu hỏi tiếp theo về ảnh vừa gửi vẫn phải tới model nhìn được ảnh.
  it("có ảnh ở lượt ngay trước đó", () => {
    expect(hasRecentImage([withImage, reply, text("còn dòng 3?")])).toBe(true);
  });

  // Một ảnh cũ không được giữ mọi câu hỏi chữ về sau trên model chậm.
  it("ảnh đã cũ hơn RECENT_IMAGE_TURNS lượt thì không", () => {
    expect(hasRecentImage([withImage, reply, text("a"), reply, text("b")])).toBe(false);
  });

  it("không có ảnh thì không", () => {
    expect(hasRecentImage([text("xin chào")])).toBe(false);
  });
});

describe("localModelMessages — ngân sách ảnh", () => {
  const img = (name: string) => ({ ...PNG, filename: name });
  const turn = (text: string, names: string[]): ModelMessage => ({
    role: "user",
    content: [{ type: "text", text }, ...names.map(img)],
  });

  /** Số ký tự chữ chiếm vừa đủ để chỉ còn chỗ cho MỘT ảnh rưỡi, tức là một. */
  const ONE_SLOT_CHARS = Math.floor(
    (LOCAL_CONTEXT_TOKENS - ANSWER_RESERVE_TOKENS - 1.5 * IMAGE_TOKENS) * CHARS_PER_TOKEN
  );

  it("chữ ngắn: giữ cả hai ảnh", () => {
    const out = localModelMessages([turn("so sánh", ["a.png", "b.png"])], { keepImages: true });
    expect(userParts(out[0]).filter((p) => p.type === "file")).toHaveLength(2);
  });

  it("chữ dài: chỉ giữ ảnh đầu, ảnh sau thành ghi chú nói rõ lý do", () => {
    const out = localModelMessages([turn("x".repeat(ONE_SLOT_CHARS), ["a.png", "b.png", "c.png"])], {
      keepImages: true,
    });
    const parts = userParts(out[0]);
    expect(parts[1]).toMatchObject({ type: "file", filename: "a.png" });
    expect(parts[2]).toMatchObject({ type: "text" });
    expect(JSON.stringify(parts[2])).toContain("b.png");
    expect(JSON.stringify(parts[2])).toContain("vài ảnh mỗi lượt");
  });

  it("system prompt dài cũng ăn vào ngân sách", () => {
    const out = localModelMessages([turn("so sánh", ["a.png", "b.png"])], {
      keepImages: true,
      systemChars: ONE_SLOT_CHARS,
    });
    expect(userParts(out[0]).filter((p) => p.type === "file")).toHaveLength(1);
  });

  // Đã chuyển sang model nhìn ảnh mà không gửi tấm nào thì chuyển làm gì.
  it("luôn giữ ít nhất một ảnh, kể cả khi chữ đã đầy", () => {
    const out = localModelMessages([turn("x".repeat(ONE_SLOT_CHARS * 2), ["a.png", "b.png"])], { keepImages: true });
    expect(userParts(out[0]).filter((p) => p.type === "file")).toHaveLength(1);
  });

  it("ưu tiên ảnh của lượt mới nhất", () => {
    const out = localModelMessages(
      [turn("x".repeat(ONE_SLOT_CHARS / 2), ["cu.png"]), { role: "assistant", content: "ok" }, turn("x".repeat(ONE_SLOT_CHARS / 2), ["moi.png"])],
      { keepImages: true }
    );
    expect(userParts(out[2])[1]).toMatchObject({ type: "file", filename: "moi.png" });
    expect(userParts(out[0])[1]).toMatchObject({ type: "text" });
  });
});
