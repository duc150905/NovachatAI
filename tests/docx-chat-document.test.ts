import { describe, expect, it } from "vitest";
import { buildChatDocx, type DocxMessage } from "@/lib/docx/chat-document";
import { bufferXml } from "./helpers/docx";

const CREATED = new Date("2026-08-20T03:00:00Z");

function message(over: Partial<DocxMessage> = {}): DocxMessage {
  return { id: "m1", role: "user", content: "xin chào", ...over };
}

async function xmlOf(messages: DocxMessage[], truncated = false) {
  const buffer = await buildChatDocx({
    title: "Bàn về Next.js",
    createdAt: CREATED,
    messages,
    truncated,
  });
  return bufferXml(buffer);
}

describe("buildChatDocx", () => {
  it("mở đầu bằng tiêu đề và ngày", async () => {
    const xml = await xmlOf([message()]);
    expect(xml).toContain("Bàn về Next.js");
    expect(xml).toContain("2026");
  });

  it("phân biệt được lượt của người và của máy", async () => {
    const xml = await xmlOf([
      message({ id: "m1", role: "user", content: "câu hỏi" }),
      message({ id: "m2", role: "assistant", content: "câu trả lời" }),
    ]);
    expect(xml).toContain("Người dùng:");
    expect(xml).toContain("NovaChat:");
  });

  it("hai tin nhắn có danh sách đánh số KHÔNG dùng chung dãy số", async () => {
    const xml = await xmlOf([
      message({ id: "m1", role: "user", content: "1. a\n2. b" }),
      message({ id: "m2", role: "assistant", content: "1. c\n2. d" }),
    ]);
    const numIds = [...xml.matchAll(/<w:numId w:val="(\d+)"/g)].map((m) => m[1]);
    expect(numIds.length).toBeGreaterThan(0);
    expect(new Set(numIds).size).toBeGreaterThan(1);
  });

  it("đoạn chat rỗng vẫn ra tài liệu đọc được, có lời giải thích", async () => {
    const xml = await xmlOf([]);
    expect(xml).toContain("chưa có tin nhắn nào");
  });

  it("nói rõ khi cuộc trò chuyện bị cắt bớt", async () => {
    const xml = await xmlOf([message()], true);
    expect(xml).toContain("chỉ chứa phần đầu");
  });

  it("tệp đính kèm không phải ảnh chỉ còn lại tên, không làm vỡ tài liệu", async () => {
    const xml = await xmlOf([
      message({
        attachments: [{ mediaType: "application/pdf", filename: "bao-cao.pdf", url: "data:application/pdf;base64,AAAA" }],
      }),
    ]);
    expect(xml).toContain("bao-cao.pdf");
    expect(xml).toContain("xin chào");
  });

  it("KHÔNG chép emoji đi mất — khác bản PDF", async () => {
    const xml = await xmlOf([message({ content: "xong rồi 🎉" })]);
    expect(xml).toContain("🎉");
  });
});
