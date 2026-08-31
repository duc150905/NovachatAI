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
import type { MessageAttachment, MessageSource } from "@/db/schema";
import {
  attachmentBuffer,
  decodeTextAttachment,
  INLINABLE_TEXT_TYPES,
  MAX_EMBEDDED_IMAGE_BYTES,
  type PreparedAttachment,
} from "@/lib/attachment-bytes";
import { PDF_TIMEZONE } from "@/lib/pdf/chat-document";
import { fitImage, readImageSize } from "./image-size";
import { NUMBERING_CONFIG, renderMarkdownToDocx } from "./markdown-to-docx";
import { loadDocxFonts } from "./fonts";
import { CODE_STYLE_ID, DOCX_STYLES, ROLE_STYLE_ID } from "./styles";

export type DocxMessage = {
  id: string;
  role: string;
  content: string;
  attachments?: MessageAttachment[] | null;
  /** Nguồn tra cứu web. Thiếu hoặc rỗng thì không in mục Nguồn nào. */
  sources?: MessageSource[] | null;
};

/**
 * Trần dung lượng ảnh NHÚNG vào tài liệu — trần cho ĐẦU RA, không phải đầu vào.
 * Toàn bộ `attachments` đã nằm trong bộ nhớ trước khi hàm này chạy; trần cho
 * bước đọc là MAX_EXPORTED_MESSAGES trong route. Giữ đúng con số của bản PDF.
 */
// Trần dung lượng ảnh nhúng nay khai ở @/lib/attachment-bytes, dùng chung với
// bản PDF và với ngân sách tải về — xem lý do ở đó.

// Những kiểu CÓ THỂ đưa vào tài liệu — không phải những kiểu nhúng thẳng được.
//
// react-pdf và docx đều chỉ đọc PNG với JPEG. webp có mặt ở đây vì bước chuẩn
// bị bytes đã đổi nó sang PNG trước khi tới đây (xem lib/attachment-bytes.ts),
// và hàng trong database vẫn ghi "image/webp" nên phép lọc này phải nhận nó.
//
// Thiếu webp ở danh sách thì tấm ảnh bị loại NGAY TẠI ĐÂY, trước khi phần đổi
// định dạng kịp chạy — và cả bản sửa nhìn như đã xong trong khi không làm gì cả.
//
// Ba kiểu còn lại của ACCEPTED_FILE_TYPES (pdf, txt, markdown, csv) vẫn chỉ còn
// lại cái tên: chúng không phải ảnh, và không được để một tệp lạ làm hỏng cả
// tài liệu.
const RENDERABLE_MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp"];

/**
 * Khung tối đa cho một ảnh nhúng, tính bằng pixel ở 96dpi.
 *
 * 400px bề ngang vừa khổ A4 với lề mặc định. 520px chiều cao là trần thêm vào
 * cho ảnh dọc: chỉ chặn bề ngang thì một ảnh chụp màn hình điện thoại chiếm gần
 * trọn chiều cao trang và đẩy phần chữ sang trang sau.
 */
const MAX_IMAGE_WIDTH = 400;
const MAX_IMAGE_HEIGHT = 520;

