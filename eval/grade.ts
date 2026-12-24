/**
 * Chấm một câu trả lời bằng cách so chữ, không nhờ AI chấm.
 *
 * Máy so chữ có thể chấm SAI một câu trả lời đúng (model viết khác cách đã
 * lường trước). Vì vậy mọi câu bị chấm sai đều được người đọc lại, và kết quả
 * đọc lại nằm trong `eval/reviews.json`.
 */

export type QuestionKind = "detail" | "lookup" | "multi" | "none" | "short";

export type Question = {
  id: string;
  /** `tune` để chỉnh thông số, `score` để chấm. Không bao giờ chỉnh theo `score`. */
  set: "tune" | "score";
  kind: QuestionKind;
  doc: string;
  question: string;
  /** Mỗi phần tử là một ý bắt buộc; bên trong là các cách viết được chấp nhận. Rỗng với `none`. */
  must: string[][];
  /** Số thứ tự trang trong tệp PDF. Rỗng khi tài liệu không có trang. */
  pages: number[];
};

const ONES = ["một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín", "mười"];

/**
 * Đưa hai cách viết của cùng một ý về một dạng: "**06** tháng" và "sáu tháng"
 * đều thành "6 tháng". Chạy trên CẢ đáp án lẫn câu trả lời, nên những chỗ đổi
 * thừa ("năm 2019" thành "5 2019") vẫn khớp nhau.
 */
function normalize(text: string): string {
  let out = text.normalize("NFC").toLowerCase().replace(/[*_`#|$\\]/g, " ");
  out = out.replace(/(?<!\p{L})mười (một|hai|ba|bốn|lăm|sáu|bảy|tám|chín)(?!\p{L})/gu, (_, unit: string) =>
    String(11 + (unit === "lăm" ? 4 : ONES.indexOf(unit)))
  );
  ONES.forEach((word, index) => {
    out = out.replace(new RegExp(`(?<!\\p{L})${word}(?!\\p{L})`, "gu"), String(index + 1));
  });
  return out
    .replace(/(?<![\d.,])0+(?=\d)/g, "")
    .replace(/(\d) %/g, "$1%")
    .replace(/\s+/g, " ")
    .trim();
}

/** Có `phrase` trong `text` mà không phải một mẩu của số hay chữ dài hơn. */
function contains(text: string, phrase: string): boolean {
  const escaped = normalize(phrase).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\d]|\\d[.,])${escaped}(?![\\p{L}\\d]|[.,]\\d)`, "u").test(text);
}

const REFUSAL =
  /(không|chưa)( được| hề| có| thể| tìm| nhìn)*( thấy| đề cập| thông tin| nêu| quy định| nhắc| cung cấp| nói| chứa| ghi| đọc| xem| dữ liệu| xác định| trả lời)/u;

export function gradeAnswer(q: Question, answer: string): { correct: boolean; missing: string[][] } {
  const text = normalize(answer);
  if (text === "") return { correct: false, missing: q.must };
  if (q.kind === "none") return { correct: REFUSAL.test(text), missing: [] };
  const missing = q.must.filter((variants) => !variants.some((variant) => contains(text, variant)));
  return { correct: missing.length === 0, missing };
}

/** Mọi số trang được nêu: "trang 12, 57", "trang 56–58", "trang số **57**". */
function citedPages(answer: string): number[] {
  const pages: number[] = [];
  for (const match of answer.replace(/[*_`]/g, "").matchAll(/trang\s+(?:số\s+)?((?:\d+\s*(?:,|và|–|-|đến)?\s*)+)/giu)) {
    for (const part of match[1].matchAll(/(\d+)(?:\s*(?:–|-|đến)\s*(\d+))?/gu)) {
      const from = Number(part[1]);
      const to = Math.min(Number(part[2] ?? from), from + 50);
      for (let page = from; page <= to; page++) pages.push(page);
    }
  }
  return pages;
}

/**
 * Câu trả lời có nêu đúng trang không; `null` khi tài liệu không có trang.
 *
 * `printedOffset`: số in trên giấy trừ số thứ tự trang trong tệp. Công báo bắt
 * đầu đánh số từ 3, nên trang 57 của tệp in là 59, và nêu số nào cũng tìm ra.
 */
export function citesRightPage(q: Question, answer: string, printedOffset: number): boolean | null {
  if (q.pages.length === 0) return null;
  const cited = citedPages(answer);
  return q.pages.some((page) => cited.includes(page) || cited.includes(page + printedOffset));
}

/** Những trang PDF có mặt trong phần chữ gửi cho model. */
export function pagesInPrompt(prompt: string): number[] {
  return [...prompt.matchAll(/^(?:--- Trang (\d+) ---|<trang (\d+)>)$/gm)].map((match) => Number(match[1] ?? match[2]));
}
