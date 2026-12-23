import { DOCX_MEDIA_TYPE, extractDocxBodyImages, extractDocxText } from "@/lib/docx-text";
import { numberImageMarkers } from "@/lib/local-attachments";
import { readPdfPages } from "@/lib/pdf-text";
import type { DocumentText } from "./chunk";

/**
 * Chữ của CẢ tài liệu, không cắt. `null` khi không đọc được hoặc không phải tài
 * liệu. PDF scan ra các trang rỗng chứ không phải `null`: đọc được, chỉ là không
 * có chữ nào để tìm.
 */
export async function readDocumentText(data: Buffer, mediaType: string): Promise<DocumentText | null> {
  if (mediaType === "application/pdf") {
    const pages = await readPdfPages(data);
    return pages && { pages, paged: true };
  }
  if (mediaType === DOCX_MEDIA_TYPE) {
    const text = await extractDocxText(data);
    if (text === null) return null;
    // Đánh số ảnh TRƯỚC khi cắt: sau khi cắt thì không còn biết đó là ảnh thứ mấy.
    const { length } = await extractDocxBodyImages(data);
    return { pages: [numberImageMarkers(text, length)], paged: false };
  }
  // Byte NUL nghĩa là tệp nhị phân bị khai nhầm là chữ.
  if (mediaType.startsWith("text/") && !data.includes(0)) {
    return { pages: [data.toString("utf8").replaceAll("\r\n", "\n")], paged: false };
  }
  return null;
}
