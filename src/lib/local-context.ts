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
 * Trần chữ của MỘT tài liệu (PDF hoặc Word) lúc bóc chữ, cho model tự host.
 *
 * Chỉ là trần thô để khỏi xử lý những chuỗi khổng lồ: 36.000 ký tự ≈ 10.300
 * token chữ thường, vừa hơn `MAX_LOCAL_DOCS_TOKENS` một chút. Trần thật, tính
 * bằng token và chia giữa các tệp, nằm ở `fitDocuments`. Đặt thấp hơn trần
 * token thì một tệp Word dài không bao giờ dùng được hết phần của nó.
 */
export const MAX_LOCAL_DOC_CHARS = 36_000;

/**
 * Trần chữ của TẤT CẢ tài liệu trong một lượt, tính bằng token.
 *
 * `MAX_LOCAL_DOC_CHARS` là trần từng tệp, nên ba tệp dài vẫn tràn; nó cũng đếm
 * ký tự, nên một CSV toàn số vừa trần mà vẫn tốn 36.000 token.
 *
 * Đo trên GPU 2026-12-17 (qwen3:14b, ba mã giấu ở đầu/giữa/cuối tài liệu):
 * prompt 8.600 token → chữ đầu tiên sau ~15s, 12.000 → ~23s, 14.300 → ~29s; cả
 * ba độ dài đều tìm đủ 3/3 mã. 10.000 cộng lịch sử giữ lại là prompt ~12–13k,
 * tức ~25s chờ — đổi lấy ~3 trang đọc thêm so với 7.000 trước đây. Một câu hỏi
 * ngắn của người khác chạy cùng lúc: 1,2s → 11,5s. Muốn tăng nữa thì đo lại.
 */
export const MAX_LOCAL_DOCS_TOKENS = 10_000;

/**
 * Số lượt hỏi (tính cả lượt đang hỏi) luôn được giữ khi lịch sử cũ phải nhường
 * chỗ cho tài liệu mới — xem `yieldHistoryToDocuments`. Hai: lượt đang hỏi và
 * lượt ngay trước, vì "so tệp này với cái lúc nãy" rất hay gặp.
 */
export const LOCAL_KEEP_TURNS = 2;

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
const GENERIC_CUT_NOTE =
  "\n\n[Tệp dài nên đã bị CẮT BỚT từ đây. Nếu câu hỏi cần phần bị cắt thì hãy nói rõ là chưa đọc tới.]";

/**
 * Ghi chú đặt ở CUỐI phần chữ đã bị cắt, nói đọc tới trang nào nếu chữ có
 * đánh dấu `--- Trang N ---` (PDF).
 *
 * Ở cuối chứ không ở đầu tệp: chữ có thể bị cắt hai lần — trần ký tự lúc bóc
 * PDF, rồi trần token trong `fitDocuments` — và lần sau cắt luôn ghi chú của lần
 * trước, nên số trang còn lại luôn đúng. Ghi chú ở đầu thì nói "tới trang 128"
 * trong khi model chỉ thấy tới trang 100.
 *
 * Nói rõ việc tóm tắt vì đó là câu hỏi về CẢ tệp: một chương 138 trang được
 * "tóm tắt" từ 100 trang đầu mà không một lời nào về 38 trang còn lại.
 */
export function cutNote(kept: string): string {
  const last = [...kept.matchAll(/--- Trang (\d+) ---/g)].at(-1)?.[1];
  if (!last) return GENERIC_CUT_NOTE;
  const total = kept.match(/\((\d+) trang\)/)?.[1];
  const upTo = `trang ${last}${total ? ` trên tổng ${total} trang` : ""}`;
  return `\n\n[Tệp dài nên đã bị CẮT BỚT từ đây: chỉ đọc tới ${upTo}. Nếu được yêu cầu tóm tắt hay trả lời về cả tệp, PHẢI nói rõ ngay đầu câu trả lời là mới đọc tới ${upTo}. Nếu câu hỏi cần phần bị cắt thì hãy nói rõ là chưa đọc tới.]`;
}

/**
 * Phần đã đọc của một tệp mang `cutNote` ở cuối: "trang 28 trên tổng 94 trang",
 * hoặc `""` khi tệp không có số trang. `null` khi tệp không bị cắt.
 */
export function readUpTo(text: string): string | null {
  const note = text.match(/\n\n\[Tệp dài nên đã bị CẮT BỚT từ đây(?:: chỉ đọc tới (trang [^.\]]+))?\.[^\]]*\]$/);
  return note ? (note[1] ?? "") : null;
}

/** Chỗ phải chừa cho `cutNote` khi cắt theo token — tính ở trường hợp dài nhất. */
export const CUT_NOTE_TOKENS = textTokens(cutNote("(9999 trang) --- Trang 9999 ---"));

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
