import { extractText, getDocumentProxy, inspectPages, renderPageAsImage } from "unpdf";
import { capLocalDocText, cutNote } from "./local-context";
import type { LocalDocument } from "./local-attachments";
import { findDrawingPages } from "./pdf-drawings";

/**
 * PDF cho model TỰ HOST: chữ của từng trang, cộng ảnh CHỤP của vài trang có
 * hình. Gemini không đi qua đây — nó nhận nguyên tệp PDF và tự đọc cả chữ lẫn
 * hình.
 *
 * Vì sao CHỤP TRANG chứ không lấy ảnh ra như với Word: ảnh trong Word là tệp
 * PNG/JPEG nằm nguyên trong zip, còn PDF là danh sách lệnh vẽ. Ảnh trong đó là
 * khối điểm ảnh thô đủ kiểu nén và hệ màu, và nhiều biểu đồ (Matplotlib, LaTeX) được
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

/**
 * Từ chừng này phần trang trở lên đều "có hình" thì đó là ẢNH NỀN của slide,
 * không phải hình: mỗi trang của một bộ slide xuất ra PDF đều phủ kín bởi ảnh
 * nền của template. Một chương 138 trang có hình ở 137 trang; chụp bốn trang
 * đầu (bìa, mục lục) không được gì, mà đẩy cả lượt sang model nhìn ảnh nhỏ hơn
 * và chậm hơn (qwen3-vl:8b thay vì qwen3:14b, 2 phút cho một câu trả lời).
 */
const BACKGROUND_SHARE = 0.8;
/** Tệp ngắn hơn thì "trang nào cũng có hình" vẫn có thể là thật. */
const MIN_PAGES_FOR_BACKGROUND = 5;

/** Dưới ngưỡng này coi như PDF KHÔNG có lớp chữ — bản scan hoặc toàn ảnh. */
const MIN_MEANINGFUL_CHARS = 20;

/** Câu hỏi nhắc tới hình ảnh: khi đó trang được nhắc tên sẽ được chụp, kể cả
 * khi app không nhận ra hình nào ở đó. */
const VISUAL_WORDS =
  /(?<!(?:tình|điển|loại|mô) )hình(?! (?:thức|thành|phạt|sự|dung))|ảnh(?! hưởng)|biểu đồ|sơ đồ|đồ thị|bảng|chart|figure|diagram|graph|table/i;

export function mentionsVisual(question: string): boolean {
  return VISUAL_WORDS.test(question.normalize("NFC"));
}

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

/**
 * [1, 2, 3, 5, 7, 8] → "1–3, 5, 7–8". Mỗi chữ số tốn một token, và liệt kê từng
 * trang của một tệp 138 trang (hai lần, trong ghi chú đầu tệp) đã tốn ~1.060
 * token — một phần mười chỗ dành cho tài liệu.
 */
function listPages(pages: number[]): string {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const ranges: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i];
    while (i + 1 < sorted.length && sorted[i + 1] === sorted[i] + 1) i++;
    ranges.push(sorted[i] === start ? `${start}` : `${start}–${sorted[i]}`);
  }
  return ranges.join(", ");
}

type PdfDocument = Awaited<ReturnType<typeof getDocumentProxy>>;

async function pageTextsOf(pdf: PdfDocument): Promise<string[]> {
  return (await extractText(pdf, { mergePages: false })).text.map(tidy);
}

/**
 * Trang có hình riêng của nó. Bộ slide thì không trang nào được tính: hình ở đó là
 * ảnh nền của template, xem `BACKGROUND_SHARE`. Hình gồm cả ảnh lẫn biểu đồ vẽ bằng
 * nét (`pdf-drawings.ts`).
 */
async function findFigurePages(pdf: PdfDocument): Promise<{ figurePages: number[]; hasBackground: boolean }> {
  const { pages } = await inspectPages(pdf);
  const drawn = new Set(await findDrawingPages(pdf));
  const covered = pages.flatMap((page, index) =>
    page.imageCoverage >= FIGURE_COVERAGE || drawn.has(index + 1) ? [index + 1] : []
  );
  const hasBackground =
    pages.length >= MIN_PAGES_FOR_BACKGROUND && covered.length >= pages.length * BACKGROUND_SHARE;
  return { figurePages: hasBackground ? [] : covered, hasBackground };
}

/**
 * Tệp có hình, kể cả hình không chắc: bộ slide phủ ảnh nền thì không tách được hình
 * thật ra, nên tính là có. Đọc hỏng cũng tính là có, để tệp được gửi nguyên.
 */
export async function pdfHasFigures(data: Buffer): Promise<boolean> {
  try {
    const { figurePages, hasBackground } = await findFigurePages(await getDocumentProxy(new Uint8Array(data)));
    return hasBackground || figurePages.length > 0;
  } catch {
    return true;
  }
}

