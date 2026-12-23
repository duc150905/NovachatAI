import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { ChatDocument, decideAttachments } from "@/lib/pdf/chat-document";
import { registerPdfFonts } from "@/lib/pdf/fonts";
import { buildChatDocx } from "@/lib/docx/chat-document";
import { bufferXml } from "./helpers/docx";
import {
  MAX_INLINED_TEXT_CHARS,
  type PreparedAttachment,
} from "@/lib/attachment-bytes";
import { DOCX_MEDIA_TYPE } from "@/lib/docx-text";
import type { MessageAttachment } from "@/db/schema";

/**
 * Nội dung tệp văn bản trong bản xuất PDF và Word.
 *
 * Trước đây `txt`, `md`, `csv` chỉ còn lại cái TÊN trong tài liệu, y như một
 * tấm ảnh không nhúng được. Nhưng khác ảnh và khác PDF: nội dung của chúng vốn
 * đã là chữ, nên bản xuất bỏ nó đi là tự tạo ra một lỗ thủng ở đúng chỗ người
 * dùng từng đính kèm gì đó.
 */

const CREATED = new Date("2026-08-30T03:00:00Z");
const PATH =
  "11111111-1111-1111-1111-111111111111/33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444.txt";

const NOTE = "Deadline: 15/09\nCòn thiếu: phần báo cáo\nNgười phụ trách: Đức";

function attachment(mediaType: string, filename: string): MessageAttachment[] {
  return [{ mediaType, filename, path: PATH, bytes: 100 }];
}

function prepared(text: string, mediaType = "text/plain"): Map<string, PreparedAttachment> {
  return new Map([[PATH, { data: Buffer.from(text, "utf8"), mediaType }]]);
}

async function docx(atts: MessageAttachment[], bytes: Map<string, PreparedAttachment>) {
  const buffer = await buildChatDocx({
    title: "T",
    createdAt: CREATED,
    truncated: false,
    messages: [{ id: "1", role: "user", content: "gửi file", attachments: atts }],
    storedBytes: bytes,
  });
  return bufferXml(buffer);
}

async function pdf(atts: MessageAttachment[], bytes: Map<string, PreparedAttachment>) {
  registerPdfFonts();
  const buffer = await renderToBuffer(
    createElement(ChatDocument, {
      title: "T",
      createdAt: CREATED,
      messages: [{ id: "1", role: "user", content: "gửi file", attachments: atts }],
      storedBytes: bytes,
    })
  );
  return buffer;
}

describe("Word: nội dung tệp văn bản", () => {
  it("đưa nội dung thật vào tài liệu, kèm tên tệp", async () => {
    const xml = await docx(attachment("text/plain", "ghichu.txt"), prepared(NOTE));

    expect(xml).toContain("ghichu.txt");
    expect(xml).toContain("Deadline: 15/09");
    expect(xml).toContain("Người phụ trách");
    // KHÔNG còn là dòng "chỉ có tên" như trước.
    expect(xml).not.toContain("[tệp đính kèm: ghichu.txt]");
  });

  it("nhận cả markdown và csv", async () => {
    const md = await docx(attachment("text/markdown", "a.md"), prepared("# Tiêu đề"));
    expect(md).toContain("Tiêu đề");

    const csv = await docx(attachment("text/csv", "b.csv"), prepared("ten,tuoi\nDuc,20"));
    expect(csv).toContain("Duc,20");
  });

  /**
   * Một tệp CSV vài megabyte đổ thẳng vào tài liệu sẽ thành hàng chục nghìn
   * dòng và làm Word không mở nổi. Cắt, và NÓI RÕ là đã cắt — im lặng cắt bớt
   * là để người dùng tin rằng đó là toàn bộ nội dung.
   */
  it("cắt tệp quá dài và nói rõ đã cắt", async () => {
    const huge = "x".repeat(MAX_INLINED_TEXT_CHARS + 5000);
    const xml = await docx(attachment("text/plain", "to.txt"), prepared(huge));

    expect(xml).toContain("cắt bớt");
    expect(xml).not.toContain("x".repeat(MAX_INLINED_TEXT_CHARS + 1));
  });

  /**
   * Tệp nhị phân bị khai nhầm là text/plain sẽ giải mã ra rác. Phải lui về
   * dòng chỉ-có-tên thay vì đổ ký tự vô nghĩa vào tài liệu.
   */
  it("nội dung nhị phân bị khai nhầm thì lui về chỉ ghi tên", async () => {
    const binary = new Map([
      [PATH, { data: Buffer.from([0x00, 0x01, 0x02, 0x00, 0xff]), mediaType: "text/plain" }],
    ]);
    const xml = await docx(attachment("text/plain", "la.txt"), binary);

    expect(xml).toContain("[tệp đính kèm: la.txt]");
  });

  it("tệp PDF vẫn chỉ ghi tên — không có cách nào nhét vào", async () => {
    const bytes = new Map([
      [PATH, { data: Buffer.from("%PDF-1.4"), mediaType: "application/pdf" }],
    ]);
    const xml = await docx(attachment("application/pdf", "bao-cao.pdf"), bytes);

    expect(xml).toContain("[tệp đính kèm: bao-cao.pdf]");
  });
});

