import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import type { MessageAttachment } from "@/db/schema";
import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { ChatDocument } from "@/lib/pdf/chat-document";
import { registerPdfFonts } from "@/lib/pdf/fonts";
import { buildChatDocx } from "@/lib/docx/chat-document";
import { bufferXml } from "./helpers/docx";

/**
 * webp trong bản xuất PDF và Word.
 *
 * `image/webp` nằm trong ACCEPTED_FILE_TYPES nên nạp lên được, hiện trên màn
 * hình được, phóng to được — rồi âm thầm thành một dòng chữ trong tài liệu, vì
 * cả react-pdf lẫn docx đều không đọc được webp. Người dùng chỉ phát hiện SAU
 * KHI đã gửi file cho người khác.
 *
 * Cách chữa là đổi sang PNG trước khi nhúng. Bài test dựng webp THẬT bằng
 * sharp, không dùng chuỗi giả: cả việc phát hiện lẫn việc đổi định dạng đều
 * đọc phần đầu tệp, nên một chuỗi bừa sẽ rơi xuống nhánh hỏng và bài test xanh
 * vì lý do sai.
 */

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

const downloads = new Map<string, Buffer>();

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    storage: {
      from: () => ({
        download: async (path: string) => {
          const buf = downloads.get(path);
          if (!buf) return { data: null, error: new Error("not found") };
          return { data: new Blob([new Uint8Array(buf)]), error: null };
        },
      }),
    },
  }),
}));

const USER = "11111111-1111-1111-1111-111111111111";
const CHAT = "33333333-3333-3333-3333-333333333333";
const pathFor = (n: string) => `${USER}/${CHAT}/aaaaaaaa-0000-4000-8000-00000000000${n}.webp`;

const stored = (path: string, mediaType: string): MessageAttachment => ({
  mediaType,
  filename: "anh",
  path,
});

async function lib() {
  return import("@/lib/attachment-bytes");
}

beforeEach(() => {
  downloads.clear();
});

describe("chuẩn bị bytes để nhúng", () => {
  it("đổi webp sang PNG và báo lại kiểu MỚI", async () => {
    const webp = await sharp(PNG_1X1).webp().toBuffer();
    expect(webp.subarray(0, 4).toString()).toBe("RIFF"); // đúng là webp thật

    const path = pathFor("1");
    downloads.set(path, webp);
    const { prepareAttachmentsForDocument } = await lib();

    const map = await prepareAttachmentsForDocument([stored(path, "image/webp")], 1_000_000);
    const prepared = map.get(path);

    expect(prepared).toBeTruthy();
    // Bytes phải LÀ PNG, không còn là webp.
    expect(prepared!.data.subarray(1, 4).toString()).toBe("PNG");
    // Và kiểu phải đi theo, nếu không bộ dựng vẫn tưởng đang cầm webp.
    expect(prepared!.mediaType).toBe("image/png");
  });

  it("PNG và JPEG đi qua nguyên vẹn, không tốn một lượt giải mã nào", async () => {
    const path = pathFor("2");
    downloads.set(path, PNG_1X1);
    const { prepareAttachmentsForDocument } = await lib();

    const map = await prepareAttachmentsForDocument([stored(path, "image/png")], 1_000_000);
    const prepared = map.get(path);

    expect(prepared!.mediaType).toBe("image/png");
    // So sánh bằng nội dung: nếu bị đưa qua sharp thì bytes sẽ khác đi.
    expect(prepared!.data.equals(PNG_1X1)).toBe(true);
  });

  /**
   * `sharp` là thư viện native — nó vắng mặt hoặc hỏng nhị phân trên một máy
   * khác là chuyện có thật. Khi đó tệp phải bị BỎ QUA để rơi vào nhánh chữ
   * thay thế, chứ không được làm hỏng cả bản xuất.
   */
  it("đổi định dạng hỏng thì bỏ qua tệp, không ném lỗi", async () => {
    const path = pathFor("3");
    // Không phải ảnh gì cả — sharp sẽ ném lỗi khi đọc.
    downloads.set(path, Buffer.from("day khong phai anh"));
    const { prepareAttachmentsForDocument } = await lib();

    const map = await prepareAttachmentsForDocument([stored(path, "image/webp")], 1_000_000);

    expect(map.has(path)).toBe(false);
  });

  /**
   * Trần dung lượng phải tính trên bytes SAU khi đổi, vì đó mới là thứ đi vào
   * tài liệu. PNG thường lớn hơn webp khá nhiều.
   */
  it("tính trần theo dung lượng sau khi đổi", async () => {
    const webp = await sharp(PNG_1X1).webp().toBuffer();
    const a = pathFor("4");
    const b = pathFor("5");
    downloads.set(a, webp);
    downloads.set(b, webp);
    const { prepareAttachmentsForDocument } = await lib();

    const png = await sharp(webp).png().toBuffer();
    // Trần chỉ vừa đúng MỘT tấm sau khi đổi.
    const map = await prepareAttachmentsForDocument(
      [stored(a, "image/webp"), stored(b, "image/webp")],
      png.length
    );

    expect(map.size).toBe(1);
  });
});

