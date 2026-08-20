import {
  AlignmentType,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TextRun,
} from "docx";
import type { MessageAttachment } from "@/db/schema";
import { attachmentUrlBytes } from "@/lib/attachments";
import { PDF_TIMEZONE } from "@/lib/pdf/chat-document";
import { NUMBERING_CONFIG, renderMarkdownToDocx } from "./markdown-to-docx";
import { DOCX_STYLES, ROLE_STYLE_ID } from "./styles";

export type DocxMessage = {
  id: string;
  role: string;
  content: string;
  attachments?: MessageAttachment[] | null;
};

/**
 * Trần dung lượng ảnh NHÚNG vào tài liệu — trần cho ĐẦU RA, không phải đầu vào.
 * Toàn bộ `attachments` đã nằm trong bộ nhớ trước khi hàm này chạy; trần cho
 * bước đọc là MAX_EXPORTED_MESSAGES trong route. Giữ đúng con số của bản PDF.
 */
const MAX_EMBEDDED_IMAGE_BYTES = 10 * 1024 * 1024;

// Giữ đúng danh sách của bản PDF để hai tệp xuất ra khớp nhau về việc ảnh nào
// được nhúng và ảnh nào chỉ còn lại tên.
const RENDERABLE_MEDIA_TYPES = ["image/jpeg", "image/png"];

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "long",
    timeZone: PDF_TIMEZONE,
  }).format(date);
}

/** data URL → Buffer. Trả về null nếu chuỗi không đúng dạng. */
function dataUrlToBuffer(url: string): Buffer | null {
  const comma = url.indexOf(",");
  if (!url.startsWith("data:") || comma === -1) return null;
  try {
    return Buffer.from(url.slice(comma + 1), "base64");
  } catch {
    return null;
  }
}

function noteParagraph(text: string, centered = false): Paragraph {
  return new Paragraph({
    ...(centered ? { alignment: AlignmentType.CENTER } : {}),
    children: [new TextRun({ text, italics: true })],
  });
}

export async function buildChatDocx({
  title,
  createdAt,
  messages,
  truncated,
}: {
  title: string;
  createdAt: Date;
  messages: DocxMessage[];
  truncated: boolean;
}): Promise<Buffer> {
  // Bộ đếm sống ở phạm vi TÀI LIỆU, không phải từng tin nhắn: hai tin nhắn cùng
  // cấp instance sẽ làm danh sách của tin nhắn sau đếm tiếp tin nhắn trước.
  const listInstance = { next: 1 };
  let embeddedBytes = 0;

  const children: (Paragraph | Table)[] = [
    new Paragraph({ text: title, heading: HeadingLevel.TITLE }),
    noteParagraph(formatDate(createdAt)),
  ];

  if (messages.length === 0) {
    children.push(noteParagraph("Cuộc trò chuyện này chưa có tin nhắn nào."));
  }

  for (const message of messages) {
    children.push(
      new Paragraph({
        style: ROLE_STYLE_ID,
        children: [
          new TextRun({
            text: message.role === "user" ? "Người dùng:" : "NovaChat:",
          }),
        ],
      })
    );

    for (const attachment of message.attachments ?? []) {
      const name = attachment.filename ?? "tệp đính kèm";

      if (!RENDERABLE_MEDIA_TYPES.includes(attachment.mediaType)) {
        children.push(noteParagraph(`[tệp đính kèm: ${name}]`));
        continue;
      }

      const bytes = attachmentUrlBytes(attachment.url);
      const data = dataUrlToBuffer(attachment.url);

      if (!data || embeddedBytes + bytes > MAX_EMBEDDED_IMAGE_BYTES) {
        children.push(noteParagraph(`[ảnh quá lớn, không nhúng: ${name}]`));
        continue;
      }

      embeddedBytes += bytes;
      children.push(
        new Paragraph({
          children: [
            new ImageRun({
              type: attachment.mediaType === "image/png" ? "png" : "jpg",
              data,
              // Kích thước cố định thay vì đo ảnh: đo được kích thước thật cần
              // giải mã ảnh ở server, tốn CPU cho một tệp xuất ra để đọc. 400px
              // bề ngang vừa khổ A4 với lề mặc định.
              transformation: { width: 400, height: 300 },
            }),
          ],
        })
      );
    }

    if (message.content.trim()) {
      children.push(...renderMarkdownToDocx(message.content, listInstance));
    }
  }

  if (truncated) {
    children.push(
      noteParagraph("Cuộc trò chuyện quá dài — tệp này chỉ chứa phần đầu.", true)
    );
  }

  const doc = new Document({
    title,
    // Không khai style thì tệp sinh ra KHÔNG có lấy một thẻ <w:spacing> nào —
    // Word hiện đúng thứ tệp nói, và thứ tệp nói là "các đoạn dính liền nhau".
    styles: DOCX_STYLES,
    // Cấu hình đánh số lấy từ chính module dựng (markdown-to-docx), không khai
    // lại ở đây: hai chỗ khai riêng sẽ lệch nhau lúc nào không hay, và biểu
    // hiện là danh sách đánh số mất sạch số mà không báo lỗi gì.
    numbering: NUMBERING_CONFIG,
    sections: [{ children }],
  });

  return Packer.toBuffer(doc);
}
