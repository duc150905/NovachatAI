import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { ChatDocument } from "@/lib/pdf/chat-document";
import { registerPdfFonts } from "@/lib/pdf/fonts";

/**
 * Nhúng ảnh vào bản PDF — CẢ HAI dạng đính kèm.
 *
 * Không bài test nào từng đi qua đường này. Nó vừa đổi từ `<Image src={dataURL}>`
 * sang `<Image src={{ data: Buffer, format }}>` để dùng được ảnh trên Storage,
 * và nếu react-pdf không nhận dạng thứ hai thì MỌI bản xuất có ảnh sẽ trả 500 —
 * đúng kiểu hỏng mà lint, tsc và build đều không thấy.
 */

/** PNG 1x1 hợp lệ. Phải là ảnh THẬT: react-pdf giải mã phần đầu tệp. */
const PNG_1X1_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const PATH =
  "11111111-1111-1111-1111-111111111111/33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444.png";

const CREATED = new Date("2026-08-27T03:00:00Z");

async function render(props: Parameters<typeof ChatDocument>[0]) {
  registerPdfFonts();
  return renderToBuffer(createElement(ChatDocument, props));
}

/**
 * PDF có chứa một đối tượng ảnh thật hay không.
 *
 * Kiểm bằng `/Subtype /Image` chứ KHÔNG bằng dung lượng tệp: đo thực tế cho
 * thấy bản CÓ ảnh lại nhỏ hơn bản không (15.117 so với 18.219 byte), vì dòng
 * chữ thay thế phải kéo thêm glyph từ font nhúng, còn tấm PNG 1x1 thì gần như
 * không tốn gì. Một phép so theo dung lượng sẽ xanh ngược.
 *
 * Và kiểm "dựng được tệp %PDF" thôi thì chưa đủ: react-pdf có thể bỏ qua một
 * ảnh nó không hiểu mà vẫn sinh ra tài liệu hợp lệ, nên bài test sẽ xanh đúng
 * lúc tính năng hỏng.
 */
function hasEmbeddedImage(buffer: Buffer): boolean {
  return /\/Subtype\s*\/Image/.test(buffer.toString("latin1"));
}

describe("xuất PDF: nhúng ảnh", () => {
  it("ảnh dạng data URL cũ vẫn dựng được tài liệu", async () => {
    const buffer = await render({
      title: "Có ảnh",
      createdAt: CREATED,
      messages: [
        {
          id: "1",
          role: "user",
          content: "ảnh đây",
          attachments: [
            {
              mediaType: "image/png",
              filename: "anh.png",
              url: `data:image/png;base64,${PNG_1X1_BASE64}`,
            },
          ],
        },
      ],
    });

    expect(buffer.subarray(0, 4).toString()).toBe("%PDF");
    expect(hasEmbeddedImage(buffer)).toBe(true);
  });

  /**
   * Đường đi MỚI: bytes tải sẵn từ Storage, đưa thẳng vào react-pdf dưới dạng
   * `{ data, format }`. Đây là thứ chưa từng chạy thật trước bước 5.
   */
  it("ảnh dạng Storage với bytes tải sẵn cũng dựng được tài liệu", async () => {
    const buffer = await render({
      title: "Có ảnh Storage",
      createdAt: CREATED,
      messages: [
        {
          id: "1",
          role: "user",
          content: "ảnh đây",
          attachments: [
            { mediaType: "image/png", filename: "anh.png", path: PATH, bytes: 70 },
          ],
        },
      ],
      storedBytes: new Map([
        [PATH, { data: Buffer.from(PNG_1X1_BASE64, "base64"), mediaType: "image/png" }],
      ]),
    });

    expect(buffer.subarray(0, 4).toString()).toBe("%PDF");
    expect(hasEmbeddedImage(buffer)).toBe(true);
  });


  /**
   * webp: hàng trong database vẫn ghi `image/webp`, nhưng bytes đã được đổi
   * sang PNG ở bước chuẩn bị. Bộ dựng phải đi theo kiểu của BYTES.
   *
   * Trước bài test này, webp bị loại ở phép lọc `RENDERABLE_MEDIA_TYPES` —
   * tức là phần đổi định dạng không bao giờ được gọi tới, và cả bản sửa nhìn
   * như đã xong.
   */
  it("ảnh webp (đã đổi sang PNG) được nhúng thật", async () => {
    const buffer = await render({
      title: "Có webp",
      createdAt: CREATED,
      messages: [
        {
          id: "1",
          role: "user",
          content: "ảnh webp",
          attachments: [
            { mediaType: "image/webp", filename: "anh.webp", path: PATH, bytes: 70 },
          ],
        },
      ],
      storedBytes: new Map([
        [PATH, { data: Buffer.from(PNG_1X1_BASE64, "base64"), mediaType: "image/png" }],
      ]),
    });

    expect(buffer.subarray(0, 4).toString()).toBe("%PDF");
    expect(hasEmbeddedImage(buffer)).toBe(true);
  });

  /**
   * Thiếu bytes (tải hỏng, hoặc đã chạm trần) phải lui về dòng chữ — KHÔNG
   * được ném lỗi và làm hỏng cả bản xuất vì một tấm ảnh.
   */
  it("ảnh dạng Storage THIẾU bytes thì vẫn ra tài liệu, không ném lỗi", async () => {
    const buffer = await render({
      title: "Thiếu bytes",
      createdAt: CREATED,
      messages: [
        {
          id: "1",
          role: "user",
          content: "ảnh đây",
          attachments: [
            { mediaType: "image/png", filename: "anh.png", path: PATH, bytes: 70 },
          ],
        },
      ],
      storedBytes: new Map(),
    });

    expect(buffer.subarray(0, 4).toString()).toBe("%PDF");
    expect(hasEmbeddedImage(buffer)).toBe(false);
  });
});