/**
 * Chuỗi ĐẦY ĐỦ với một tệp webp thật: tải về → đổi sang PNG → nhúng vào tài liệu.
 *
 * Hai bài ở trên kiểm hai nửa riêng, và chính khoảng giữa mới là chỗ bản sửa
 * đầu tiên hỏng: `RENDERABLE_MEDIA_TYPES` loại webp TRƯỚC khi phần đổi định
 * dạng kịp chạy, nên mỗi nửa đều đúng mà ghép lại thì không làm gì cả.
 */
describe("webp đi trọn từ Storage tới tài liệu", () => {
  const CREATED = new Date("2026-08-30T03:00:00Z");
  const path = pathFor("9");

  async function preparedMap() {
    const webp = await sharp(PNG_1X1).webp().toBuffer();
    downloads.set(path, webp);
    const { prepareAttachmentsForDocument } = await lib();
    return prepareAttachmentsForDocument([stored(path, "image/webp")], 1_000_000);
  }

  const attachments: MessageAttachment[] = [
    { mediaType: "image/webp", filename: "anh.webp", path, bytes: 96 },
  ];

  it("vào được bản PDF", async () => {
    const storedBytes = await preparedMap();
    registerPdfFonts();

    const buffer = await renderToBuffer(
      createElement(ChatDocument, {
        title: "webp",
        createdAt: CREATED,
        messages: [{ id: "1", role: "user", content: "ảnh", attachments }],
        storedBytes,
      })
    );

    expect(/\/Subtype\s*\/Image/.test(buffer.toString("latin1"))).toBe(true);
  });

  it("vào được bản Word", async () => {
    const storedBytes = await preparedMap();

    const buffer = await buildChatDocx({
      title: "webp",
      createdAt: CREATED,
      truncated: false,
      messages: [{ id: "1", role: "user", content: "ảnh", attachments }],
      storedBytes,
    });

    expect(await bufferXml(buffer)).toContain("<w:drawing>");
  });
});

/**
 * Hợp đồng của `downloadStoredAttachments` sau khi tách hai mối quan tâm.
 *
 * Nó trả BYTES THÔ. Việc lọc và đổi định dạng thuộc về
 * `prepareAttachmentsForDocument`. Gộp lại là lỗi đã trả giá một lần: PDF bị
 * lặng lẽ loại khỏi phần gửi lên model, nên người dùng đính một file rồi hỏi
 * "tóm tắt giúp" và nhận về câu trả lời không nhắc gì tới nó.
 */
describe("downloadStoredAttachments — không lọc, không đổi", () => {
  it("giữ nguyên PDF, thứ mà bộ xuất tài liệu sẽ từ chối", async () => {
    const path = `${USER}/${CHAT}/aaaaaaaa-0000-4000-8000-000000000010.pdf`;
    const pdf = Buffer.from("%PDF-1.4 gia lam");
    downloads.set(path, pdf);
    const { downloadStoredAttachments, prepareAttachmentsForDocument } = await lib();

    const forModel = await downloadStoredAttachments(
      [stored(path, "application/pdf")],
      1_000_000
    );
    expect(forModel.get(path)?.data.equals(pdf)).toBe(true);
    expect(forModel.get(path)?.mediaType).toBe("application/pdf");

    // Cùng tệp đó, đường tài liệu thì loại — và đó mới là đúng.
    const forDocument = await prepareAttachmentsForDocument(
      [stored(path, "application/pdf")],
      1_000_000
    );
    expect(forDocument.has(path)).toBe(false);
  });

  it("giữ nguyên webp, KHÔNG đổi sang PNG — model đọc webp được", async () => {
    const path = `${USER}/${CHAT}/aaaaaaaa-0000-4000-8000-000000000011.webp`;
    const webp = await sharp(PNG_1X1).webp().toBuffer();
    downloads.set(path, webp);
    const { downloadStoredAttachments } = await lib();

    const map = await downloadStoredAttachments([stored(path, "image/webp")], 1_000_000);

    expect(map.get(path)?.data.subarray(0, 4).toString()).toBe("RIFF");
    expect(map.get(path)?.mediaType).toBe("image/webp");
  });
});