/** Chụp từng trang. Trang vẽ hỏng (hoặc máy chủ thiếu thư viện canvas) thì vắng mặt trong kết quả. */
async function renderPages(pdf: PdfDocument, pages: number[], name: string) {
  const rendered: { page: number; image: LocalDocument["images"][number] }[] = [];
  for (const page of pages) {
    try {
      const png = await renderPageAsImage(pdf, page, {
        canvasImport: () => import("@napi-rs/canvas"),
        scale: RENDER_SCALE,
      });
      rendered.push({
        page,
        image: { label: `Ảnh chụp trang ${page} của tệp ${name}:`, data: Buffer.from(png), mediaType: "image/png" },
      });
    } catch {
      // Vẫn còn chữ của trang đó.
    }
  }
  return rendered;
}

/**
 * Ảnh chụp cho một câu hỏi về hình, khi chỉ vài đoạn của tệp được gửi (RAG): trang
 * được nhắc tên thì luôn chụp, trang tìm được thì chỉ chụp khi nó có hình.
 */
export async function renderVisualPages(
  data: Buffer,
  name: string,
  pages: { mentioned: number[]; found: number[] }
): Promise<LocalDocument["images"]> {
  try {
    const pdf = await getDocumentProxy(new Uint8Array(data));
    const { figurePages } = await findFigurePages(pdf);
    const wanted = new Set([...pages.mentioned, ...pages.found.filter((page) => figurePages.includes(page))]);
    return (await renderPages(pdf, [...wanted].slice(0, MAX_PDF_RENDER_PAGES), name)).map((entry) => entry.image);
  } catch {
    return [];
  }
}

/** Chữ của từng trang, cả tệp, không cắt. `null` khi tệp hỏng hoặc có mật khẩu. */
export async function readPdfPages(data: Buffer): Promise<string[] | null> {
  try {
    return await pageTextsOf(await getDocumentProxy(new Uint8Array(data)));
  } catch {
    return null;
  }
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
  let pdf: PdfDocument;
  let figures: Awaited<ReturnType<typeof findFigurePages>>;
  let pageTexts: string[];
  try {
    // Copy ra mảng riêng: pdf.js có thể chuyển (transfer) buffer đi.
    pdf = await getDocumentProxy(new Uint8Array(data));
    figures = await findFigurePages(pdf);
    pageTexts = await pageTextsOf(pdf);
  } catch {
    return null;
  }

  const totalPages = pageTexts.length;
  const name = filename ? `"${filename}"` : "PDF";
  const mentioned = pagesMentioned(question, totalPages);
  const meaningful = pageTexts.reduce((sum, text) => sum + text.replace(/\s/g, "").length, 0);
  const isScan = meaningful < MIN_MEANINGFUL_CHARS;
  // Bản scan có nhánh riêng ở mọi chỗ dưới đây, không dùng tới hai giá trị này.
  const { figurePages, hasBackground } = figures;

  // Chọn trang để chụp, theo thứ tự ưu tiên. Trang được nhắc tên đứng đầu —
  // nhưng chỉ khi chụp nó có ích: nó có hình, câu hỏi nói về hình, hoặc cả tệp
  // là bản scan. Trang chỉ có chữ thì chữ đã bóc ra là đủ.
  const wantsVisual = mentionsVisual(question);
  const candidates = isScan
    ? [...mentioned, ...pageTexts.map((_, index) => index + 1)]
    : [
        ...mentioned.filter((page) => wantsVisual || figurePages.includes(page)),
        ...figurePages,
      ];
  const toRender = [...new Set(candidates)].slice(0, MAX_PDF_RENDER_PAGES);

  // Trang không vẽ được thì dòng ghi chú bên dưới sẽ nói là không được chụp.
  const renderedPages = await renderPages(pdf, toRender, name);
  const images = renderedPages.map((entry) => entry.image);
  const rendered = renderedPages.map((entry) => entry.page);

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
    if (hasBackground) {
      notes.push("Gần như trang nào cũng có ảnh nền (tệp dạng slide) nên không trang nào được coi là có hình riêng — nếu câu hỏi cần xem hình hay sơ đồ ở một trang, hãy đề nghị người dùng hỏi về hình ở trang đó.");
    }
    if (figurePages.length > 0) notes.push(`Trang có hình: ${listPages(figurePages)}.`);
    if (rendered.length > 0) notes.push(`Ảnh chụp trang ${listPages(rendered)} được gửi kèm.`);
    const unseen = figurePages.filter((page) => !rendered.includes(page));
    if (unseen.length > 0) {
      notes.push(`Hình ở trang ${listPages(unseen)} KHÔNG được gửi kèm, model không xem được — nếu câu hỏi cần tới, hãy đề nghị người dùng hỏi riêng về trang đó.`);
    }
    if (mentioned.length > 0) notes.push(`Trang ${listPages(mentioned)} (được nhắc trong câu hỏi) đứng đầu phần chữ.`);
  }

  const header = `[Nội dung trích từ tệp ${name} (${totalPages} trang). ${notes.join(" ")}]`;
  if (isScan) return { text: header, images };
  // Ghi chú cắt bớt ở CUỐI, xem `cutNote`. Nó cần cả đầu tệp (số trang) lẫn
  // phần chữ (trang cuối đã đọc), nên tính trên chuỗi đã ghép.
  const full = `${header}\n\n${text}`;
  return { text: truncated ? full + cutNote(full) : full, images };
}
