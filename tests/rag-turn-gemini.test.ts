import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { chats, documents, errorLog } from "@/db/schema";
import type { Embedder } from "@/lib/rag/embed";
import { readDocumentText } from "@/lib/rag/pages";
import { indexDocument } from "@/lib/rag/store";
import { excerptsForTurn, type DocumentSearch, type TurnFile } from "@/lib/rag/turn";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { pdfWithPages } from "./helpers/pdf";

/**
 * Gemini đọc được cả tệp, nên đoạn trích chỉ là đường tắt: thiếu bất cứ thứ gì thì
 * trả về rỗng (chỗ gọi gửi nguyên tệp), không tìm tạm bằng từ khoá như Nova.
 */
const SCOPE = { userId: "11111111-1111-4111-8111-111111111111", chatId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" };
const embed = vi.fn<Embedder["embed"]>();
const embedder: Embedder = { model: "gemini-embedding-2", embed };
const indexLater = vi.fn<NonNullable<DocumentSearch["indexLater"]>>();
const ask = (files: TurnFile[], question: string, previousQuestion?: string) =>
  excerptsForTurn(files, { question, previousQuestion, scope: SCOPE, embedder, indexLater });

const SECRET = "Thú cưng phải đeo vòng cổ màu cam.";
const filler = "Chỗ này viết cho dài thêm một chút nữa thôi. ".repeat(30);
let long: TurnFile;
const txt = (name: string, text: string): TurnFile => ({
  path: `u/${name}`, filename: name, mediaType: "text/plain", data: Buffer.from(text), latest: true,
});
async function index(file: TurnFile) {
  const saved = await indexDocument(SCOPE, file.path, (await readDocumentText(file.data, file.mediaType))!, embedder);
  expect(saved.id).not.toBeNull();
  embed.mockClear();
}

beforeAll(async () => {
  await ensureTestSchema();
  const pages = Array.from({ length: 60 }, (_, i) => `${i === 54 ? SECRET : ""} Phần đệm số ${i + 1}. ${filler}`.trim());
  long = { path: "u/dai.pdf", filename: "dai.pdf", mediaType: "application/pdf", data: await pdfWithPages(pages), latest: true };
}, 60_000);
beforeEach(async () => {
  await resetTables();
  await testDb.insert(chats).values({ id: SCOPE.chatId, userId: SCOPE.userId, title: "a" });
  indexLater.mockReset();
  embed.mockReset();
  embed.mockImplementation(async (texts) => ({ vectors: texts.map(() => Array(1024).fill(0.5)), tokens: null }));
});
afterAll(closeTestDb);

describe("excerptsForTurn cho Gemini", () => {
  it("chưa có vector: gửi nguyên tệp, nhờ nạp sau, và không bắt người dùng chờ gì", async () => {
    expect((await ask([long], "Thú cưng đeo vòng cổ gì?")).size).toBe(0);
    expect(indexLater).toHaveBeenCalledWith([long]);
    expect(embed).not.toHaveBeenCalled();
    expect(await testDb.select().from(documents)).toHaveLength(0);
  });

  // Đọc và dò hình một PDF 94 trang mất hơn một giây, ở đúng lượt chậm nhất.
  it("chưa có vector thì không đọc tệp lúc người dùng đang chờ", async () => {
    const file = txt("dai.txt", filler.repeat(40));
    const read = vi.spyOn(file.data, "toString");
    await ask([file], "Thú cưng đeo vòng cổ gì?");
    expect(indexLater).toHaveBeenCalledWith([file]);
    expect(read).not.toHaveBeenCalled();
  });

  it("đã có vector: chỉ gửi đoạn liên quan, kèm số trang và lối thoát 'đọc cả tệp'", async () => {
    await index(long);
    const doc = (await ask([long], "Thú cưng đeo vòng cổ gì?")).get(long.path)!;
    expect(doc.text!.match(/<trang 55>\n([\s\S]*?)\n<\/trang 55>/)![1]).toContain(SECRET);
    expect(doc.text).toContain('"đọc cả tệp"');
    expect(indexLater).not.toHaveBeenCalled();
    expect(embed.mock.calls).toEqual([[["Thú cưng đeo vòng cổ gì?"], undefined, "question"]]);
  });

  it.each([
    "Tóm tắt file này",
    "Biểu đồ ở phần vòng cổ nói gì?",
    "Đọc cả tệp rồi cho biết Điều 5 nói gì về vòng cổ",
  ])("đã có vector mà câu hỏi cần cả tệp thì gửi nguyên: %s", async (question) => {
    await index(long);
    expect((await ask([long], question)).size).toBe(0);
    expect(embed).not.toHaveBeenCalled();
  });

  // Câu đầu tiên về một tệp rất hay là "tóm tắt": bỏ qua nó thì câu thứ hai lại phải chờ.
  it("câu tóm tắt vẫn nhờ nạp tệp cho những câu sau", async () => {
    await ask([long], "Tóm tắt file này");
    expect(indexLater).toHaveBeenCalledWith([long]);
  });

  it("đổi câu hỏi thành vector bị lỗi (hết hạn mức): gửi nguyên tệp, ghi lỗi, không tìm tạm bằng từ khoá", async () => {
    await index(long);
    embed.mockRejectedValue(new Error("429"));
    expect((await ask([long], "Thú cưng đeo vòng cổ gì?")).size).toBe(0);
    expect((await testDb.select().from(errorLog)).map((row) => row.context)).toEqual(["rag/turn"]);
  });

  it("một trong hai tệp dài chưa có vector thì gửi nguyên cả hai", async () => {
    await index(long);
    const other = txt("khac.txt", filler.repeat(10));
    expect((await ask([long, other], "Thú cưng đeo vòng cổ gì?")).size).toBe(0);
    expect(indexLater).toHaveBeenCalledWith([long, other]);
  });

  it("tệp ngắn đi kèm tệp đã có vector: tệp ngắn gửi nguyên, không nhờ nạp", async () => {
    await index(long);
    const files = [long, txt("ngan.txt", "Quầy bar đóng lúc 23 giờ.")];
    expect([...(await ask(files, "Thú cưng đeo vòng cổ gì?")).keys()]).toEqual([long.path]);
    expect(indexLater).not.toHaveBeenCalled();
  });

  it("chỉ có ảnh thì không làm gì", async () => {
    expect((await ask([{ ...long, mediaType: "image/png" }], "Con gì đây?")).size).toBe(0);
    expect(indexLater).not.toHaveBeenCalled();
  });
});
