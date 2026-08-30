import { describe, expect, it } from "vitest";
import { buildChatDocx, type DocxMessage } from "@/lib/docx/chat-document";
import JSZip from "jszip";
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

  /**
   * Đây là điểm của cả bước 5: ảnh nằm trên Storage, bytes đã được route tải
   * sẵn, và nó phải được NHÚNG THẬT chứ không lui về dòng chữ.
   *
   * Bài ngay dưới là mặt còn lại — không có bytes thì phải lui về chữ. Hai bài
   * đi theo cặp: chỉ một mình bài nào cũng xanh được với một cách cài đặt sai.
   */
  it("ảnh dạng Storage CÓ bytes tải sẵn thì được nhúng thật", async () => {
    const path =
      "11111111-1111-1111-1111-111111111111/33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444.png";
    const buffer = await buildChatDocx({
      title: "T",
      createdAt: CREATED,
      truncated: false,
      messages: [
        message({
          attachments: [{ mediaType: "image/png", filename: "anh.png", path, bytes: 70 }],
        }),
      ],
      storedBytes: new Map([
        [path, { data: Buffer.from(PNG_1X1.split(",")[1], "base64"), mediaType: "image/png" }],
      ]),
    });
    const xml = await bufferXml(buffer);

    expect(xml).toContain("<w:drawing>");
    expect(xml).not.toContain("[ảnh quá lớn, không nhúng: anh.png]");
  });


  it("ảnh webp (đã đổi sang PNG) được nhúng thật vào tài liệu", async () => {
    const path =
      "11111111-1111-1111-1111-111111111111/33333333-3333-3333-3333-333333333333/55555555-5555-5555-5555-555555555555.webp";
    const buffer = await buildChatDocx({
      title: "T",
      createdAt: CREATED,
      truncated: false,
      messages: [
        message({
          attachments: [
            { mediaType: "image/webp", filename: "anh.webp", path, bytes: 70 },
          ],
        }),
      ],
      storedBytes: new Map([
        [path, { data: Buffer.from(PNG_1X1.split(",")[1], "base64"), mediaType: "image/png" }],
      ]),
    });
    const xml = await bufferXml(buffer);

    expect(xml).toContain("<w:drawing>");
    expect(xml).not.toContain("[tệp đính kèm: anh.webp]");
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
    expect(styles).toMatch(/w:line="336"/);
  });

  it("khai cỡ chữ mặc định, không để Word tự đoán", async () => {
    const buffer = await buildChatDocx({
      title: "T",
      createdAt: CREATED,
      messages: [message()],
      truncated: false,
    });
    const styles = await stylesXml(buffer);
    expect(styles).toContain('<w:sz w:val="24"');
    expect(styles).toContain('w:ascii="Be Vietnam Pro"');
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

describe("font nhúng trong tệp", () => {
  /**
   * Docx chỉ ghi TÊN font, không mang theo chữ — nên nếu không nhúng, tệp trông
   * ra sao là tuỳ máy người mở. Người dùng thật mô tả kết quả của việc đó:
   * "trong word nhìn nhỏ với font chữ nhìn xấu quá".
   *
   * Bài test này canh việc font bị rơi mất. Nó KHÔNG canh được việc Word dựng
   * ra sao — không có Word ở đây — chỉ canh rằng chữ thật sự nằm trong tệp.
   */
  it("chèn thật sự các tệp font vào trong .docx", async () => {
    const buffer = await buildChatDocx({
      title: "Bàn về Next.js",
      createdAt: CREATED,
      messages: [message()],
      truncated: false,
    });
    const zip = await JSZip.loadAsync(buffer);
    // Bỏ mục THƯ MỤC: zip liệt kê cả `word/fonts/` như một mục riêng, và nó
    // không kết thúc bằng .odttf — lần viết đầu quên chỗ này và bài test đỏ
    // dù việc nhúng font hoàn toàn đúng.
    const fontParts = Object.keys(zip.files).filter(
      (n) => n.startsWith("word/fonts/") && !zip.files[n].dir
    );

    // Word đòi font nhúng ở dạng .odttf (bản làm rối của TTF), không phải .ttf.
    expect(fontParts.length).toBeGreaterThan(0);
    expect(fontParts.every((n) => n.endsWith(".odttf"))).toBe(true);

    const fontTable = await zip.file("word/fontTable.xml")!.async("string");
    expect(fontTable).toContain("Be Vietnam Pro");
    // Thiếu thẻ embed thì tệp font nằm trong zip mà Word không dùng tới.
    expect(fontTable).toMatch(/embed(Regular|Bold|Italic|BoldItalic)/);
  });

  /**
   * Cỡ chữ thân bài là 24 nửa-điểm = 12pt. Trước là 22 (11pt) và bị chê nhỏ.
   *
   * Kèm luôn một phép so bắt buộc: Heading4 KHÔNG được nhỏ hơn thân bài. Nâng
   * cỡ thân bài mà quên nâng các cấp tiêu đề là cách rất dễ để tạo ra một tài
   * liệu có "tiêu đề" nhỏ hơn chữ thường mà không ai để ý.
   */
  it("thân bài 12pt, và không cấp tiêu đề nào nhỏ hơn thân bài", async () => {
    const buffer = await buildChatDocx({
      title: "Bàn về Next.js",
      createdAt: CREATED,
      messages: [message()],
      truncated: false,
    });
    const styles = await stylesXml(buffer);

    expect(styles).toMatch(/w:sz w:val="24"/);

    // Tách theo TỪNG khối <w:style>, không quét cả tệp bằng một regex trải dài.
    // `w:sz` còn được dùng cho ĐỘ DÀY ĐƯỜNG KẺ của bảng, nên một regex nhảy từ
    // styleId tới `w:sz` gần nhất sẽ tóm nhầm bề dày viền — lần viết đầu đọc ra
    // số 20 và bài test đỏ vì lý do chẳng liên quan gì tới cỡ chữ.
    const headingSizes = styles
      .split("<w:style ")
      .filter((block) => /w:styleId="Heading\d"/.test(block))
      .map((block) => {
        const found = /<w:sz w:val="(\d+)"/.exec(block);
        return found ? Number(found[1]) : null;
      })
      .filter((size): size is number => size !== null);

    expect(headingSizes.length).toBeGreaterThan(0);
    for (const size of headingSizes) {
      expect(size).toBeGreaterThanOrEqual(24);
    }
  });
});
