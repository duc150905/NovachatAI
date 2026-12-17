import { describe, expect, it } from "vitest";
import { MAX_PDF_RENDER_PAGES, pagesMentioned, preparePdfForLocalModel } from "@/lib/pdf-text";
import { MAX_LOCAL_DOC_CHARS } from "@/lib/local-context";
import { imageOnlyPdf, pdfMixed, pdfWithPages } from "./helpers/pdf";

describe("pagesMentioned", () => {
  it("nhận các cách nói trang thường gặp, bỏ số ngoài phạm vi", () => {
    expect(pagesMentioned("trang 3 nói gì", 10)).toEqual([3]);
    expect(pagesMentioned("so sánh trang 2, 5 và 7", 10)).toEqual([2, 5, 7]);
    expect(pagesMentioned("what is on page 4?", 10)).toEqual([4]);
    expect(pagesMentioned("xem tr. 9", 10)).toEqual([9]);
    expect(pagesMentioned("trang 40", 10)).toEqual([]);
    expect(pagesMentioned("tóm tắt giúp", 10)).toEqual([]);
  });
});

describe("preparePdfForLocalModel — chữ", () => {
  // Chuỗi mà fonts.ts dùng để kiểm vòng copy: những ký tự từng bị một font khác
  // làm hỏng khi trích chữ ra khỏi PDF.
  const VIETNAMESE = "chọn / Phú Thọ / Nam Định / trị / sử dụng";

  it("giữ dấu tiếng Việt, đánh số trang, không chụp trang chỉ có chữ", async () => {
    const pdf = await pdfWithPages([`Trang đầu: ${VIETNAMESE}`, "Trang hai nói về doanh thu"]);
    const doc = await preparePdfForLocalModel(pdf, "bao-cao.pdf", "tóm tắt giúp");

    expect(doc?.images).toEqual([]);
    expect(doc?.text).toContain(VIETNAMESE);
    expect(doc?.text).toMatch(/^\[Nội dung trích từ tệp "bao-cao.pdf" \(2 trang\)/);
    expect(doc?.text).toMatch(/--- Trang 1 ---[\s\S]*--- Trang 2 ---/);
  });

  // Không đưa trang được hỏi lên trước thì hỏi về trang cuối của tệp dài là
  // hỏi vào phần đã bị cắt.
  it("trang được nhắc trong câu hỏi đứng đầu phần chữ", async () => {
    const pdf = await pdfWithPages(["Mở đầu", "Ở giữa", "Kết luận: lãi 12%"]);
    const doc = await preparePdfForLocalModel(pdf, "a.pdf", "trang 3 kết luận gì?");
    const body = doc!.text!.slice(doc!.text!.indexOf("---"));
    expect(body.startsWith("--- Trang 3 ---")).toBe(true);
    expect(doc?.text).toContain("Trang 3 (được nhắc trong câu hỏi)");
  });

  it("cắt ở trần chung và NÓI RÕ là đã cắt", async () => {
    const page = "Nội dung rất dài lặp lại. ".repeat(200);
    const pages = Array(Math.ceil(MAX_LOCAL_DOC_CHARS / page.length) + 1).fill(page);
    const doc = await preparePdfForLocalModel(await pdfWithPages(pages), "dai.pdf", "tóm tắt");
    expect(doc?.text).toContain("CẮT BỚT");
    const body = doc!.text!.slice(doc!.text!.indexOf("---"), doc!.text!.lastIndexOf("\n\n["));
    expect(body.length).toBe(MAX_LOCAL_DOC_CHARS);
  });

  // Ghi chú ở CUỐI phần chữ, nói đọc tới trang nào: bước chia token sau đó có
  // thể cắt tiếp, và khi đó nó thay ghi chú này bằng ghi chú của chính nó —
  // một ghi chú ở đầu tệp sẽ nói sai số trang.
  it("ghi chú cắt bớt nằm cuối phần chữ và nói đọc tới trang nào", async () => {
    const page = "Nội dung rất dài lặp lại. ".repeat(200);
    const pages = Array(Math.ceil(MAX_LOCAL_DOC_CHARS / page.length) + 3).fill(page);
    const doc = await preparePdfForLocalModel(await pdfWithPages(pages), "dai.pdf", "tóm tắt");
    const lastPage = Math.max(...[...doc!.text!.matchAll(/--- Trang (\d+) ---/g)].map((m) => Number(m[1])));
    // pdfWithPages tự ngắt chữ dài sang trang mới: tổng số trang lấy từ đầu tệp.
    expect(doc!.text!.slice(doc!.text!.lastIndexOf("\n\n["))).toContain(
      `chỉ đọc tới trang ${lastPage} trên tổng ${doc!.text!.match(/\((\d+) trang\)/)![1]} trang`
    );
  });

  it("tệp hỏng trả null thay vì ném lỗi", async () => {
    expect(await preparePdfForLocalModel(Buffer.from("%PDF-1.4 hỏng"), "x.pdf", "")).toBeNull();
  });
});

describe("preparePdfForLocalModel — hình", () => {
  it("chụp trang có hình và nói rõ trang nào có hình", async () => {
    const pdf = await pdfMixed([{ text: "Chỉ có chữ" }, { text: "Biểu đồ doanh thu", figure: true }]);
    const doc = await preparePdfForLocalModel(pdf, "bc.pdf", "tóm tắt");

    expect(doc?.images).toHaveLength(1);
    expect(doc?.images[0].label).toBe('Ảnh chụp trang 2 của tệp "bc.pdf":');
    expect(doc?.images[0].mediaType).toBe("image/png");
    expect(doc?.images[0].data.subarray(1, 4).toString()).toBe("PNG");
    expect(doc?.text).toContain("Trang có hình: 2.");
  });

  it(`chụp tối đa ${MAX_PDF_RENDER_PAGES} trang, trang còn lại được nêu là KHÔNG gửi`, async () => {
    const pdf = await pdfMixed(
      [
        ...Array.from({ length: MAX_PDF_RENDER_PAGES + 1 }, (_, i) => ({
          text: `Phần thứ ${i + 1} của báo cáo`,
          figure: true,
        })),
        // Hai trang chỉ có chữ: không có chúng thì trang nào cũng có hình, và
        // tệp bị coi là slide có ảnh nền (xem test bên dưới).
        { text: "Phụ lục chữ một" },
        { text: "Phụ lục chữ hai" },
      ]
    );
    const doc = await preparePdfForLocalModel(pdf, "bc.pdf", "tóm tắt");
    expect(doc?.images.map((image) => image.label)).toEqual(
      Array.from({ length: MAX_PDF_RENDER_PAGES }, (_, i) => `Ảnh chụp trang ${i + 1} của tệp "bc.pdf":`)
    );
    expect(doc?.text).toContain(`Hình ở trang ${MAX_PDF_RENDER_PAGES + 1} KHÔNG được gửi kèm`);
  });

  it("trang được hỏi tên được chụp trước các trang có hình khác", async () => {
    const pdf = await pdfMixed([
      { text: "Phần một của báo cáo", figure: true },
      { text: "Phần hai của báo cáo", figure: true },
      { text: "Phần ba của báo cáo", figure: true },
    ]);
    const doc = await preparePdfForLocalModel(pdf, "bc.pdf", "hình ở trang 3 là gì");
    expect(doc?.images[0].label).toContain("trang 3");
  });

  // Biểu đồ xuất từ Excel được VẼ bằng đường kẻ, không có ảnh nào — trang đó
  // không bao giờ được coi là "có hình". Hỏi đích danh về hình thì vẫn chụp.
  it("hỏi về biểu đồ ở một trang chỉ có chữ thì vẫn chụp trang đó", async () => {
    const pdf = await pdfWithPages(["Mở đầu của báo cáo năm", "Bảng số liệu doanh thu quý 3"]);
    const doc = await preparePdfForLocalModel(pdf, "bc.pdf", "biểu đồ trang 2 nói gì");
    expect(doc?.images.map((image) => image.label)).toEqual(['Ảnh chụp trang 2 của tệp "bc.pdf":']);
  });

  // Mỗi chữ số tốn một token: liệt kê "1, 2, 3, …, 138" hai lần đã tốn ~1.060
  // token — 10% phần dành cho tài liệu — trên một tệp slide thật.
  it("danh sách trang được viết gọn thành khoảng", async () => {
    const pdf = await pdfMixed(
      Array.from({ length: 10 }, (_, i) => ({ text: `Phần ${i + 1} của báo cáo`, figure: i < 5 }))
    );
    const doc = await preparePdfForLocalModel(pdf, "bc.pdf", "tóm tắt");
    expect(doc?.text).toContain("Trang có hình: 1–5.");
    expect(doc?.text).toContain("Ảnh chụp trang 1–4 được gửi kèm.");
  });

  // Slide có ảnh nền: trang NÀO cũng "có hình". Chụp bốn trang đầu (bìa, mục
  // lục) chẳng được gì, mà lại đẩy cả lượt sang model nhìn ảnh nhỏ hơn và chậm
  // hơn — một chương 138 trang đã được tóm tắt bởi qwen3-vl:8b thay vì qwen3:14b.
  it("trang nào cũng có hình (slide ảnh nền): không chụp trang nào", async () => {
    const pdf = await pdfMixed(Array.from({ length: 6 }, (_, i) => ({ text: `Slide số ${i + 1}`, figure: true })));
    const doc = await preparePdfForLocalModel(pdf, "slide.pdf", "tóm tắt chương này");
    expect(doc?.images).toEqual([]);
    expect(doc?.text).toContain("ảnh nền");
    expect(doc?.text).not.toContain("Trang có hình");
  });

  it("slide ảnh nền: hỏi đích danh về hình ở một trang thì vẫn chụp trang đó", async () => {
    const pdf = await pdfMixed(Array.from({ length: 6 }, (_, i) => ({ text: `Slide số ${i + 1}`, figure: true })));
    const doc = await preparePdfForLocalModel(pdf, "slide.pdf", "sơ đồ ở trang 4 là gì");
    expect(doc?.images.map((image) => image.label)).toEqual(['Ảnh chụp trang 4 của tệp "slide.pdf":']);
  });

  it("bản scan: không có chữ, chụp trang đầu và nói rõ là bản scan", async () => {
    const doc = await preparePdfForLocalModel(await imageOnlyPdf(), "scan.pdf", "đọc giúp");
    expect(doc?.images).toHaveLength(1);
    expect(doc?.text).toContain("bản scan");
    expect(doc?.text).not.toContain("---");
  });
});
