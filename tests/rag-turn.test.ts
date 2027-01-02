import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { chats, documents, errorLog } from "@/db/schema";
import { DOCX_MEDIA_TYPE } from "@/lib/docx-text";
import { textTokens } from "@/lib/local-context";
import type { Embedder } from "@/lib/rag/embed";
import { excerptsForTurn, type DocumentSearch, type TurnFile } from "@/lib/rag/turn";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { handmadeDocx } from "./helpers/docx";
import { pdfMixed, pdfWithPages } from "./helpers/pdf";

const USER = "11111111-1111-4111-8111-111111111111";
const CHAT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

/** Vector không nói lên gì: ở đây thứ hạng do từ khoá quyết, phần vector đã có test riêng. */
const embed = vi.fn<Embedder["embed"]>();
const search = (question: string, more: Partial<DocumentSearch> = {}): DocumentSearch => ({
  question,
  scope: { userId: USER, chatId: CHAT },
  embedder: { model: "bge-m3", embed },
  ...more,
});

const filler = (page: number) => `Phần đệm số ${page}. ` + "Chỗ này viết cho dài thêm một chút nữa thôi. ".repeat(30);
/** 60 trang, chừng 22.000 token: dài gấp đôi phần Nova đọc được. */
const longPages = (special: Record<number, string>) =>
  Array.from({ length: 60 }, (_, i) => `${special[i + 1] ?? ""} ${filler(i + 1)}`.trim());
const SECRET = "Thú cưng phải đeo vòng cổ màu cam.";

let longPdf: Buffer;
const pdf = (data: Buffer, more: Partial<TurnFile> = {}): TurnFile => ({
  path: "u/dai.pdf", filename: "dai.pdf", mediaType: "application/pdf", data, latest: true, ...more,
});
const txt = (name: string, text: string, more: Partial<TurnFile> = {}): TurnFile => ({
  path: `u/${name}`, filename: name, mediaType: "text/plain", data: Buffer.from(text), latest: true, ...more,
});

beforeAll(async () => {
  await ensureTestSchema();
  longPdf = await pdfWithPages(longPages({ 55: SECRET, 40: "Bể bơi mở cửa lúc sáu giờ." }));
}, 60_000);
beforeEach(async () => {
  await resetTables();
  await testDb.insert(chats).values({ id: CHAT, userId: USER, title: "a" });
  embed.mockReset();
  embed.mockImplementation(async (texts) => ({ vectors: texts.map(() => Array(1024).fill(0.5)), tokens: 1 }));
});
afterAll(closeTestDb);

describe("excerptsForTurn: khi nào đi tìm", () => {
  it("tệp dài: chỉ gửi vài đoạn, có đoạn đúng, nêu đúng trang và nói rõ không phải cả tệp", async () => {
    const doc = (await excerptsForTurn([pdf(longPdf)], search("Thú cưng đeo vòng cổ gì?"))).get("u/dai.pdf")!;
    expect(doc.text).toContain(SECRET);
    // Đáp án nằm giữa hai đầu của đúng trang đó.
    expect(doc.text!.match(/<trang 55>\n([\s\S]*?)\n<\/trang 55>/)![1]).toContain(SECRET);
    expect(doc.text).toMatch(/dai\.pdf.*60 trang.*KHÔNG phải cả tệp/);
    expect(textTokens(doc.text!)).toBeLessThan(4000);
    expect(doc.images).toEqual([]);
  });

  it("tệp vừa chỗ thì để nguyên cách cũ, không gọi model embedding", async () => {
    const excerpts = await excerptsForTurn([txt("a.txt", filler(1).repeat(10))], search("Phần đệm nói gì?"));
    expect(excerpts.size).toBe(0);
    expect(embed).not.toHaveBeenCalled();
  });

  it("hỏi về cả tệp thì để nguyên cách cũ", async () => {
    expect((await excerptsForTurn([pdf(longPdf)], search("Tóm tắt file này"))).size).toBe(0);
  });

  it("tệp ngắn đi kèm tệp dài vẫn được gửi nguyên", async () => {
    const files = [pdf(longPdf), txt("ngan.txt", "Quầy bar đóng lúc 23 giờ.")];
    const excerpts = await excerptsForTurn(files, search("Thú cưng đeo gì?"));
    expect([...excerpts.keys()]).toEqual(["u/dai.pdf"]);
  });

  it("nhiều tệp ngắn cộng lại quá dài thì chúng cũng đi qua tìm kiếm", async () => {
    const files = Array.from({ length: 9 }, (_, i) => txt(`${i}.txt`, `Kho số ${i} chứa sơn. ${filler(i).repeat(4)}`));
    const excerpts = await excerptsForTurn(files, search("Kho số 7 chứa gì?"));
    expect(excerpts.size).toBe(9);
    expect(excerpts.get("u/7.txt")!.text).toContain("Kho số 7 chứa sơn");
  });

  it("tệp không đọc được và ảnh thì bỏ qua", async () => {
    const files = [
      pdf(longPdf),
      pdf(Buffer.from("hỏng"), { path: "u/hong.pdf" }),
      txt("a.png", "x", { mediaType: "image/png" }),
    ];
    expect([...(await excerptsForTurn(files, search("Thú cưng đeo gì?"))).keys()]).toEqual(["u/dai.pdf"]);
  });
});

