import { Document, Packer, type Paragraph, type Table } from "docx";
import JSZip from "jszip";

/**
 * Đóng gói vài phần tử thành một tài liệu rồi trả về XML thân tài liệu.
 *
 * Test phải khẳng định trên ĐẦU RA THẬT — chuỗi XML mà Word sẽ đọc — chứ không
 * phải trạng thái nội bộ của đối tượng docx. Kiểm "buffer dài hơn 0" hay "bắt
 * đầu bằng PK" thì xanh cả khi tài liệu rỗng, tức là không kiểm gì cả.
 */
export async function documentXml(children: (Paragraph | Table)[]): Promise<string> {
  const doc = new Document({ sections: [{ children }] });
  const buffer = await Packer.toBuffer(doc);
  const zip = await JSZip.loadAsync(buffer);
  const file = zip.file("word/document.xml");
  if (!file) throw new Error("Tệp docx sinh ra không có word/document.xml");
  return file.async("string");
}
