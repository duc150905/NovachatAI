import { APICallError } from "ai";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { chats, documentChunks, documents, errorLog, usageCounters } from "@/db/schema";
import { DOCX_MEDIA_TYPE } from "@/lib/docx-text";
import { createBackgroundIndexer } from "@/lib/rag/background";
import type { Embedder } from "@/lib/rag/embed";
import type { TurnFile } from "@/lib/rag/turn";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { handmadeDocx } from "./helpers/docx";
import { pdfMixed, pdfWithPages } from "./helpers/pdf";

const SCOPE = { userId: "11111111-1111-4111-8111-111111111111", chatId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" };
const embed = vi.fn<Embedder["embed"]>();
const wait = vi.fn<(ms: number) => Promise<void>>();
/** Bộ nạp mới cho mỗi test: nó nhớ nhịp gọi và những tệp đã xét. */
const indexer = () => createBackgroundIndexer({ embedder: { model: "gemini-embedding-2", embed }, wait });

const sentence = "Chỗ này viết cho dài thêm một chút nữa thôi. ";
const file = (name: string, data: Buffer | string, mediaType = "text/plain"): TurnFile => ({
  path: `u/${name}`, filename: name, mediaType, data: Buffer.from(data as string), latest: true,
});
/** Chừng `chunks` đoạn. */
const textOf = (chunks: number) => Array.from({ length: chunks * 17 }, (_, i) => `Câu ${i}. ${sentence}`).join("");
const saved = async () => (await testDb.select().from(documents)).map((row) => row.path);
const quotaError = () =>
  new APICallError({ message: "hết", url: "x", requestBodyValues: {}, statusCode: 429, isRetryable: true });

beforeAll(ensureTestSchema);
beforeEach(async () => {
  await resetTables();
  await testDb.insert(chats).values({ id: SCOPE.chatId, userId: SCOPE.userId, title: "a" });
  wait.mockReset();
  wait.mockResolvedValue();
  embed.mockReset();
  embed.mockImplementation(async (texts) => ({ vectors: texts.map(() => Array(1024).fill(0.5)), tokens: null }));
});
afterAll(closeTestDb);

describe("nạp ngầm: tệp nào được nạp", () => {
  it("tệp dài toàn chữ: lưu đủ đoạn, và trừ đúng số đoạn vào hạn mức", async () => {
    await indexer()(SCOPE, [file("dai.txt", textOf(60))]);
    expect(await saved()).toEqual(["u/dai.txt"]);
    const chunks = await testDb.select().from(documentChunks);
    expect(chunks.length).toBeGreaterThan(40);
    expect((await testDb.select().from(usageCounters)).map((row) => row.count)).toEqual([chunks.length, chunks.length]);
  });

  it("tệp ngắn thì không nạp, và lượt sau khỏi đọc lại", async () => {
    const index = indexer();
    const short = file("ngan.txt", sentence);
    await index(SCOPE, [short]);
    const read = vi.spyOn(short.data, "toString");
    await index(SCOPE, [short]);
    expect(embed).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });

  it("PDF có hình, bộ slide có ảnh nền, Word có ảnh: không nạp, vì đoạn trích sẽ làm mất hình", async () => {
    const body = sentence.repeat(16);
    const pages = Array.from({ length: 60 }, () => ({ text: body }));
    const png = await sharp({ create: { width: 40, height: 40, channels: 3, background: "red" } }).png().toBuffer();
    const files = [
      file("hinh.pdf", await pdfMixed(pages.map((page, i) => ({ ...page, figure: i === 30 }))), "application/pdf"),
      file("slide.pdf", await pdfMixed(pages.map((page) => ({ ...page, figure: true }))), "application/pdf"),
      file("anh.docx", await handmadeDocx([textOf(60), { media: "image1.png" }], { "image1.png": png }), DOCX_MEDIA_TYPE),
    ];
    for (const one of files) await indexer()(SCOPE, [one]);
    expect(await saved()).toEqual([]);
    await indexer()(SCOPE, [file("chu.pdf", await pdfWithPages(pages.map((page) => page.text)), "application/pdf")]);
    expect(await saved()).toEqual(["u/chu.pdf"]);
  }, 60_000);

  // Quá 600 đoạn thì phần sau bị bỏ. Nova đành chịu, còn Gemini đọc được cả tệp.
  it("tệp dài quá số đoạn tối đa thì không nạp", async () => {
    vi.stubEnv("RATE_LIMIT_EMBED_USER_DAILY", "5000");
    vi.stubEnv("RATE_LIMIT_EMBED_APP_DAILY", "5000");
    await indexer()(SCOPE, [file("khung.txt", textOf(700))]);
    vi.unstubAllEnvs();
    expect(embed).not.toHaveBeenCalled();
  });
});

describe("nạp ngầm: hạn mức", () => {
  it("mỗi phút tối đa 80 đoạn, chừa chỗ cho câu hỏi", async () => {
    await indexer()(SCOPE, [file("dai.txt", textOf(200))]);
    const sizes = embed.mock.calls.map(([texts]) => texts.length);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(80);
    expect(sizes.length).toBeGreaterThan(2);
    expect(wait).toHaveBeenCalledTimes(sizes.length - 1);
    expect(wait.mock.calls[0][0]).toBeGreaterThan(50_000);
  });

  it("nhịp tính chung cho nhiều tệp liên tiếp", async () => {
    const index = indexer();
    await Promise.all([index(SCOPE, [file("a.txt", textOf(60))]), index(SCOPE, [file("b.txt", textOf(60))])]);
    expect(await saved()).toHaveLength(2);
    expect(wait).toHaveBeenCalled();
  });

  // Mỗi chữ số tốn một token: 80 đoạn toàn số là gần 70.000 token, trần là 30.000.
  it("đoạn toàn số thì lô nhỏ lại theo số token", async () => {
    await indexer()(SCOPE, [file("so.txt", "1234567890,0987654321\n".repeat(2_500))]);
    expect(Math.max(...embed.mock.calls.map(([texts]) => texts.length))).toBeLessThan(40);
  });

  it("hết phần trong ngày thì không gọi gì, và không ghi lỗi", async () => {
    vi.stubEnv("RATE_LIMIT_EMBED_USER_DAILY", "10");
    await indexer()(SCOPE, [file("dai.txt", textOf(60))]);
    vi.unstubAllEnvs();
    expect(embed).not.toHaveBeenCalled();
    expect(await testDb.select().from(errorLog)).toEqual([]);
  });

  it("bị Google từ chối (429) thì chờ một phút rồi thử lại đúng một lần", async () => {
    embed.mockRejectedValueOnce(quotaError());
    await indexer()(SCOPE, [file("a.txt", textOf(60))]);
    expect(await saved()).toEqual(["u/a.txt"]);
    expect(wait.mock.calls[0][0]).toBeGreaterThanOrEqual(60_000);

    embed.mockReset();
    embed.mockRejectedValue(quotaError());
    await indexer()(SCOPE, [file("b.txt", textOf(60))]);
    expect(embed).toHaveBeenCalledTimes(2);
    expect((await testDb.select().from(errorLog)).map((row) => row.context)).toEqual(["rag/index"]);
  });
});

describe("nạp ngầm: chuyện xảy ra giữa chừng", () => {
  it("hai câu hỏi liền nhau về một tệp chỉ nạp một lần", async () => {
    const index = indexer();
    const one = [file("dai.txt", textOf(60))];
    await Promise.all([index(SCOPE, one), index(SCOPE, one)]);
    await index(SCOPE, one);
    expect(embed).toHaveBeenCalledTimes(1);
  });

  it("đoạn chat bị xoá lúc đang nạp: không lưu gì, không ghi lỗi", async () => {
    embed.mockImplementation(async (texts) => {
      await testDb.delete(chats);
      return { vectors: texts.map(() => Array(1024).fill(0.5)), tokens: null };
    });
    await indexer()(SCOPE, [file("dai.txt", textOf(60))]);
    expect(await saved()).toEqual([]);
    expect(await testDb.select().from(errorLog)).toEqual([]);
  });

  it("một tệp hỏng không làm kẹt những tệp sau", async () => {
    const index = indexer();
    embed.mockRejectedValueOnce(new Error("đứt mạng"));
    await index(SCOPE, [file("a.txt", textOf(60))]);
    await index(SCOPE, [file("b.txt", textOf(60))]);
    expect(await saved()).toEqual(["u/b.txt"]);
  });
});
