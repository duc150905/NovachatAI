/**
 * Ngân sách ngữ cảnh của model tự host — một chỗ duy nhất cho mọi con số.
 *
 * Các tỉ lệ (token mỗi ảnh, ký tự mỗi token) ĐO được ngày 27–30/11/2026, không
 * phải đoán. Đổi GPU hoặc đổi `OLLAMA_CONTEXT_LENGTH` thì sửa ở đây.
 *
 * Vì sao phải giữ ngân sách: Ollama tràn ngữ cảnh KHÔNG báo lỗi — nó lặng lẽ
 * cắt phần đầu prompt, có thể cắt luôn system prompt. Người dùng nhận một câu
 * trả lời sai mà không có gì đỏ.
 */

/**
 * PHẢI khớp `OLLAMA_CONTEXT_LENGTH` trong deploy/modal/ollama_app.py. Đo
 * 15/12/2026: qwen3:14b với ngữ cảnh này chiếm 11,7 GB, nằm trọn trong T4.
 *
 * Trỏ `OLLAMA_BASE_URL` về một Ollama khác thì đặt cùng giá trị ở máy đó: mặc
 * định của Ollama chỉ là 4096, và phần vượt bị cắt trong im lặng.
 */
export const LOCAL_CONTEXT_TOKENS = 16_384;

/** Chừa cho câu trả lời. Một câu trả lời dài vừa phải là ~500–800 token. */
export const ANSWER_RESERVE_TOKENS = 2000;

/**
 * Một tấm ảnh tốn bấy nhiêu token với qwen3-vl, GẦN NHƯ BẤT KỂ KÍCH THƯỚC.
 *
 * Đo 30/11/2026: hoá đơn rộng 448/900/1280 px đều đúng 1101 token, 1800 px là
 * 1141; một trang A4 vẽ ở 446–892 px rộng là 1086–1125. Ollama tự đưa ảnh về
 * một cỡ cố định — nên thu nhỏ ảnh KHÔNG tiết kiệm token (nó chỉ tiết kiệm thời
 * gian, xem `MAX_LOCAL_IMAGE_SIDE`). Làm tròn lên cho an toàn.
 */
export const IMAGE_TOKENS = 1150;

/**
 * Tiếng Việt tốn ~3,5 ký tự mỗi token với qwen3 (đo: 3000 ký tự → 849 token).
 * Tiếng Anh tốn ít token hơn, nên ước theo tiếng Việt là ước DƯ — đúng chiều an
 * toàn.
 *
 * CHỈ đúng với chữ. Số thì mỗi chữ số là một token: đo 17/12/2026, một CSV toàn
 * số chỉ được 1,03 ký tự mỗi token — xem `textTokens`.
 */
export const CHARS_PER_TOKEN = 3.5;

/**
 * Trần chữ của MỘT tài liệu (PDF hoặc Word) gửi cho model tự host.
 *
 * 24000 ký tự ≈ 6900 token, khoảng 10 trang A4. Cộng system prompt (~270 token
 * đo được) và phần chừa cho câu trả lời, vẫn còn chỗ cho 4 trang PDF chụp lại
 * (`MAX_PDF_RENDER_PAGES`) cùng phần trò chuyện.
 */
export const MAX_LOCAL_DOC_CHARS = 24_000;

/**
 * Trần chữ của TẤT CẢ tài liệu trong một lượt, tính bằng token.
 *
 * `MAX_LOCAL_DOC_CHARS` là trần từng tệp, nên ba tệp dài vẫn tràn; nó cũng đếm
 * ký tự, nên một CSV toàn số vừa trần mà vẫn tốn 24.000 token. Số này vừa đủ cho
 * một tài liệu chữ đầy trần cộng dòng mở đầu của nó.
 */
export const MAX_LOCAL_DOCS_TOKENS = 7_000;

/**
 * Trần chữ trò chuyện (~5.700 token), thay cho 120.000 ký tự của Gemini. Bằng
 * đúng trần một tin nhắn, nên tin vừa gửi luôn vừa.
 */
export const MAX_LOCAL_HISTORY_CHARS = 20_000;

/**
 * Cạnh dài nhất của ảnh gửi cho model tự host.
 *
 * KHÔNG để tiết kiệm token (xem IMAGE_TOKENS) mà để tiết kiệm THỜI GIAN: đo
 * cùng một câu hỏi, ảnh 1800 px mất 13,6 giây, ảnh 900–1280 px mất ~4 giây, và
 * cả hai đều đọc đúng từng chữ. Ảnh chụp điện thoại thường 3000–4000 px.
 */
export const MAX_LOCAL_IMAGE_SIDE = 1280;

/**
 * Lấy phần đầu của `text` vừa trong `maxTokens`, kèm số token ước tính.
 *
 * Chữ số, và dấu đứng ngay sau chữ số, tính trọn một token; còn lại theo
 * `CHARS_PER_TOKEN`. Đo với cả hai model tự host: ước tính này không thấp hơn
 * thực tế ở văn bản tiếng Việt, code và CSV.
 */
export function takeTokens(text: string, maxTokens: number): { text: string; tokens: number } {
  let tokens = 0;
  let afterDigit = false;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const isDigit = code >= 48 && code <= 57;
    const cost = isDigit || (afterDigit && !/\p{L}/u.test(text[i])) ? 1 : 1 / CHARS_PER_TOKEN;
    if (tokens + cost > maxTokens) return { text: text.slice(0, i), tokens };
    tokens += cost;
    afterDigit = isDigit;
  }
  return { text, tokens };
}

export function textTokens(text: string): number {
  return Math.ceil(takeTokens(text, Infinity).tokens);
}

/** Số token còn lại cho phần đầu vào, khi đã dùng `usedTokens`. */
export function remainingTokens(usedTokens: number): number {
  return Math.max(0, LOCAL_CONTEXT_TOKENS - ANSWER_RESERVE_TOKENS - usedTokens);
}

/**
 * Cắt chữ ở trần, trả kèm cờ đã cắt để chỗ gọi NÓI RÕ với model — im lặng cắt
 * là để model tin rằng nó đã đọc hết tài liệu.
 */
export function capLocalDocText(text: string): { text: string; truncated: boolean } {
  if (text.length <= MAX_LOCAL_DOC_CHARS) return { text, truncated: false };
  return { text: text.slice(0, MAX_LOCAL_DOC_CHARS), truncated: true };
}

/**
 * Còn chỗ cho bao nhiêu ảnh, khi phần CHỮ của lượt này đã tốn `usedTokens` token.
 *
 * Luôn ít nhất 1: lượt này chỉ tới được model nhìn ảnh vì có ảnh, và gửi không
 * tấm nào thì chuyển model là vô nghĩa. Nếu chữ đã quá nhiều thì tấm ảnh duy
 * nhất đó có thể đẩy tràn — chấp nhận, vì bỏ ảnh đi là trả lời sai chắc chắn.
 */
export function imageSlots(usedTokens: number): number {
  return Math.max(1, Math.floor(remainingTokens(usedTokens) / IMAGE_TOKENS));
}
