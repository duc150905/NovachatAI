import { describe, it, expect } from "vitest";
import type { MessageAttachment } from "@/db/schema";
import { attachmentHref } from "@/lib/attachment-source";

const USER = "11111111-1111-1111-1111-111111111111";
const CHAT = "33333333-3333-3333-3333-333333333333";
const OBJ = "44444444-4444-4444-4444-444444444444.png";
const PATH = `${USER}/${CHAT}/${OBJ}`;

const png = (extra: Partial<MessageAttachment>): MessageAttachment => ({
  mediaType: "image/png",
  ...extra,
});

const dataUrl = "data:image/png;base64,AAAA";

describe("attachmentHref", () => {
  it("dạng cũ trả về chính data URL, không đi vòng qua server", () => {
    expect(attachmentHref(png({ url: dataUrl }))).toBe(dataUrl);
  });

  /**
   * Dạng Storage KHÔNG trả về signed URL, mà trả về một địa chỉ của chính app.
   *
   * Signed URL hết hạn. Nhúng nó vào dữ liệu gửi xuống trang nghĩa là một tab
   * mở quá thời hạn sẽ hiện toàn ảnh vỡ, và người dùng không có cách nào biết
   * vì sao ngoài việc tải lại trang. Địa chỉ này thì ổn định; mỗi lần trình
   * duyệt tải ảnh, server ký lại một URL mới.
   */
  it("dạng Storage trả về địa chỉ ổn định của app, kèm nguyên đường dẫn", () => {
    expect(attachmentHref(png({ path: PATH }))).toBe(`/api/attachments/${PATH}`);
  });

  it("không có gì dùng được thì trả null", () => {
    expect(attachmentHref(png({}))).toBeNull();
    expect(attachmentHref(png({ path: "../../etc/passwd" }))).toBeNull();
  });

  /**
   * Đường dẫn đi vào một URL, nên phải mã hoá. Đường dẫn do app sinh ra chỉ có
   * uuid và dấu chấm nên hôm nay không có ký tự nào cần mã hoá — nhưng dựa vào
   * điều đó là dựa vào một luật ở tệp khác, và luật đó có thể đổi.
   */
  it("mã hoá từng đoạn đường dẫn, không để dấu gạch chéo bị nuốt", () => {
    const href = attachmentHref(png({ path: PATH }));
    // Ba đoạn ngăn bởi dấu / phải còn nguyên là ba đoạn.
    expect(href!.replace("/api/attachments/", "").split("/")).toHaveLength(3);
  });
});
