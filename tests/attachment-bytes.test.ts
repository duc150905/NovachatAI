import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MessageAttachment } from "@/db/schema";

/**
 * Lấy bytes thật của một tệp đính kèm, cho hai bộ xuất PDF và Word.
 *
 * Ranh giới bị giả lập là Supabase Storage — dịch vụ ngoài. Phần chọn tải cái
 * gì, bỏ cái gì, và dừng ở đâu thì chạy thật.
 */

const downloads: string[] = [];
let failFor: Set<string> = new Set();
let sizes: Record<string, number> = {};

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    storage: {
      from: () => ({
        download: async (path: string) => {
          downloads.push(path);
          if (failFor.has(path)) return { data: null, error: new Error("not found") };
          const size = sizes[path] ?? 10;
          return { data: new Blob([new Uint8Array(size)]), error: null };
        },
      }),
    },
  }),
}));

const USER = "11111111-1111-1111-1111-111111111111";
const CHAT = "33333333-3333-3333-3333-333333333333";
const pathFor = (n: number) =>
  `${USER}/${CHAT}/4444444${n}-4444-4444-4444-444444444444.png`;

const stored = (n: number, bytes?: number): MessageAttachment => ({
  mediaType: "image/png",
  filename: `anh${n}.png`,
  path: pathFor(n),
  ...(bytes === undefined ? {} : { bytes }),
});

const inline = (base64: string): MessageAttachment => ({
  mediaType: "image/png",
  filename: "cu.png",
  url: `data:image/png;base64,${base64}`,
});

async function lib() {
  return import("@/lib/attachment-bytes");
}

beforeEach(() => {
  downloads.length = 0;
  failFor = new Set();
  sizes = {};
});

describe("downloadStoredAttachments", () => {
  it("chỉ tải dạng Storage, KHÔNG đụng tới data URL", async () => {
    const { downloadStoredAttachments } = await lib();
    await downloadStoredAttachments([inline("AAAA"), stored(1)], 1000);

    expect(downloads).toEqual([pathFor(1)]);
  });

  it("mỗi đường dẫn chỉ tải một lần dù xuất hiện nhiều nơi", async () => {
    const { downloadStoredAttachments } = await lib();
    await downloadStoredAttachments([stored(1), stored(1), stored(1)], 1000);

    expect(downloads).toHaveLength(1);
  });

  /**
   * Trần tồn tại vì một cuộc trò chuyện 500 tin nhắn có thể mang theo hàng trăm
   * ảnh; tải hết về rồi mới nhớ ra là có trần thì tiến trình đã chết trước đó.
   * Dừng NGAY khi đã đủ, không tải nốt cho biết.
   */
  it("dừng tải khi chạm trần, không tải nốt phần còn lại", async () => {
    const { downloadStoredAttachments } = await lib();
    sizes = { [pathFor(1)]: 600, [pathFor(2)]: 600, [pathFor(3)]: 600 };

    const map = await downloadStoredAttachments([stored(1), stored(2), stored(3)], 1000);

    // Cái thứ nhất lọt; cái thứ hai đẩy tổng vượt trần nên là cái cuối được tải.
    expect(downloads.length).toBeLessThanOrEqual(2);
    expect(map.has(pathFor(3))).toBe(false);
  });

  /**
   * Một tệp tải hỏng KHÔNG được làm hỏng cả bản xuất. Người dùng thà nhận một
   * tài liệu thiếu đúng một tấm ảnh còn hơn nhận một lỗi 500.
   */
  it("tải hỏng một tệp thì bỏ qua nó và đi tiếp", async () => {
    const { downloadStoredAttachments } = await lib();
    failFor = new Set([pathFor(1)]);

    const map = await downloadStoredAttachments([stored(1), stored(2)], 1000);

    expect(map.has(pathFor(1))).toBe(false);
    expect(map.has(pathFor(2))).toBe(true);
  });

  it("đường dẫn hỏng thì không gửi đi tải", async () => {
    const { downloadStoredAttachments } = await lib();
    await downloadStoredAttachments(
      [{ mediaType: "image/png", path: "../../etc/passwd" }],
      1000
    );

    expect(downloads).toHaveLength(0);
  });
});

describe("attachmentBuffer", () => {
  it("data URL thành Buffer, không cần map", async () => {
    const { attachmentBuffer } = await lib();
    const base64 = Buffer.from("xin chào").toString("base64");

    const prepared = attachmentBuffer(inline(base64), new Map());

    expect(prepared?.data.toString()).toBe("xin chào");
    expect(prepared?.mediaType).toBe("image/png");
  });

  it("dạng Storage lấy từ map đã tải", async () => {
    const { attachmentBuffer } = await lib();
    const map = new Map([
      [pathFor(1), { data: Buffer.from("abc"), mediaType: "image/png" }],
    ]);

    expect(attachmentBuffer(stored(1), map)?.data.toString()).toBe("abc");
  });

  /**
   * Không có trong map = chưa tải được (hỏng, hoặc đã chạm trần). Trả null để
   * chỗ gọi rơi vào nhánh "thay bằng dòng chữ" vốn đã có sẵn.
   */
  it("dạng Storage không có trong map thì trả null", async () => {
    const { attachmentBuffer } = await lib();
    expect(attachmentBuffer(stored(1), new Map())).toBeNull();
  });

  it("data URL rác thì trả null chứ không ném lỗi", async () => {
    const { attachmentBuffer } = await lib();
    expect(attachmentBuffer({ mediaType: "image/png" }, new Map())).toBeNull();
  });
});