describe("excerptsForTurn: câu hỏi", () => {
  it("trang được nhắc tên gửi trọn và đứng đầu", async () => {
    const doc = (await excerptsForTurn([pdf(longPdf)], search("Trang 40 nói gì về bể bơi?"))).get("u/dai.pdf")!;
    expect(doc.text!.match(/<trang (\d+)>/)![1]).toBe("40");
    expect(doc.text!.match(/<trang 40>/g)).toHaveLength(1);
    expect(doc.text!.replace(/\s+/g, " ")).toContain(filler(40).trim());
  });

  it("câu hỏi ngắn được tìm kèm câu ngay trước", async () => {
    const files = [pdf(longPdf)];
    const previousQuestion = "Thú cưng phải đeo vòng cổ màu gì?";
    const doc = (await excerptsForTurn(files, search("Vì sao vậy?", { previousQuestion }))).get("u/dai.pdf")!;
    expect(doc.text).toContain(SECRET);
  });

  it("tìm thêm bằng câu viết lại: câu gốc không trùng chữ nào vẫn ra đúng đoạn", async () => {
    embed.mockRejectedValue(new Error("chỉ xét từ khoá"));
    const question = "Cún mèo đi dạo cần gì?";
    const without = await excerptsForTurn([pdf(longPdf)], search(question));
    expect(without.get("u/dai.pdf")?.text ?? "").not.toContain(SECRET);

    const rephrase = vi.fn(async () => "Thú cưng đeo vòng cổ");
    const doc = (await excerptsForTurn([pdf(longPdf)], search(question, { rephrase }))).get("u/dai.pdf")!;
    expect(rephrase).toHaveBeenCalledExactlyOnceWith(question);
    expect(doc.text).toContain(SECRET);
  });

  it("không viết lại được thì vẫn tìm bằng câu gốc", async () => {
    const rephrase = async () => null;
    const doc = (await excerptsForTurn([pdf(longPdf)], search("Thú cưng đeo gì?", { rephrase }))).get("u/dai.pdf")!;
    expect(doc.text).toContain(SECRET);
  });

  it("không phải đi tìm thì không viết lại", async () => {
    const rephrase = vi.fn(async () => null);
    await excerptsForTurn([txt("a.txt", filler(1))], search("Phần đệm nói gì?", { rephrase }));
    await excerptsForTurn([pdf(longPdf)], search("Tóm tắt file này", { rephrase }));
    expect(rephrase).not.toHaveBeenCalled();
  });

  it("câu trước là 'tóm tắt' thì không ghép, câu dài cũng không ghép", async () => {
    await excerptsForTurn([pdf(longPdf)], search("Vòng cổ màu gì?", { previousQuestion: "Tóm tắt file này" }));
    expect(embed.mock.lastCall![0]).toEqual(["Vòng cổ màu gì?"]);
    const long = "Khách mang theo thú cưng thì phải cho nó đeo vòng cổ màu gì khi đi lại trong sảnh?";
    await excerptsForTurn([pdf(longPdf)], search(long, { previousQuestion: "Bể bơi mở mấy giờ?" }));
    expect(embed.mock.lastCall![0]).toEqual([long]);
  });

  it("tệp cũ không có đoạn nào liên quan thì nói rõ, không để model tưởng chưa có tệp", async () => {
    embed.mockRejectedValue(new Error("chỉ xét từ khoá"));
    const old = txt("cu.txt", filler(1).repeat(10), { latest: false });
    const doc = (await excerptsForTurn([old, pdf(longPdf)], search("Thú cưng đeo vòng cổ gì?"))).get("u/cu.txt")!;
    expect(doc.text).toContain("cu.txt");
    expect(doc.text).toMatch(/không có đoạn nào/i);
  });
});

