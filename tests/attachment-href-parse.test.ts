import { describe, it, expect } from "vitest";
import { attachmentHref, pathFromAttachmentHref } from "@/lib/attachment-source";

const USER = "11111111-1111-1111-1111-111111111111";
const CHAT = "33333333-3333-3333-3333-333333333333";
const OBJ = "44444444-4444-4444-4444-444444444444.png";
const PATH = `${USER}/${CHAT}/${OBJ}`;

describe("pathFromAttachmentHref", () => {
  /**
   * Phép nghịch của `attachmentHref`. Client gửi lên một địa chỉ, server phải
   * lấy lại được đúng đường dẫn để ghi vào database — nếu hai hàm lệch nhau thì
   * tệp vừa nạp lên sẽ được lưu với một đường dẫn không trỏ tới đâu cả.
   */
  it("lấy lại đúng đường dẫn mà attachmentHref đã tạo", () => {
    const href = attachmentHref({ mediaType: "image/png", path: PATH })!;
    expect(pathFromAttachmentHref(href)).toBe(PATH);
  });

  it("giải mã phần trăm, khớp với cách attachmentHref mã hoá", () => {
    expect(pathFromAttachmentHref(`/api/attachments/${USER}/${CHAT}/${OBJ}`)).toBe(PATH);
  });

  /**
   * Đây là đường dữ liệu ĐI TỪ CLIENT LÊN, nên mọi thứ ở đây đều là thứ người
   * ta có thể tự gõ. Sai khuôn thì trả null, không cố đoán.
   */
  it("từ chối mọi thứ không đúng khuôn", () => {
    expect(pathFromAttachmentHref("data:image/png;base64,AAAA")).toBeNull();
    expect(pathFromAttachmentHref("https://example.com/api/attachments/a/b/c.png")).toBeNull();
    expect(pathFromAttachmentHref("/api/attachments/")).toBeNull();
    expect(pathFromAttachmentHref("/api/attachments/linhtinh")).toBeNull();
    expect(pathFromAttachmentHref(`/api/attachments/${USER}/${CHAT}`)).toBeNull();
    expect(pathFromAttachmentHref("")).toBeNull();
  });

  /**
   * Thoát thư mục phải rụng ở ĐÂY chứ không dựa vào chỗ gọi nhớ kiểm lại.
   * Đường dẫn này sẽ được ghi thẳng vào cột `attachments`.
   */
  it("từ chối mọi kiểu thoát thư mục", () => {
    expect(pathFromAttachmentHref(`/api/attachments/${USER}/../${CHAT}/${OBJ}`)).toBeNull();
    expect(pathFromAttachmentHref(`/api/attachments/../${USER}/${CHAT}/${OBJ}`)).toBeNull();
    // Dạng đã mã hoá phần trăm của "..", vì `decodeURIComponent` chạy trước.
    expect(pathFromAttachmentHref(`/api/attachments/${USER}/%2E%2E/${CHAT}/${OBJ}`)).toBeNull();
  });
});
