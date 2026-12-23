import sharp from "sharp";
import { extractDocxBodyImages, extractDocxText } from "./docx-text";
import { capLocalDocText, MAX_LOCAL_IMAGE_SIDE } from "./local-context";

/**
 * Một tài liệu (Word hoặc PDF) đã chuẩn bị cho model TỰ HOST: một khối chữ có
 * dòng mở đầu giải thích, cộng các ảnh — mỗi ảnh có NHÃN đứng ngay trước nó.
 *
 * Nhãn là một part chữ riêng chứ không nằm trong tên tệp: endpoint chuẩn OpenAI
 * của Ollama không gửi tên tệp của ảnh cho model, nên "ảnh 2" chỉ có nghĩa với
 * model khi có một dòng chữ nói thế ngay cạnh nó.
 */
export type LocalDocument = {
  text: string | null;
  images: { label: string; data: Buffer; mediaType: string }[];
};

/**
 * Thu nhỏ ảnh quá lớn trước khi gửi cho model tự host. Ảnh nhỏ hơn trần đi qua
 * nguyên vẹn — giải mã rồi mã hoá lại chỉ tốn thời gian và làm ảnh xấu đi.
 *
 * Trả `null` khi sharp không đọc nổi ảnh: chỗ gọi đổi nó thành dòng ghi chú,
 * thay vì gửi một tấm ảnh hỏng mà Ollama sẽ từ chối giữa lượt chat.
 */
export async function shrinkForLocalModel(
  data: Buffer,
  mediaType: string
): Promise<{ data: Buffer; mediaType: string } | null> {
  try {
    const image = sharp(data, { animated: false });
    const { width = 0, height = 0 } = await image.metadata();
    if (Math.max(width, height) <= MAX_LOCAL_IMAGE_SIDE) return { data, mediaType };

    const resized = image.resize({
      width: MAX_LOCAL_IMAGE_SIDE,
      height: MAX_LOCAL_IMAGE_SIDE,
      fit: "inside",
    });
    // JPEG giữ JPEG (ảnh chụp); mọi thứ khác ra PNG — ảnh chụp màn hình và
    // hình có chữ mất nét thấy rõ khi bị nén JPEG.
    if (mediaType === "image/jpeg") {
      return { data: await resized.jpeg({ quality: 85 }).toBuffer(), mediaType };
    }
    return { data: await resized.png().toBuffer(), mediaType: "image/png" };
  } catch {
    return null;
  }
}

/**
 * Chữ của tệp Word với dấu `[ảnh]` đánh số theo `extractDocxBodyImages`: dấu của
 * phần THÂN đứng trước mọi dấu của đầu/chân trang (xem extractDocxText), nên N dấu
 * đầu tiên khớp với danh sách ảnh.
 */
export function numberImageMarkers(text: string, imageCount: number): string {
  let seen = 0;
  return text.replace(/\[ảnh\]/g, (marker) => (seen < imageCount ? `[ảnh ${++seen}]` : marker));
}

/** Nhãn đứng trước một ảnh của tệp Word; số khớp với dấu `[ảnh N]` trong chữ. */
export function docxImageLabel(number: number, name: string): string {
  return `Ảnh ${number} trong tệp ${name}:`;
}

/**
 * Word cho model tự host.
 *
 * - Ảnh trong thân tài liệu được ĐÁNH SỐ: dấu `[ảnh]` thứ N trong chữ thành
 *   `[ảnh N]`, và tấm ảnh gửi kèm mang nhãn "Ảnh N trong tệp …". Hỏi "giải thích
 *   hình dưới mục 2" thì model biết đó là tấm nào.
 * - Ảnh ở định dạng model không đọc được (EMF, WMF — biểu đồ dán từ Excel) được
 *   NÊU TÊN trong dòng mở đầu, không lặng lẽ biến mất.
 * - Chữ bị cắt ở trần chung với PDF, kèm ghi chú đã cắt.
 *
 * Việc giới hạn SỐ ẢNH không nằm ở đây: nó phụ thuộc vào cả lượt chat (ảnh
 * người dùng tự đính kèm, các tệp khác), nên `localModelMessages` quyết.
 */
export async function prepareDocxForLocalModel(
  data: Buffer,
  filename: string | undefined
): Promise<LocalDocument | null> {
  const raw = await extractDocxText(data);
  if (raw === null) return null;

  const bodyImages = await extractDocxBodyImages(data);
  const name = filename ? `"${filename}"` : "Word";

  const numbered = numberImageMarkers(raw, bodyImages.length);

  const images: LocalDocument["images"] = [];
  const unreadable: string[] = [];
  for (const [index, entry] of bodyImages.entries()) {
    const number = index + 1;
    if (entry.kind === "missing") continue;
    if (entry.kind === "unsupported") {
      unreadable.push(`ảnh ${number} (${entry.extension || "không rõ định dạng"})`);
      continue;
    }
    const shrunk = await shrinkForLocalModel(entry.data, entry.mediaType);
    if (!shrunk) {
      unreadable.push(`ảnh ${number}`);
      continue;
    }
    images.push({ label: docxImageLabel(number, name), ...shrunk });
  }

  const hasWords = numbered.replace(/\[ảnh(?: \d+)?\]/g, "").trim().length > 0;
  const { text, truncated } = capLocalDocText(numbered);

  const notes: string[] = [];
  if (bodyImages.length > 0) {
    notes.push(`Tài liệu có ${bodyImages.length} chỗ chèn ảnh, đánh dấu [ảnh 1], [ảnh 2]… trong chữ; ảnh đọc được gửi kèm với nhãn cùng số.`);
  }
  if (unreadable.length > 0) {
    notes.push(`Model KHÔNG xem được: ${unreadable.join(", ")} — định dạng không hỗ trợ.`);
  }
  if (truncated) {
    notes.push("Tài liệu dài nên phần chữ đã bị CẮT BỚT — nếu câu hỏi cần phần bị cắt thì hãy nói rõ là chưa đọc tới.");
  }
  if (!hasWords && images.length === 0 && unreadable.length === 0) return { text: null, images };

  const header = `[Nội dung trích từ tệp ${name} (Word).${notes.length > 0 ? ` ${notes.join(" ")}` : ""}]`;
  return { text: hasWords ? `${header}\n\n${text}` : header, images };
}
