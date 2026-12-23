import { describe, expect, it } from "vitest";
import { CHUNK_CHARS, chunkDocument, joinChunks, MAX_CHUNKS, OVERLAP_CHARS } from "@/lib/rag/chunk";

const paged = (...pages: string[]) => chunkDocument({ pages, paged: true });
const plain = (text: string) => chunkDocument({ pages: [text], paged: false });
/** Câu đánh số, để thấy được câu nào mất hoặc lặp. */
const sentences = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `Câu số ${from + i} nói về một chuyện khác hẳn.`).join(" ");

describe("chunkDocument", () => {
  it("tệp ngắn ra đúng một đoạn nguyên vẹn", () => {
    expect(plain("Giờ mở cửa: 7 giờ.")).toEqual([
      { position: 0, pageFrom: null, pageTo: null, content: "Giờ mở cửa: 7 giờ." },
    ]);
  });

  it("tệp không có chữ thì không có đoạn nào", () => {
    expect(paged("", "  \n ")).toEqual([]);
  });

  it("không đoạn nào quá cỡ, không câu nào bị mất", () => {
    const chunks = plain(sentences(1, 200));
    expect(Math.max(...chunks.map((c) => c.content.length))).toBeLessThanOrEqual(CHUNK_CHARS);
    for (let i = 1; i <= 200; i++) {
      expect(chunks.some((c) => c.content.includes(`Câu số ${i} nói về một chuyện khác hẳn.`))).toBe(true);
    }
    expect(chunks.map((c) => c.position)).toEqual(chunks.map((_, i) => i));
  });

  it("đoạn sau nhắc lại phần cuối đoạn trước", () => {
    const [first, second] = plain(sentences(1, 60));
    const shared = second.content.slice(0, 60);
    expect(first.content).toContain(shared);
    expect(first.content.length - first.content.indexOf(shared)).toBeLessThanOrEqual(OVERLAP_CHARS);
  });

  it("cắt ở cuối câu chứ không giữa câu", () => {
    const chunks = plain(sentences(1, 60));
    for (const chunk of chunks) expect(chunk.content).toMatch(/hẳn\.$/);
  });

  it("gộp các slide ngắn, ghi đúng trang đầu và trang cuối", () => {
    const pages = Array.from({ length: 12 }, (_, i) => `Slide ${i + 1}. ${"chữ ".repeat(60).trim()}.`);
    const chunks = paged(...pages);
    expect(chunks.length).toBeLessThan(12);
    expect(chunks[0]).toMatchObject({ pageFrom: 1 });
    expect(chunks[0].pageTo).toBeGreaterThan(1);
    expect(chunks.at(-1)!.pageTo).toBe(12);
    for (const chunk of chunks) {
      const mentioned = [...chunk.content.matchAll(/Slide (\d+)\./g)].map((m) => Number(m[1]));
      for (const page of mentioned) {
        expect(page).toBeGreaterThanOrEqual(chunk.pageFrom!);
        expect(page).toBeLessThanOrEqual(chunk.pageTo!);
      }
    }
  });

  // Bộ luật: "Điều 115. Nghỉ việc riêng" cuối trang 47, "Kết hôn: nghỉ 03 ngày" đầu trang 48.
  it("câu nằm vắt qua hai trang vẫn ở chung một đoạn", () => {
    const chunks = paged(`${sentences(1, 25)} Điều 115. Nghỉ việc riêng`, `a) Kết hôn: nghỉ 03 ngày; ${sentences(30, 60)}`);
    const found = chunks.find((c) => c.content.includes("Nghỉ việc riêng") && c.content.includes("Kết hôn"));
    expect(found).toMatchObject({ pageFrom: 1, pageTo: 2 });
    expect(found!.content).toContain("riêng\fa) Kết hôn");
  });

  it("trang trống không làm lệch số trang", () => {
    expect(paged("", "", "Trang ba.")).toEqual([{ position: 0, pageFrom: 3, pageTo: 3, content: "Trang ba." }]);
  });

  it("ký tự \\f có sẵn trong tệp không bị nhầm là hết trang", () => {
    expect(paged("một\fhai", "ba")[0]).toMatchObject({ pageFrom: 1, pageTo: 2, content: "một hai\fba" });
  });

  // Postgres từ chối cả câu INSERT khi chữ có NUL, mà PDF thật có ký tự này.
  it("bỏ ký tự NUL", () => {
    expect(plain("a\u0000b")[0].content).toBe("ab");
  });

  it("chữ dính liền không có chỗ ngắt vẫn cắt được, không chẻ đôi emoji", () => {
    const chunks = plain("😀".repeat(2000));
    expect(chunks.length).toBeGreaterThan(3);
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeLessThanOrEqual(CHUNK_CHARS);
      expect(chunk.content).toMatch(/^(😀)+$/u);
    }
  });

  it("dừng ở mức tối đa số đoạn", () => {
    const chunks = plain(sentences(1, 20_000));
    expect(chunks).toHaveLength(MAX_CHUNKS);
  });
});

describe("joinChunks", () => {
  it("ghép các đoạn liền nhau, chữ chồng lên chỉ còn một lần", () => {
    const text = sentences(1, 60);
    const chunks = plain(text);
    expect(chunks.length).toBeGreaterThan(2);
    const joined = joinChunks(chunks);
    expect(joined).toHaveLength(1);
    expect(joined[0].content).toBe(text);
  });

  it("đoạn cách nhau thì để riêng, số trang nới theo", () => {
    const chunks = paged(sentences(1, 40), sentences(41, 80));
    const last = chunks.length - 1;
    const joined = joinChunks([chunks[0], chunks[last - 1], chunks[last]]);
    expect(joined).toHaveLength(2);
    expect(joined[1]).toMatchObject({ pageFrom: chunks[last - 1].pageFrom, pageTo: chunks[last].pageTo });
  });
});
