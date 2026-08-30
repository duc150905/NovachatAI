import { describe, it, expect } from "vitest";
import type { MessageAttachment } from "@/db/schema";
import { attachmentBytes, attachmentSource } from "@/lib/attachment-source";

const USER = "11111111-1111-1111-1111-111111111111";
const CHAT = "33333333-3333-3333-3333-333333333333";
const OBJ = "44444444-4444-4444-4444-444444444444.png";
const PATH = `${USER}/${CHAT}/${OBJ}`;

function dataUrl(bytes: number): string {
  return `data:image/png;base64,${"A".repeat((bytes * 4) / 3)}`;
}

const png = (extra: Partial<MessageAttachment>): MessageAttachment => ({
  mediaType: "image/png",
  ...extra,
});

describe("attachmentSource", () => {
  it("chỉ có data URL thì trả dạng cũ", () => {
    expect(attachmentSource(png({ url: dataUrl(300) }))).toEqual({
      kind: "data",
      url: dataUrl(300),
    });
  });

  it("chỉ có path thì trả dạng mới", () => {
    expect(attachmentSource(png({ path: PATH }))).toEqual({ kind: "stored", path: PATH });
  });

  /**
   * Có cả hai là dữ liệu không nhất quán — chỉ xảy ra nếu script chuyển đổi
   * dừng giữa chừng. `path` thắng vì nó là dạng đích, và vì bản trên Storage là
   * bản vừa được ghi ra.
   */
  it("có cả hai thì path thắng", () => {
    expect(attachmentSource(png({ url: dataUrl(300), path: PATH }))).toEqual({
      kind: "stored",
      path: PATH,
    });
  });

  /**
   * Nhưng path HỎNG thì phải lui về data URL nếu còn, chứ không mất luôn tấm
   * ảnh. Đây là tình huống thật của một lần chuyển đổi ghi sai đường dẫn.
   */
  it("path hỏng mà còn data URL thì dùng data URL", () => {
    expect(attachmentSource(png({ url: dataUrl(300), path: "../../etc/passwd" }))).toEqual({
      kind: "data",
      url: dataUrl(300),
    });
  });

  it("không có gì dùng được thì trả null", () => {
    expect(attachmentSource(png({}))).toBeNull();
    expect(attachmentSource(png({ path: "linh tinh" }))).toBeNull();
    expect(attachmentSource(png({ url: "https://example.com/anh.png" }))).toBeNull();
  });

  /**
   * KHÔNG áp trần dung lượng ở đây, dù `isSafeAttachmentUrl` có.
   *
   * Trần là luật lúc GHI. Đem nó ra áp lúc ĐỌC thì một hàng cũ ghi từ trước khi
   * trần siết lại sẽ biến mất khỏi lịch sử của người dùng — họ mất một tấm ảnh
   * mà không ai đụng vào nó cả.
   */
  it("không từ chối data URL cũ chỉ vì nó lớn", () => {
    const huge = png({ url: dataUrl(9 * 1024 * 1024) });
    expect(attachmentSource(huge)?.kind).toBe("data");
  });
});

describe("attachmentBytes", () => {
  it("dạng cũ suy ngược từ chính chuỗi base64", () => {
    expect(attachmentBytes(png({ url: dataUrl(3000) }))).toBe(3000);
  });

  /**
   * Dạng mới KHÔNG suy ra được — đường dẫn không mang thông tin dung lượng.
   * Đó là lý do `MessageAttachment` phải có thêm trường `bytes`.
   */
  it("dạng mới đọc từ trường bytes", () => {
    expect(attachmentBytes(png({ path: PATH, bytes: 4096 }))).toBe(4096);
  });

  /**
   * Thiếu `bytes` thì trả 0, KHÔNG ném lỗi và cũng không đoán bừa một con số.
   * Cả trần 15MB lẫn cửa sổ lịch sử đều cộng dồn giá trị này; đoán cao thì chặn
   * oan người dùng, đoán thấp thì trần mất tác dụng. 0 là thứ duy nhất trung
   * thực với "không biết".
   */
  it("dạng mới thiếu bytes thì trả 0", () => {
    expect(attachmentBytes(png({ path: PATH }))).toBe(0);
    expect(attachmentBytes(png({}))).toBe(0);
  });
});
