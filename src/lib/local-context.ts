/**
 * Ngân sách ngữ cảnh của model tự host — một chỗ duy nhất cho mọi con số.
 *
 * Mọi con số ở đây là ĐO được trên máy chủ app ngày 27–30/11/2026, không phải
 * đoán. Đổi GPU hoặc đặt `OLLAMA_CONTEXT_LENGTH` lớn hơn thì sửa ở đây, mọi
 * giới hạn khác (chữ tài liệu, số ảnh) tự giãn theo.
 *
 * Vì sao phải giữ ngân sách: Ollama tràn ngữ cảnh KHÔNG báo lỗi — nó lặng lẽ
 * cắt phần đầu prompt, có thể cắt luôn system prompt. Người dùng nhận một câu
 * trả lời sai mà không có gì đỏ.
 */

/** Ngữ cảnh mặc định của Ollama, thấy trong cột CONTEXT của `ollama ps`. */
export const LOCAL_CONTEXT_TOKENS = 4096;

/** Chừa cho câu trả lời. Một câu trả lời dài vừa phải là ~500–800 token. */
export const ANSWER_RESERVE_TOKENS = 1000;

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
 */
export const CHARS_PER_TOKEN = 3.5;

/**
 * Trần chữ của MỘT tài liệu (PDF hoặc Word) gửi cho model tự host.
 *
 * 6000 ký tự ≈ 1700 token. Cộng system prompt (~270 token đo được), chừa câu
 * trả lời, vẫn còn chỗ cho đúng một tấm ảnh — đủ cho "tài liệu kèm một trang
 * có hình".
 */
export const MAX_LOCAL_DOC_CHARS = 6000;

/**
 * Cạnh dài nhất của ảnh gửi cho model tự host.
 *
 * KHÔNG để tiết kiệm token (xem IMAGE_TOKENS) mà để tiết kiệm THỜI GIAN: đo
 * cùng một câu hỏi, ảnh 1800 px mất 13,6 giây, ảnh 900–1280 px mất ~4 giây, và
 * cả hai đều đọc đúng từng chữ. Ảnh chụp điện thoại thường 3000–4000 px.
 */
export const MAX_LOCAL_IMAGE_SIDE = 1280;

export function estimateTokens(chars: number): number {
  return Math.ceil(chars / CHARS_PER_TOKEN);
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
 * Còn chỗ cho bao nhiêu ảnh, khi phần CHỮ của lượt này đã tốn `textChars` ký tự.
 *
 * Luôn ít nhất 1: lượt này chỉ tới được model nhìn ảnh vì có ảnh, và gửi không
 * tấm nào thì chuyển model là vô nghĩa. Nếu chữ đã quá nhiều thì tấm ảnh duy
 * nhất đó có thể đẩy tràn — chấp nhận, vì bỏ ảnh đi là trả lời sai chắc chắn.
 */
export function imageSlots(textChars: number): number {
  const free = LOCAL_CONTEXT_TOKENS - ANSWER_RESERVE_TOKENS - estimateTokens(textChars);
  return Math.max(1, Math.floor(free / IMAGE_TOKENS));
}