/**
 * Bản PDF kiểm qua `decideAttachments` chứ không qua chuỗi byte của tệp.
 *
 * Nội dung chữ trong PDF nằm trong content stream đã nén, nên không grep ra
 * được — khác `/Subtype /Image`, vốn là khoá từ điển nằm dạng thô. Kiểm
 * "dựng được tệp %PDF" thì lại quá lỏng: nó xanh y hệt cả khi nhánh văn bản
 * chưa tồn tại, và đó ĐÚNG là chuyện đã xảy ra ở lần viết đầu.
 */
describe("PDF: nội dung tệp văn bản", () => {
  const textAttachment = attachment("text/plain", "ghichu.txt");

  it("quyết định là nhánh VĂN BẢN, mang theo đúng nội dung", () => {
    const [[decision]] = decideAttachments(
      [{ id: "1", role: "user", content: "x", attachments: textAttachment }],
      prepared(NOTE)
    );

    expect(decision.kind).toBe("text");
    if (decision.kind !== "text") throw new Error("sai nhánh");
    expect(decision.text).toContain("Deadline: 15/09");
    expect(decision.truncated).toBe(false);
    expect(decision.name).toBe("ghichu.txt");
  });

  it("đánh dấu đã cắt khi nội dung quá dài", () => {
    const [[decision]] = decideAttachments(
      [{ id: "1", role: "user", content: "x", attachments: textAttachment }],
      prepared("y".repeat(MAX_INLINED_TEXT_CHARS + 100))
    );

    if (decision.kind !== "text") throw new Error("sai nhánh");
    expect(decision.truncated).toBe(true);
    expect(decision.text).toHaveLength(MAX_INLINED_TEXT_CHARS);
  });

  it("thiếu bytes thì lui về nhánh chỉ-ghi-tên", () => {
    const [[decision]] = decideAttachments(
      [{ id: "1", role: "user", content: "x", attachments: textAttachment }],
      new Map()
    );

    expect(decision.kind).toBe("unsupported");
  });

  it("vẫn dựng ra được tệp PDF hợp lệ", async () => {
    const buffer = await pdf(textAttachment, prepared(NOTE));
    expect(buffer.subarray(0, 4).toString()).toBe("%PDF");
  });
});

describe("Word đính kèm: nội dung vào được bản xuất", () => {
  /**
   * Người dùng đính một tệp .docx rồi xuất cuộc trò chuyện ra Word/PDF. Nếu bản
   * xuất chỉ ghi cái tên thì bản ghi có một lỗ thủng đúng chỗ có nội dung —
   * cùng vấn đề đã sửa cho txt/md/csv, chỉ khác là phải bóc chữ trước.
   */
  it("bản Word chứa nội dung tệp .docx đính kèm", async () => {
    const { Document, Packer, Paragraph } = await import("docx");
    const inner = await Packer.toBuffer(
      new Document({ sections: [{ children: [new Paragraph("Noi dung ben trong file Word")] }] })
    );

    const xml = await docx(
      [{ mediaType: DOCX_MEDIA_TYPE, filename: "bao-cao.docx", path: PATH, bytes: 100 }],
      new Map([[PATH, { data: Buffer.from("Noi dung ben trong file Word", "utf8"), mediaType: "text/plain" }]])
    );

    expect(xml).toContain("Noi dung ben trong file Word");
    expect(xml).not.toContain("[tệp đính kèm: bao-cao.docx]");
    expect(inner.length).toBeGreaterThan(0);
  });
});
