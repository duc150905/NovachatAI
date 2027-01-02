import { isFileUIPart, type UIMessage } from "ai";
import { attachmentUrlBytes, MAX_TOTAL_BYTES } from "./attachments";
import { pathFromAttachmentHref } from "./attachment-source";

/**
 * Cắt bớt lịch sử TRƯỚC KHI gửi lên model.
 *
 * Vì sao cần: client gửi lại TOÀN BỘ cuộc trò chuyện ở mỗi lượt, kèm mọi tệp
 * đính kèm cũ dưới dạng data URL base64. Nghĩa là một cuộc trò chuyện có ba tấm
 * ảnh sẽ gửi lại đúng ba tấm ảnh đó ở lượt thứ tư, thứ năm, thứ hai mươi — dù
 * người dùng từ lâu đã chuyển sang hỏi chuyện khác. Đo thực tế: TPM chạm
 * 154K/250K trong khi phần chữ chiếm không đáng kể.
 *
 * HAI TRẦN RIÊNG, cố ý không gộp:
 *
 *   - Số tin nhắn  — giữ cho ngữ cảnh hội thoại không phình vô hạn.
 *   - Dung lượng đính kèm — giữ cho payload không phình vô hạn.
 *
 * Gộp làm một (kiểu "giữ 10 tin nhắn cuối") thì sai ở cả hai đầu: mười tin nhắn
 * toàn chữ là quá ít trí nhớ, còn mười tin nhắn toàn ảnh vẫn là 50MB. Chữ rẻ,
 * ảnh đắt — nên đong bằng hai cái cân khác nhau.
 *
 * ĐÁNH ĐỔI ĐÃ BIẾT VÀ ĐÃ CHẤP NHẬN: model quên ngữ cảnh cũ. Đây là quyết định
 * sản phẩm, không phải thiếu sót — thứ thay thế nó là tóm tắt lịch sử bằng một
 * lượt gọi model nữa, mà lượt gọi đó lại tiêu đúng cái hạn mức đang cần cứu.
 */

/**
 * Số tin nhắn tối đa gửi lên model — 15 lượt hỏi đáp.
 *
 * Không phải một con số đo được, mà là chỗ dừng giữa hai cái giá: ngắn hơn thì
 * model quên giữa chừng một cuộc trò chuyện bình thường, dài hơn thì phần chữ
 * bắt đầu đáng kể trong khi lợi ích thêm gần bằng không.
 */
export const MAX_HISTORY_MESSAGES = 30;

/**
 * Trần tổng dung lượng tệp đính kèm của các tin CŨ HƠN tin gần nhất có tệp.
 *
 * Tệp của tin vừa gửi và của tin gần nhất có tệp KHÔNG tiêu vào trần này, chúng
 * chỉ chịu `MAX_TOTAL_BYTES` (15MB). Đặt thấp hơn hẳn vì tệp cũ bị gửi lại ở mỗi
 * lượt. Tất cả cộng lại vẫn không vượt `MAX_TOTAL_BYTES` — xem
 * `windowAttachments`.
 */
export const MAX_HISTORY_ATTACHMENT_BYTES = 4 * 1024 * 1024;

/**
 * Trần tổng số chữ gửi lên model, khoảng 34.000 token tiếng Việt.
 *
 * Ba mươi tin ở mức tối đa là 600.000 ký tự, nên đếm tin nhắn thôi không đủ chặn.
 */
export const MAX_HISTORY_TEXT_CHARS = 120_000;

export type HistoryWindowOptions = {
  maxTextChars?: number;
  maxMessages?: number;
  maxAttachmentBytes?: number;
  /** Trần của MỌI tệp trong một lượt, cũ lẫn mới. Mặc định `MAX_TOTAL_BYTES`. */
  maxTotalBytes?: number;
  /**
   * Dung lượng THẬT của các object trên Storage, theo đường dẫn.
   *
   * BẮT BUỘC phải truyền vào khi lịch sử có đính kèm dạng Storage. Không có nó,
   * `attachmentUrlBytes` sẽ tính dung lượng bằng cách cắt chuỗi sau dấu phẩy
   * của một data URL — mà `/api/attachments/...` không có dấu phẩy, nên nó trả
   * về độ dài của chính địa chỉ, khoảng 99 byte, cho cả một tệp 3MB.
   *
   * Đó là một lỗi ĐÃ XẢY RA và hoàn toàn im lặng: trần không bao giờ chạm tới,
   * không ảnh nào bị bỏ, và mọi tệp trong cuộc trò chuyện được gửi lên model ở
   * mọi lượt — đúng thứ tệp này sinh ra để chặn. Người dùng thấy nó dưới dạng
   * "đính tệp mới, hỏi tóm tắt, model trả lời về một tệp cũ khác".
   */
  attachmentSizes?: Map<string, number>;
};

/**
 * Lùi điểm bắt đầu tới tin nhắn `user` gần nhất.
 *
 * Gemini từ chối một lịch sử mở đầu bằng lượt của model. Cắt đúng bằng con số
 * sẽ rơi vào giữa một lượt khoảng một nửa số lần, nên phải lùi — lùi chứ không
 * tiến, để không bao giờ cắt nhiều hơn trần đã đặt.
 */
function startOfTurn(messages: UIMessage[], from: number): number {
  for (let i = from; i < messages.length; i++) {
    if (messages[i].role === "user") return i;
  }
  // Đuôi không có tin nhắn user nào (không nên xảy ra, nhưng dữ liệu cũ thì
  // không hứa gì cả): cắt đúng con số còn hơn ném lỗi giữa một lượt chat.
  return from;
}

function takeRecentTurns(messages: UIMessage[], maxMessages: number): UIMessage[] {
  if (messages.length <= maxMessages) return messages;
  return messages.slice(startOfTurn(messages, messages.length - maxMessages));
}

