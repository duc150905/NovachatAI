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

/**
 * Một .docx DỰNG TAY, đủ cho phần bóc chữ và bóc ảnh: thân tài liệu, tệp quan
 * hệ và các tệp trong `word/media/`. Không dùng thư viện `docx` vì nó đặt tên
 * ảnh theo mã băm — không tái hiện được cái bẫy `image10` đứng trước `image2`
 * khi sắp theo tên, và cũng không nhúng được EMF.
 *
 * Mỗi phần tử của `body` là một đoạn: chuỗi thì là chữ, còn `{ media }` là một
 * ảnh trỏ tới `word/media/<media>`.
 */
export async function handmadeDocx(
  body: (string | { media: string })[],
  media: Record<string, Buffer>
): Promise<Buffer> {
  const rels: string[] = [];
  const paragraphs = body.map((entry, index) => {
    if (typeof entry === "string") return `<w:p><w:r><w:t>${entry}</w:t></w:r></w:p>`;
    const id = `rId${index + 1}`;
    rels.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${entry.media}"/>`);
    return `<w:p><w:r><w:drawing><wp:inline><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="${id}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  });

  const zip = new JSZip();
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${paragraphs.join("")}</w:body></w:document>`
  );
  zip.file(
    "word/_rels/document.xml.rels",
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join("")}</Relationships>`
  );
  for (const [name, data] of Object.entries(media)) zip.file(`word/media/${name}`, data);
  return zip.generateAsync({ type: "nodebuffer" });
}