describe("excerptsForTurn: hình trong tài liệu", () => {
  let figures: Buffer;
  beforeAll(async () => {
    figures = await pdfMixed(
      longPages({ 50: "Sơ đồ thoát hiểm tầng hầm." }).map((text, i) => ({ text: text.slice(0, 900), figure: i === 49 || i === 9 }))
    );
  }, 60_000);

  it("câu hỏi nhắc tới hình thì gửi ảnh chụp trang có hình trong các đoạn tìm được", async () => {
    embed.mockRejectedValue(new Error("chỉ xét từ khoá"));
    const doc = (await excerptsForTurn([pdf(figures)], search("Xem sơ đồ thoát hiểm tầng hầm giúp tui"))).get("u/dai.pdf")!;
    expect(doc.images.map((image) => image.label)).toEqual(['Ảnh chụp trang 50 của tệp "dai.pdf":']);
  }, 30_000);

  it("câu hỏi không nhắc tới hình thì không gửi ảnh nào", async () => {
    const doc = (await excerptsForTurn([pdf(figures)], search("Thoát hiểm tầng hầm thế nào?"))).get("u/dai.pdf")!;
    expect(doc.images).toEqual([]);
  });

  it("Word: ảnh nằm trong đoạn tìm được giữ đúng số của nó", async () => {
    embed.mockRejectedValue(new Error("chỉ xét từ khoá"));
    const color = (r: number) => sharp({ create: { width: 8, height: 8, channels: 3, background: { r, g: 0, b: 0 } } }).png().toBuffer();
    const media = { "image1.png": await color(10), "image2.png": await color(200) };
    const body = [{ media: "image1.png" }, ...Array.from({ length: 40 }, (_, i) => filler(i)), "Sơ đồ kho lạnh ở đây", { media: "image2.png" }];
    const file: TurnFile = { path: "u/w.docx", filename: "w.docx", mediaType: DOCX_MEDIA_TYPE, data: await handmadeDocx(body, media), latest: true };
    const doc = (await excerptsForTurn([file], search("Giải thích hình sơ đồ kho lạnh"))).get("u/w.docx")!;
    expect(doc.text).toContain("[ảnh 2]");
    expect(doc.images).toHaveLength(1);
    expect(doc.images[0].label).toContain("Ảnh 2");
    expect(doc.images[0].data.equals(media["image2.png"])).toBe(true);
  });
});

describe("excerptsForTurn: khi hỏng", () => {
  it("GPU hỏng thì tìm bằng từ khoá, và không chờ nó thêm lần nào nữa trong lượt", async () => {
    embed.mockRejectedValue(new Error("GPU chết"));
    const files = [pdf(longPdf), pdf(longPdf, { path: "u/hai.pdf" })];
    const excerpts = await excerptsForTurn(files, search("Thú cưng đeo vòng cổ gì?"));
    expect(excerpts.get("u/dai.pdf")!.text).toContain(SECRET);
    expect(embed).toHaveBeenCalledTimes(1);
    expect(await testDb.select().from(documents)).toEqual([]);
  });

  it("không tìm ra gì thì để nguyên cách cũ", async () => {
    embed.mockRejectedValue(new Error("GPU chết"));
    expect((await excerptsForTurn([pdf(longPdf)], search("zzz qqq"))).size).toBe(0);
  });

  it("lỗi bất ngờ thì để nguyên cách cũ và ghi lỗi", async () => {
    // Id không phải uuid: Postgres từ chối ngay ở câu đọc đầu tiên.
    const broken = search("Thú cưng đeo gì?", { scope: { userId: USER, chatId: "khong-phai-uuid" } });
    expect((await excerptsForTurn([pdf(longPdf)], broken)).size).toBe(0);
    expect((await testDb.select().from(errorLog)).map((row) => row.context)).toContain("rag/turn");
  });

  it("bấm Dừng thì ném ra, không ghi lỗi", async () => {
    const stop = new AbortController();
    embed.mockImplementation(async () => {
      stop.abort();
      throw new Error("aborted");
    });
    await expect(excerptsForTurn([pdf(longPdf)], search("Thú cưng?", { signal: stop.signal }))).rejects.toThrow();
    expect(await testDb.select().from(errorLog)).toEqual([]);
  });

  it("hỏi lần hai về cùng tệp thì không nạp lại, chỉ đổi câu hỏi thành vector", async () => {
    await excerptsForTurn([pdf(longPdf)], search("Thú cưng đeo vòng cổ gì?"));
    embed.mockClear();
    await excerptsForTurn([pdf(longPdf)], search("Bể bơi mở lúc nào vậy?"));
    expect(embed.mock.calls.map(([texts]) => texts.length)).toEqual([1]);
  });
});