function textLength(message: UIMessage): number {
  return message.parts.reduce((sum, part) => sum + (part.type === "text" ? part.text.length : 0), 0);
}

/** Giữ các lượt mới nhất còn nằm trong trần chữ. Tin cuối cùng luôn được giữ. */
function takeWithinTextLimit(messages: UIMessage[], maxChars: number): UIMessage[] {
  let total = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    total += textLength(messages[i]);
    if (total > maxChars && i < messages.length - 1) {
      return messages.slice(startOfTurn(messages, i + 1));
    }
  }
  return messages;
}

/** Bỏ phần tệp, để lại một dòng nói rõ đã bỏ — xem lý do ở chỗ gọi. */
function stripAttachments(message: UIMessage, dropped: number): UIMessage {
  return {
    ...message,
    parts: [
      ...message.parts.filter((part) => !isFileUIPart(part)),
      {
        type: "text",
        text: `[đã lược bỏ ${dropped} tệp đính kèm của lượt trước để tiết kiệm hạn mức]`,
      },
    ],
  };
}

/**
 * Dung lượng của một tệp đính kèm trong lịch sử.
 *
 * Dạng Storage tra từ bảng `storage.objects` (chỗ gọi truyền vào); dạng data
 * URL cũ thì suy ngược từ chính chuỗi base64. Không biết thì trả 0 — object
 * không có trong bảng thì cũng không tải về được, nên nó không tiêu tốn gì.
 */
function partBytes(url: string, sizes: Map<string, number>): number {
  const path = pathFromAttachmentHref(url);
  if (path !== null) return sizes.get(path) ?? 0;
  return attachmentUrlBytes(url);
}

/**
 * Duyệt từ MỚI VỀ CŨ, giữ tệp tới khi hết trần rồi bỏ tất cả phần còn lại.
 *
 * "Bỏ tất cả phần còn lại" chứ không phải "tiếp tục nhặt cái nào vừa": nhặt
 * tiếp sẽ cho ra những cuộc trò chuyện mà một ảnh CŨ còn nguyên trong khi một
 * ảnh MỚI hơn đã bị bỏ, chỉ vì cái cũ nhẹ hơn. Nhìn từ phía người dùng thì đó
 * là lỗi, và nhìn từ phía model thì thứ tự trước sau không còn đáng tin.
 *
 * Ba mức, từ mới về cũ:
 *   1. Tin vừa gửi: luôn giữ đủ. Nó đã qua trần 15MB ở route, và bỏ tệp của nó là
 *      phá đúng việc người dùng vừa yêu cầu.
 *   2. Tin gần nhất trước đó có tệp: giữ đủ nếu cộng với tin vừa gửi không quá
 *      `maxTotalBytes`. Câu hỏi tiếp theo thường là về chính những tệp này.
 *   3. Các tin cũ hơn nữa: chung `maxAttachmentBytes`, và chỉ trong phần còn lại
 *      dưới `maxTotalBytes`.
 *
 * Trước đây mức 2 cũng chịu trần của mức 3, nên một PDF 4,5MB chỉ đọc được ở câu
 * hỏi đầu tiên: câu thứ hai model đã mất nó, trong khi màn hình vẫn hiện.
 *
 * `maxTotalBytes` là mức `inlineStoredFileParts` tải về, và đã đo là cả bốn model
 * Gemini nhận.
 */
function windowAttachments(
  messages: UIMessage[],
  maxAttachmentBytes: number,
  maxTotalBytes: number,
  sizes: Map<string, number>
): UIMessage[] {
  const out = [...messages];
  const last = messages.length - 1;
  if (last < 0) return out;

  const newestBytes = messages[last].parts
    .filter(isFileUIPart)
    .reduce((sum, part) => sum + partBytes(part.url, sizes), 0);
  let totalLeft = Math.max(0, maxTotalBytes - newestBytes);
  let olderLeft = maxAttachmentBytes;
  let isMostRecent = true;
  let exhausted = false;

  for (let i = last - 1; i >= 0; i--) {
    const message = messages[i];
    const fileParts = message.parts.filter(isFileUIPart);
    if (fileParts.length === 0) continue;

    const bytes = fileParts.reduce((sum, part) => sum + partBytes(part.url, sizes), 0);

    const room = isMostRecent ? totalLeft : Math.min(olderLeft, totalLeft);
    if (!exhausted && bytes <= room) {
      totalLeft -= bytes;
      if (!isMostRecent) olderLeft -= bytes;
      isMostRecent = false;
      continue;
    }

    exhausted = true;
    out[i] = stripAttachments(message, fileParts.length);
  }

  return out;
}

/**
 * Trả về một mảng MỚI — không bao giờ sửa mảng gọi tới.
 *
 * Quan trọng vì cùng một mảng đó còn được route dùng làm `originalMessages` cho
 * `toUIMessageStream`, tức là thứ quay về màn hình người dùng. Sửa tại chỗ ở
 * đây sẽ làm tin nhắn biến mất khỏi giao diện, và triệu chứng sẽ hiện ra rất xa
 * chỗ gây ra nó.
 */
export function applyHistoryWindow(
  messages: UIMessage[],
  options: HistoryWindowOptions = {}
): UIMessage[] {
  return windowAttachments(
    takeWithinTextLimit(
      takeRecentTurns(messages, options.maxMessages ?? MAX_HISTORY_MESSAGES),
      options.maxTextChars ?? MAX_HISTORY_TEXT_CHARS
    ),
    options.maxAttachmentBytes ?? MAX_HISTORY_ATTACHMENT_BYTES,
    options.maxTotalBytes ?? MAX_TOTAL_BYTES,
    options.attachmentSizes ?? new Map()
  );
}