function imageTransformation(data: Buffer) {
  const size = readImageSize(new Uint8Array(data));
  if (!size) return { width: MAX_IMAGE_WIDTH, height: 300 };
  return fitImage(size, MAX_IMAGE_WIDTH, MAX_IMAGE_HEIGHT);
}

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "long",
    timeZone: PDF_TIMEZONE,
  }).format(date);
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
  storedBytes = new Map(),
}: {
  title: string;
  createdAt: Date;
  messages: DocxMessage[];
  truncated: boolean;
  /** Bytes của ảnh trên Storage, tải sẵn bởi route. Rỗng là hợp lệ. */
  storedBytes?: Map<string, PreparedAttachment>;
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

      // QUYẾT ĐỊNH ĐI THEO BYTES ĐÃ CHUẨN BỊ, KHÔNG THEO KIỂU GHI TRONG HÀNG.
      //
      // Bước chuẩn bị đổi webp thành PNG và đổi .docx thành chữ, nên kiểu của
      // bytes khác hẳn kiểu trong hàng. Rẽ nhánh theo hàng là bắt hai chỗ phải
      // khớp nhau bằng tay — đúng cái đã hỏng hai lần: webp bị loại trước khi
      // kịp đổi, rồi .docx bị loại trước khi kịp bóc chữ.
      const prepared = attachmentBuffer(attachment, storedBytes);
      if (!prepared) {
        children.push(noteParagraph(`[tệp đính kèm: ${name}]`));
        continue;
      }

      if (INLINABLE_TEXT_TYPES.includes(prepared.mediaType)) {
        // Nội dung vốn đã là chữ — chỉ ghi mỗi cái tên là tự tạo một lỗ thủng
        // ở đúng chỗ có nội dung.
        const decoded = decodeTextAttachment(prepared.data);

        // Không giải mã được (tải hỏng, hoặc nhị phân bị khai nhầm kiểu) thì
        // lui về đúng dòng chỉ-ghi-tên như trước.
        if (!decoded) {
          children.push(noteParagraph(`[tệp đính kèm: ${name}]`));
          continue;
        }

        children.push(noteParagraph(`[nội dung ${name}]`));
        // Mỗi DÒNG một đoạn văn, dùng style khối mã: Word không có khái niệm
        // khối, và style đó đã đặt sẵn font đẳng khoảng cùng giãn dòng đơn.
        for (const line of decoded.text.split("\n")) {
          children.push(
            new Paragraph({ style: CODE_STYLE_ID, children: [new TextRun({ text: line })] })
          );
        }
        if (decoded.truncated) {
          children.push(noteParagraph(`[nội dung đã bị cắt bớt: ${name}]`));
        }
        continue;
      }

      if (!RENDERABLE_MEDIA_TYPES.includes(prepared.mediaType)) {
        children.push(noteParagraph(`[tệp đính kèm: ${name}]`));
        continue;
      }

      // Đo bằng chính độ dài Buffer, không tin `attachment.bytes`.
      if (embeddedBytes + prepared.data.length > MAX_EMBEDDED_IMAGE_BYTES) {
        children.push(noteParagraph(`[ảnh quá lớn, không nhúng: ${name}]`));
        continue;
      }

      embeddedBytes += prepared.data.length;
      children.push(
        new Paragraph({
          children: [
            new ImageRun({
              // Kiểu của BYTES, không phải kiểu ghi trong hàng: webp đã được đổi
              // sang PNG ở bước chuẩn bị.
              type: prepared.mediaType === "image/png" ? "png" : "jpg",
              data: prepared.data,
              // Đo kích thước thật từ phần đầu tệp rồi thu theo đúng tỉ lệ.
              //
              // Trước đây chỗ này ghi cứng 400x300 kèm ghi chú rằng đo thật thì
              // phải giải mã ảnh và tốn CPU — ghi chú đó sai, PNG và JPEG đều
              // ghi sẵn kích thước ở đầu tệp (xem ./image-size). Cái giá của
              // con số cứng thì có thật: ảnh chụp màn hình điện thoại bị ép vào
              // khung 4:3 nằm ngang, kéo bè ra và bẹp xuống.
              //
              // Đọc hỏng thì quay về 400x300 như cũ — thà méo còn hơn không có
              // ảnh nào.
              transformation: imageTransformation(prepared.data),
            }),
          ],
        })
      );
    }

    if (message.content.trim()) {
      children.push(...renderMarkdownToDocx(message.content, listInstance));
    }

    // Nguồn tra cứu web, đặt CUỐI câu trả lời — cùng chỗ với trên màn hình.
    //
    // Chỉ in TÊN MIỀN, không in URL: địa chỉ Google trả về là link chuyển tiếp
    // dài loằng ngoằng và giống hệt nhau ở mọi nguồn, in ra giấy thì vừa chiếm
    // chỗ vừa không bấm được.
    if (message.sources?.length) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: "Nguồn: ", bold: true }),
            new TextRun({ text: message.sources.map((nguon) => nguon.title).join(", ") }),
          ],
        })
      );
    }
  }

  if (truncated) {
    children.push(
      noteParagraph("Cuộc trò chuyện quá dài — tệp này chỉ chứa phần đầu.", true)
    );
  }

  const doc = new Document({
    title,
    // Nhúng font thân bài vào chính tệp, để máy nào mở cũng thấy đúng bộ chữ
    // của bản PDF. Mảng rỗng (đọc tệp hỏng) thì Word lui về font mặc định —
    // tệp xấu hơn nhưng vẫn tải được.
    fonts: loadDocxFonts(),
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
