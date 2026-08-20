import { Document, Packer, type Paragraph, type Table } from "docx";
import JSZip from "jszip";
import { NUMBERING_CONFIG } from "@/lib/docx/markdown-to-docx";
import { DOCX_STYLES } from "@/lib/docx/styles";

/**
 * Đóng gói vài phần tử thành một tài liệu rồi trả về XML thân tài liệu.
 *
 * Test phải khẳng định trên ĐẦU RA THẬT — chuỗi XML mà Word sẽ đọc — chứ không
 * phải trạng thái nội bộ của đối tượng docx. Kiểm "buffer dài hơn 0" hay "bắt
 * đầu bằng PK" thì xanh cả khi tài liệu rỗng, tức là không kiểm gì cả.
 */
export async function documentXml(children: (Paragraph | Table)[]): Promise<string> {
  // Phải khai CÙNG cấu hình đánh số mà tài liệu thật dùng, nếu không docx phát
  // ra <w:numPr> mà không có <w:numId> và danh sách đánh số mất sạch số — test
  // sẽ đỏ vì lý do chẳng liên quan gì tới thứ đang được kiểm.
  const doc = new Document({
    numbering: NUMBERING_CONFIG,
    styles: DOCX_STYLES,
    sections: [{ children }],
  });
  const buffer = await Packer.toBuffer(doc);
  const zip = await JSZip.loadAsync(buffer);
  const file = zip.file("word/document.xml");
  if (!file) throw new Error("Tệp docx sinh ra không có word/document.xml");
  return file.async("string");
}

/** Đọc XML thân tài liệu từ một buffer .docx đã đóng gói sẵn. */
export async function bufferXml(buffer: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const file = zip.file("word/document.xml");
  if (!file) throw new Error("Tệp docx sinh ra không có word/document.xml");
  return file.async("string");
}

/** Đọc bảng style từ một buffer .docx — nơi khai cỡ chữ, font và giãn cách. */
export async function stylesXml(buffer: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const file = zip.file("word/styles.xml");
  if (!file) throw new Error("Tệp docx sinh ra không có word/styles.xml");
  return file.async("string");
}
