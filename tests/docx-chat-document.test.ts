import { describe, expect, it } from "vitest";
import { buildChatDocx, type DocxMessage } from "@/lib/docx/chat-document";
import { bufferXml, stylesXml } from "./helpers/docx";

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


  /**
   * PNG 1x1 hợp lệ. Phải là ảnh THẬT chứ không phải base64 bừa: đường nhúng
   * gọi `readImageSize` để đọc kích thước từ phần đầu tệp, nên một chuỗi rác
   * sẽ rơi xuống nhánh "không nhúng được" và bài test bên dưới sẽ xanh vì lý do
   * hoàn toàn sai.
   */
  const PNG_1X1 =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

  /**
   * Hai bài dưới đây khoá lại lời hứa của bước 3 trong việc chuyển đính kèm
   * sang Storage: đính kèm dạng CŨ phải nhúng y như trước, còn dạng MỚI thì
   * lui về dòng chữ chứ không được làm vỡ tài liệu.
   *
   * Trước chúng, KHÔNG bài test nào đi qua nhánh nhúng ảnh của docx — bài duy
   * nhất có đính kèm dùng tệp PDF, tức là luôn rẽ sang nhánh "không phải ảnh".
   * Nghĩa là cả đường nhúng ảnh từng có thể hỏng mà suite vẫn xanh.
   */
  it("ảnh dạng data URL cũ vẫn được nhúng thật vào tài liệu", async () => {
    const xml = await xmlOf([
      message({ attachments: [{ mediaType: "image/png", filename: "anh.png", url: PNG_1X1 }] }),
    ]);
    // `<w:drawing>` chỉ xuất hiện khi có ảnh thật được đóng vào tài liệu.
    expect(xml).toContain("<w:drawing>");
    expect(xml).not.toContain("[tệp đính kèm: anh.png]");
  });

  it("ảnh dạng Storage lui về dòng chữ, không làm vỡ tài liệu", async () => {
    const xml = await xmlOf([
      message({
        attachments: [
          {
            mediaType: "image/png",
            filename: "anh.png",
            path: "11111111-1111-1111-1111-111111111111/33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444.png",
            bytes: 1024,
          },
        ],
      }),
    ]);
    expect(xml).toContain("anh.png");
    expect(xml).not.toContain("<w:drawing>");
    // Phần còn lại của tin nhắn vẫn phải nguyên vẹn.
    expect(xml).toContain("xin chào");
  });

  it("KHÔNG chép emoji đi mất — khác bản PDF", async () => {
    const xml = await xmlOf([message({ content: "xong rồi 🎉" })]);
    expect(xml).toContain("🎉");
  });
});

describe("khoảng cách và kiểu chữ", () => {
  it("có khai giãn cách — bản xuất đầu tiên KHÔNG có thẻ nào và bị chê là chật", async () => {
    const buffer = await buildChatDocx({
      title: "T",
      createdAt: CREATED,
      messages: [message({ content: "đoạn một\n\nđoạn hai" })],
      truncated: false,
    });
    // Giãn cách mặc định nằm ở styles.xml chứ không phải trên từng đoạn trong
    // document.xml — đó là cách docx khai "mặc định cho cả tài liệu". Bản xuất
    // đầu tiên không có style nào nên cũng không có thẻ này ở đâu cả.
    const styles = await stylesXml(buffer);
    expect(styles).toContain("<w:spacing");
    expect(styles).toMatch(/w:line="276"/);
  });

  it("khai cỡ chữ mặc định, không để Word tự đoán", async () => {
    const buffer = await buildChatDocx({
      title: "T",
      createdAt: CREATED,
      messages: [message()],
      truncated: false,
    });
    const styles = await stylesXml(buffer);
    expect(styles).toContain('<w:sz w:val="22"');
    expect(styles).toContain('w:ascii="Calibri"');
  });

  it("mỗi dòng trong khối code KHÔNG lĩnh khoảng cách dưới của đoạn thường", async () => {
    const buffer = await buildChatDocx({
      title: "T",
      createdAt: CREATED,
      messages: [message({ content: "```ts\nmot();\nhai();\nba();\n```" })],
      truncated: false,
    });
    const doc = await bufferXml(buffer);
    const styles = await stylesXml(buffer);
    // Ba dòng mã phải mang style riêng...
    expect((doc.match(/w:val="NcCode"/g) ?? []).length).toBe(3);
    // ...và style đó phải đặt khoảng cách dưới về 0, nếu không cả khối giãn đôi.
    expect(styles).toMatch(/NcCode[\s\S]*?w:after="0"/);
  });

  it("nhãn lượt nói có khoảng trống phía TRÊN để tách hai lượt", async () => {
    const buffer = await buildChatDocx({
      title: "T",
      createdAt: CREATED,
      messages: [message()],
      truncated: false,
    });
    const styles = await stylesXml(buffer);
    expect(styles).toMatch(/NcRole[\s\S]*?w:before="360"/);
  });
});
