import { extractText, getDocumentProxy, inspectPages, renderPageAsImage } from "unpdf";
import { capLocalDocText } from "./local-context";
import type { LocalDocument } from "./local-attachments";

/**
 * PDF cho model TỰ HOST: chữ của từng trang, cộng ảnh CHỤP của vài trang có
 * hình. Gemini không đi qua đây — nó nhận nguyên tệp PDF và tự đọc cả chữ lẫn
 * hình.
 *
 * Vì sao CHỤP TRANG chứ không lấy ảnh ra như với Word: ảnh trong Word là tệp
 * PNG/JPEG nằm nguyên trong zip, còn PDF là danh sách lệnh vẽ. Ảnh trong đó là
 * khối điểm ảnh thô đủ kiểu nén và hệ màu, và biểu đồ xuất từ Excel thường được
 * VẼ bằng đường kẻ — không có ảnh nào để lấy ra cả. Chụp nguyên trang thì được
 * tất cả: ảnh, biểu đồ vẽ tay, chú thích, bố cục.
 */

/**
 * Tối đa bấy nhiêu trang được chụp. Mỗi trang ~1100 token: bốn trang cộng
 * `MAX_LOCAL_DOC_CHARS` chữ vừa trong ngữ cảnh (xem `local-context.ts`).
 */
export const MAX_PDF_RENDER_PAGES = 4;

/**
 * Trang được coi là "có hình" khi ảnh phủ ít nhất bấy nhiêu phần diện tích.
 * Thấp hơn thì thường là logo hoặc biểu tượng ở đầu trang — chụp những trang đó
 * chỉ đẩy lượt chat sang model chậm gấp đôi mà không được gì.
 */
const FIGURE_COVERAGE = 0.15;

/**
 * Vẽ trang ở tỉ lệ này: A4 ra ~892 px rộng. Đo 30/11/2026: 446, 595 và 892 px
 * đều đọc đúng số liệu, và token gần như không đổi (1086–1125) — chọn cỡ lớn
 * nhất trong khoảng đó để chữ nhỏ trong bảng vẫn rõ.
 */
const RENDER_SCALE = 1.5;

/** Dưới ngưỡng này coi như PDF KHÔNG có lớp chữ — bản scan hoặc toàn ảnh. */
const MIN_MEANINGFUL_CHARS = 20;

/** Câu hỏi nhắc tới hình ảnh: khi đó trang được nhắc tên sẽ được chụp, kể cả
 * khi không có ảnh nào — biểu đồ vẽ bằng đường kẻ không được tính là ảnh. */
const VISUAL_WORDS = /hình|ảnh|biểu đồ|sơ đồ|đồ thị|bảng|chart|figure|diagram|graph|table/i;

/** "trang 3", "page 3", "tr. 3", "trang 3, 5 và 7" → [3, 5, 7], trong phạm vi tài liệu. */
export function pagesMentioned(question: string, totalPages: number): number[] {
  const found: number[] = [];
  for (const match of question.matchAll(/(?:trang|page|tr\.)\s*((?:\d{1,4}\s*(?:,|và|and|&)?\s*)+)/gi)) {
    for (const number of match[1].match(/\d{1,4}/g) ?? []) {
      const page = Number(number);
      if (page >= 1 && page <= totalPages && !found.includes(page)) found.push(page);
    }
  }
  return found;
}

