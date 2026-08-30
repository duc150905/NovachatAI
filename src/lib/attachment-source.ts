import type { MessageAttachment } from "@/db/schema";
import { ACCEPTED_FILE_TYPES } from "./attachments";
import { parseAttachmentPath } from "./storage-paths";

/**
 * Một tệp đính kèm đang nằm ở đâu — data URL cũ, hay object trong Storage.
 *
 * Tồn tại vì hai dạng phải sống song song: không thể chuyển hết dữ liệu cũ
 * trong một nhịp, nên mọi chỗ đọc đính kèm đều phải hiểu cả hai. Gom luật vào
 * đây thay vì rải `attachment.path ? ... : attachment.url` khắp mười mấy chỗ —
 * chỉ cần một chỗ quên là một tấm ảnh biến mất, và biến mất im lặng.
 */
export type AttachmentSource =
  | { kind: "data"; url: string }
  | { kind: "stored"; path: string };

/**
 * Data URL có ĐÚNG DẠNG không — CỐ Ý không kiểm dung lượng.
 *
 * `isSafeAttachmentUrl` trong attachments.ts có áp trần 5MB, và nó đúng ở chỗ
 * nó đứng: đó là luật lúc GHI và lúc gửi lên model. Đem trần đó ra áp lúc ĐỌC
 * thì một hàng ghi từ trước khi trần siết lại sẽ biến mất khỏi lịch sử của
 * người dùng — họ mất một tấm ảnh mà không ai đụng vào nó cả.
 *
 * Ở đây chỉ cần trả lời một câu: chuỗi này có phải data URL của một kiểu đã
 * duyệt không. Vẫn chặn `https://...` do client bịa ra, vẫn là whitelist.
 */
function isDisplayableDataUrl(url: string): boolean {
  const match = /^data:([^;,]+)[;,]/.exec(url);
  return match !== null && (ACCEPTED_FILE_TYPES as readonly string[]).includes(match[1]);
}

/**
 * Đính kèm này lấy ở đâu ra, hoặc null nếu không lấy được ở đâu cả.
 *
 * `path` thắng khi có cả hai: đó là dạng đích, và bản trên Storage là bản vừa
 * được ghi ra. NHƯNG một `path` hỏng thì lui về `url` thay vì trả null — nếu
 * một lần chuyển đổi ghi sai đường dẫn, tấm ảnh vẫn còn nguyên trong cột cũ và
 * không có lý do gì để vứt nó đi.
 */
export function attachmentSource(attachment: MessageAttachment): AttachmentSource | null {
  if (attachment.path && parseAttachmentPath(attachment.path) !== null) {
    return { kind: "stored", path: attachment.path };
  }
  if (attachment.url && isDisplayableDataUrl(attachment.url)) {
    return { kind: "data", url: attachment.url };
  }
  return null;
}

/**
 * Dung lượng byte, dùng cho trần 15MB ở route và cho cửa sổ lịch sử.
 *
 * Dạng cũ suy ngược được từ chính chuỗi base64 (4 ký tự = 3 byte). Dạng mới thì
 * KHÔNG — đường dẫn không mang thông tin đó, nên nó phải được lưu vào
 * `MessageAttachment.bytes` lúc nạp tệp lên.
 *
 * Thiếu thì trả 0, không đoán. Cả hai nơi dùng đều CỘNG DỒN giá trị này để so
 * với một trần: đoán cao thì chặn oan người dùng, đoán thấp thì trần mất tác
 * dụng. 0 là con số duy nhất trung thực với "không biết", và nó nghiêng về phía
 * không chặn oan ai.
 */
export function attachmentBytes(attachment: MessageAttachment): number {
  const source = attachmentSource(attachment);
  if (source === null) return 0;
  if (source.kind === "stored") return attachment.bytes ?? 0;

  const base64 = source.url.slice(source.url.indexOf(",") + 1);
  return (base64.length * 3) / 4;
}
