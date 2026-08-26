import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { buildChatDocx } from "@/lib/docx/chat-document";

/**
 * Kiểm hình học của bảng trong tệp .docx xuất ra.
 *
 * Đọc thẳng XML thay vì tin vào đối tượng của thư viện: lỗi thật là thư viện
 * NHẬN width rồi không ghi ra XML, nên chỉ có tệp cuối cùng mới nói thật. Bản
 * cũ xuất ra lưới [100, 100, 100] — mỗi cột 0,07 inch — và Word tự đoán ra một
 * cái bảng bị bóp đến mức mỗi từ một dòng.
 */
const USABLE_WIDTH_DXA = 9026;

async function gridOf(markdown: string): Promise<number[]> {
  const buffer = await buildChatDocx({
    title: "Kiểm bảng",
    createdAt: new Date("2026-08-26T00:00:00Z"),
    messages: [{ id: "1", role: "assistant", content: markdown, attachments: null }],
    truncated: false,
  });
  const zip = await JSZip.loadAsync(buffer);
  const xml = await zip.file("word/document.xml")!.async("string");
  const match = xml.match(/<w:tblGrid>([\s\S]*?)<\/w:tblGrid>/);
  if (!match) throw new Error("tệp xuất ra không có tblGrid nào");
  return [...match[1].matchAll(/w:w="(\d+)"/g)].map((m) => Number(m[1]));
}

const TABLE = [
  "| Trường hợp | Độ phức tạp | Giải thích |",
  "|---|---|---|",
  "| Trung bình | O(n log n) | Chia mảng thành hai phần cân bằng ở mỗi bước đệ quy. |",
  "| Tồi tệ nhất | O(n^2) | Pivot luôn là phần tử nhỏ nhất hoặc lớn nhất của mảng đã sắp xếp ngược lại. |",
].join("\n");

describe("bảng trong bản xuất Word", () => {
  it("chiếm đúng trọn bề ngang trang", async () => {
    const grid = await gridOf(TABLE);
    expect(grid.reduce((sum, width) => sum + width, 0)).toBe(USABLE_WIDTH_DXA);
  });

  it("chia bề ngang theo lượng chữ, không chia đều", async () => {
    const [truongHop, doPhucTap, giaiThich] = await gridOf(TABLE);

    // Cột giải thích chứa nhiều chữ gấp mấy lần nên phải rộng hơn hẳn. Chia đều
    // thì nó xuống dòng mỗi từ một dòng trong khi hai cột kia bỏ trống nửa chỗ —
    // đúng cái bảng trong ảnh chủ dự án chụp từ điện thoại.
    expect(giaiThich).toBeGreaterThan(truongHop * 2);
    expect(giaiThich).toBeGreaterThan(doPhucTap * 2);

    // Hai cột đầu có ô dài nhất bằng nhau ("Tồi tệ nhất" và "Độ phức tạp", 11 ký
    // tự), nên chúng PHẢI bằng nhau. Bề ngang bám theo ô dài nhất của cột, không
    // phải theo tiêu đề cột.
    expect(truongHop).toBe(doPhucTap);
  });

  it("không cột nào bị bóp về gần bằng không", async () => {
    const grid = await gridOf(TABLE);
    // Lỗi cũ cho ra đúng 100 DXA mỗi cột.
    for (const width of grid) expect(width).toBeGreaterThan(500);
  });

  it("bảng một cột vẫn chiếm trọn bề ngang", async () => {
    const grid = await gridOf(["| Chỉ một cột |", "|---|", "| Một ô |"].join("\n"));
    expect(grid).toEqual([USABLE_WIDTH_DXA]);
  });

  it("ghi layout FIXED, nếu không Word tự tính lại và bỏ qua lưới", async () => {
    const buffer = await buildChatDocx({
      title: "Kiểm layout",
      createdAt: new Date("2026-08-26T00:00:00Z"),
      messages: [{ id: "1", role: "assistant", content: TABLE, attachments: null }],
      truncated: false,
    });
    const zip = await JSZip.loadAsync(buffer);
    const xml = await zip.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:tblLayout w:type="fixed"');
  });
});
