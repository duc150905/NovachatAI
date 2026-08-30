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
 * Đường dẫn dùng được cho `<img src>` hoặc `<a href>`, hoặc null.
 *
 * Dạng cũ trả về chính data URL — chữ đã nằm sẵn trong tay, không có lý do đi
 * vòng qua server.
 *
 * Dạng Storage trả về địa chỉ của CHÍNH APP, KHÔNG phải một signed URL.
 *
 * Đây là điểm mấu chốt. Ký sẵn một URL rồi nhúng vào dữ liệu gửi xuống trang
 * thì nó mang theo một hạn dùng: tab mở quá hạn sẽ hiện toàn ảnh vỡ, và người
 * dùng không có cách nào biết vì sao ngoài việc tải lại trang. Kéo dài hạn ra
 * cũng không cứu được — chỉ dời cái hỏng đi xa hơn, đổi lại là một URL sống lâu
 * lọt ra ngoài lịch sử duyệt web và log.
 *
 * Địa chỉ này thì ổn định. Mỗi lần trình duyệt tải ảnh, route ký lại một URL
 * ngắn hạn mới và chuyển hướng sang đó.
 */
export function attachmentHref(attachment: MessageAttachment): string | null {
  const source = attachmentSource(attachment);
  if (source === null) return null;
  if (source.kind === "data") return source.url;

  // Mã hoá TỪNG ĐOẠN, không mã hoá cả chuỗi: `encodeURIComponent` trên toàn
  // đường dẫn sẽ biến dấu `/` thành `%2F` và route động `[...path]` không còn
  // tách ra được ba đoạn nữa. Đường dẫn app sinh ra hôm nay chỉ có uuid và dấu
  // chấm, nhưng dựa vào điều đó là dựa vào một luật nằm ở tệp khác.
  const encoded = source.path.split("/").map(encodeURIComponent).join("/");
  return `${ATTACHMENT_HREF_PREFIX}${encoded}`;
}

/** Tiền tố của mọi địa chỉ do `attachmentHref` sinh ra. */
const ATTACHMENT_HREF_PREFIX = "/api/attachments/";

/**
 * Phép NGHỊCH của `attachmentHref`: lấy lại đường dẫn Storage từ địa chỉ.
 *
 * Server cần nó vì client gửi lên một địa chỉ, còn thứ phải ghi vào database là
 * đường dẫn. Hai hàm này phải luôn khớp nhau — lệch một chút là tệp vừa nạp lên
 * được lưu với một đường dẫn không trỏ tới đâu cả, và ảnh biến mất ngay lần mở
 * lại đầu tiên.
 *
 * Đây là đường dữ liệu ĐI TỪ CLIENT LÊN, nên mọi thứ vào đây đều là thứ người
 * ta có thể tự gõ. Sai khuôn thì trả null, không cố đoán — và `..` phải rụng
 * ngay tại đây chứ không dựa vào chỗ gọi nhớ kiểm lại, vì giá trị này đi thẳng
 * vào cột `attachments`.
 */
export function pathFromAttachmentHref(href: string): string | null {
  if (!href.startsWith(ATTACHMENT_HREF_PREFIX)) return null;

  const encoded = href.slice(ATTACHMENT_HREF_PREFIX.length);
  if (!encoded) return null;

  let path: string;
  try {
    // Giải mã TỪNG ĐOẠN, đối xứng với cách `attachmentHref` mã hoá. Giải mã cả
    // chuỗi một lần sẽ biến `%2F` thành `/` và tạo ra thêm đoạn — tức là một
    // đường dẫn khác hẳn thứ client thật sự gửi.
    path = encoded.split("/").map(decodeURIComponent).join("/");
  } catch {
    // Chuỗi phần trăm hỏng (vd `%zz`) làm decodeURIComponent ném lỗi.
    return null;
  }

  // parseAttachmentPath là nơi luật hình dạng sống. Gọi lại nó ở đây thay vì
  // tự kiểm, để không bao giờ có hai bộ luật lệch nhau.
  return parseAttachmentPath(path) === null ? null : path;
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