/** Gộp khoảng trắng thừa mà pdf.js để lại giữa các mảnh chữ. */
function tidy(text: string): string {
  return text
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function listPages(pages: number[]): string {
  return pages.join(", ");
}

/**
 * Trả `null` khi tệp hỏng hoặc có mật khẩu — chỗ gọi giữ nguyên part PDF, và
 * `localModelMessages` đổi nó thành dòng ghi chú "không đọc được".
 */
export async function preparePdfForLocalModel(
  data: Buffer,
  filename: string | undefined,
  question: string
): Promise<LocalDocument | null> {
  let pdf;
  let inspections;
  let pageTexts: string[];
  try {
    // Copy ra mảng riêng: pdf.js có thể chuyển (transfer) buffer đi.
    pdf = await getDocumentProxy(new Uint8Array(data));
    inspections = (await inspectPages(pdf)).pages;
    pageTexts = (await extractText(pdf, { mergePages: false })).text.map(tidy);
  } catch {
    return null;
  }

  const totalPages = pageTexts.length;
  const name = filename ? `"${filename}"` : "PDF";
  const mentioned = pagesMentioned(question, totalPages);
  const meaningful = pageTexts.reduce((sum, text) => sum + text.replace(/\s/g, "").length, 0);
  const isScan = meaningful < MIN_MEANINGFUL_CHARS;
  const figurePages = inspections
    .map((page, index) => ({ page: index + 1, coverage: page.imageCoverage }))
    .filter((entry) => entry.coverage >= FIGURE_COVERAGE)
    .map((entry) => entry.page);

  // Chọn trang để chụp, theo thứ tự ưu tiên. Trang được nhắc tên đứng đầu —
  // nhưng chỉ khi chụp nó có ích: nó có hình, câu hỏi nói về hình, hoặc cả tệp
  // là bản scan. Trang chỉ có chữ thì chữ đã bóc ra là đủ.
  const wantsVisual = VISUAL_WORDS.test(question);
  const candidates = isScan
    ? [...mentioned, ...pageTexts.map((_, index) => index + 1)]
    : [
        ...mentioned.filter((page) => wantsVisual || figurePages.includes(page)),
        ...figurePages,
      ];
  const toRender = [...new Set(candidates)].slice(0, MAX_PDF_RENDER_PAGES);

  const images: LocalDocument["images"] = [];
  const rendered: number[] = [];
  for (const page of toRender) {
    try {
      const png = await renderPageAsImage(pdf, page, {
        canvasImport: () => import("@napi-rs/canvas"),
        scale: RENDER_SCALE,
      });
      images.push({
        label: `Ảnh chụp trang ${page} của tệp ${name}:`,
        data: Buffer.from(png),
        mediaType: "image/png",
      });
      rendered.push(page);
    } catch {
      // Không vẽ được (thiếu thư viện canvas trên máy chủ, trang hỏng): vẫn
      // còn chữ, và dòng ghi chú bên dưới sẽ nói trang đó không được chụp.
    }
  }

  // Chữ: trang được nhắc tên lên TRƯỚC, rồi mới tới phần còn lại theo thứ tự.
  // Không làm vậy thì hỏi về trang cuối của một tệp dài là hỏi vào khoảng trống
  // — phần đó đã bị cắt ở trần chữ.
  const order = [...mentioned, ...pageTexts.map((_, index) => index + 1).filter((p) => !mentioned.includes(p))];
  const body = order
    .filter((page) => pageTexts[page - 1].length > 0)
    .map((page) => `--- Trang ${page} ---\n${pageTexts[page - 1]}`)
    .join("\n\n");
  const { text, truncated } = capLocalDocText(body);

  const notes: string[] = [];
  if (isScan) {
    notes.push(
      rendered.length > 0
        ? `Tệp là bản scan, không có lớp chữ; chỉ trang ${listPages(rendered)} được gửi kèm dưới dạng ảnh chụp.`
        : "Tệp là bản scan, không có lớp chữ, và không chụp được trang nào — model không đọc được nội dung."
    );
  } else {
    if (figurePages.length > 0) notes.push(`Trang có hình: ${listPages(figurePages)}.`);
    if (rendered.length > 0) notes.push(`Ảnh chụp trang ${listPages(rendered)} được gửi kèm.`);
    const unseen = figurePages.filter((page) => !rendered.includes(page));
    if (unseen.length > 0) {
      notes.push(`Hình ở trang ${listPages(unseen)} KHÔNG được gửi kèm, model không xem được — nếu câu hỏi cần tới, hãy đề nghị người dùng hỏi riêng về trang đó.`);
    }
    if (mentioned.length > 0) notes.push(`Trang ${listPages(mentioned)} (được nhắc trong câu hỏi) đứng đầu phần chữ.`);
    if (truncated) notes.push("Tài liệu dài nên phần chữ đã bị CẮT BỚT — nếu câu hỏi cần phần bị cắt thì hãy nói rõ là chưa đọc tới.");
  }

  const header = `[Nội dung trích từ tệp ${name} (${totalPages} trang). ${notes.join(" ")}]`;
  return { text: isScan ? header : `${header}\n\n${text}`, images };
}
