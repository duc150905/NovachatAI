import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { chats, documents, errorLog, tokenUsage } from "@/db/schema";
import type { Embedder } from "@/lib/rag/embed";
import { indexDocument, loadDocument, MAX_CHUNKS_PER_USER, searchDocuments } from "@/lib/rag/store";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const CHAT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CHAT_2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const scope = { userId: USER, chatId: CHAT };

/**
 * Model giả hiểu ĐÚNG BA chủ đề, mỗi chủ đề một chiều của vector. Nhờ vậy câu hỏi
 * không trùng chữ nào với đoạn vẫn "gần nghĩa" với nó, như model thật.
 */
const TOPICS = [/lương|tiền công/i, /nghỉ|vắng mặt/i, /cháy|hoả hoạn/i];
const toVector = (text: string) => {
  const vector = Array(1024).fill(0.001);
  TOPICS.forEach((topic, i) => (vector[i] = topic.test(text) ? 1 : 0.001));
  return vector;
};
const embed = vi.fn<Embedder["embed"]>();
const embedder: Embedder = { model: "bge-m3", embed };

/** Mỗi trang dài gần đủ một đoạn, để một trang ra khoảng một đoạn. */
const page = (text: string) => `${text} ${"Phần này viết thêm cho đủ dài. ".repeat(26)}`.trim();
const PAGES = [page("Tiền công trả ngày 8."), page("Vắng mặt phải báo trước."), page("Hoả hoạn thì chạy ra sân.")];
const text = { pages: PAGES, paged: true };

beforeAll(async () => {
  await ensureTestSchema();
});
beforeEach(async () => {
  await resetTables();
  await testDb.insert(chats).values([
    { id: CHAT, userId: USER, title: "a" },
    { id: CHAT_2, userId: USER, title: "b" },
  ]);
  embed.mockReset();
  embed.mockImplementation(async (texts) => ({ vectors: texts.map(toVector), tokens: texts.length * 100 }));
});
afterAll(closeTestDb);

const countRows = async (table: "documents" | "document_chunks") =>
  Number((await testDb.execute(sql`select count(*) as n from ${sql.identifier(table)}`))[0].n);

describe("indexDocument và loadDocument", () => {
  it("nạp xong thì đọc lại được y nguyên, không gọi model lần nữa", async () => {
    const indexed = await indexDocument(scope, "u/a.pdf", text, embedder);
    expect(indexed.id).not.toBeNull();
    expect(indexed.totalPages).toBe(3);
    expect(await loadDocument(scope, "u/a.pdf", embedder)).toEqual(indexed);
    expect(embed).toHaveBeenCalledTimes(1);
  });

  it("chưa nạp thì trả null", async () => {
    expect(await loadDocument(scope, "u/a.pdf", embedder)).toBeNull();
  });

  // Tầng quyền duy nhất: app đọc bằng vai trò bỏ qua RLS.
  it("người khác, đoạn chat khác, model khác không đọc được", async () => {
    await indexDocument(scope, "u/a.pdf", text, embedder);
    expect(await loadDocument({ userId: OTHER, chatId: CHAT }, "u/a.pdf", embedder)).toBeNull();
    expect(await loadDocument({ userId: USER, chatId: CHAT_2 }, "u/a.pdf", embedder)).toBeNull();
    expect(await loadDocument(scope, "u/a.pdf", { ...embedder, model: "khac" })).toBeNull();
  });

  it("cùng một tệp ở hai đoạn chat thì mỗi bên một bản", async () => {
    await indexDocument(scope, "u/a.pdf", text, embedder);
    expect((await indexDocument({ userId: USER, chatId: CHAT_2 }, "u/a.pdf", text, embedder)).id).not.toBeNull();
    expect(await countRows("documents")).toBe(2);
  });

  it("hai lượt cùng nạp một tệp thì chỉ còn một bản, cả hai đều dùng được", async () => {
    const [a, b] = await Promise.all([
      indexDocument(scope, "u/a.pdf", text, embedder),
      indexDocument(scope, "u/a.pdf", text, embedder),
    ]);
    expect(await countRows("documents")).toBe(1);
    expect(await countRows("document_chunks")).toBe(a.chunks.length);
    expect(a.id).toBe(b.id);
    expect(await testDb.select().from(errorLog)).toEqual([]);
  });

  it("đếm token của lượt đổi thành vector", async () => {
    const { chunks } = await indexDocument(scope, "u/a.pdf", text, embedder);
    expect(await testDb.select().from(tokenUsage)).toMatchObject([
      { userId: USER, kind: "embed", model: "bge-m3", inputTokens: chunks.length * 100, outputTokens: 0, estimated: false },
    ]);
  });

  it("server không báo số token thì ước tính và ghi rõ là ước tính", async () => {
    embed.mockImplementation(async (texts) => ({ vectors: texts.map(toVector), tokens: null }));
    await indexDocument(scope, "u/a.pdf", text, embedder);
    const [row] = await testDb.select().from(tokenUsage);
    expect(row.estimated).toBe(true);
    expect(row.inputTokens).toBeGreaterThan(300);
  });

  it("embedding hỏng thì không lưu gì, ghi lỗi, vẫn trả các đoạn để tìm theo từ khoá", async () => {
    embed.mockRejectedValue(new Error("GPU chết"));
    const result = await indexDocument(scope, "u/a.pdf", text, embedder);
    expect(result.id).toBeNull();
    expect(result.chunks.length).toBeGreaterThan(0);
    expect(await countRows("documents")).toBe(0);
    expect(await testDb.select().from(errorLog)).toMatchObject([{ context: "rag/index", message: "GPU chết" }]);
  });

  it("lưu hỏng giữa chừng thì không để lại hàng nào", async () => {
    // Vector sai cỡ: Postgres từ chối ở câu ghi các đoạn, SAU khi đã ghi `documents`.
    embed.mockImplementation(async (texts) => ({ vectors: texts.map(() => [1, 2, 3]), tokens: 1 }));
    expect((await indexDocument(scope, "u/a.pdf", text, embedder)).id).toBeNull();
    expect(await countRows("documents")).toBe(0);
  });

  it("bấm Dừng thì ném ra, không lưu, không ghi lỗi", async () => {
    const stop = new AbortController();
    embed.mockImplementation(async () => {
      stop.abort();
      throw new Error("aborted");
    });
    await expect(indexDocument(scope, "u/a.pdf", text, embedder, stop.signal)).rejects.toThrow();
    expect(await countRows("documents")).toBe(0);
    expect(await testDb.select().from(errorLog)).toEqual([]);
  });

  it("xoá đoạn chat là mất hết các đoạn", async () => {
    await indexDocument(scope, "u/a.pdf", text, embedder);
    await testDb.delete(chats);
    expect(await countRows("documents")).toBe(0);
    expect(await countRows("document_chunks")).toBe(0);
  });

  it("vượt trần của một người thì xoá tệp lâu không dùng nhất, không đụng người khác", async () => {
    const chatOfOther = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    await testDb.insert(chats).values({ id: chatOfOther, userId: OTHER, title: "c" });
    const base = { chatId: CHAT, embeddingModel: "bge-m3", chunkerVersion: 1 };
    const half = MAX_CHUNKS_PER_USER / 2;
    await testDb.insert(documents).values([
      { ...base, userId: USER, path: "cu", chunkCount: half, lastUsedAt: new Date("2026-01-01") },
      { ...base, userId: USER, path: "moi", chunkCount: half - 10, lastUsedAt: new Date("2026-06-01") },
      { ...base, userId: OTHER, chatId: chatOfOther, path: "nguoi-khac", chunkCount: MAX_CHUNKS_PER_USER * 2, lastUsedAt: new Date("2025-01-01") },
    ]);
    await indexDocument(scope, "u/a.pdf", { pages: Array(30).fill(PAGES[0]), paged: true }, embedder);
    const left = (await testDb.select({ path: documents.path }).from(documents)).map((d) => d.path).sort();
    expect(left).toEqual(["moi", "nguoi-khac", "u/a.pdf"]);
  });

  it("đọc lại thì tệp được tính là vừa dùng", async () => {
    await indexDocument(scope, "u/a.pdf", text, embedder);
    await testDb.update(documents).set({ lastUsedAt: new Date("2026-01-01") });
    await loadDocument(scope, "u/a.pdf", embedder);
    const [row] = await testDb.select().from(documents);
    expect(Date.now() - row.lastUsedAt.getTime()).toBeLessThan(60_000);
  });
});

describe("searchDocuments", () => {
  it("tìm được đoạn gần nghĩa dù không trùng chữ nào", async () => {
    const document = await indexDocument(scope, "u/a.pdf", text, embedder);
    // "lương" và "Tiền công" không chung chữ nào, chỉ gần nghĩa.
    const found = await searchDocuments(scope, [document], "lương", embedder, { limit: 1 });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ path: "u/a.pdf", chunk: { pageFrom: 1 } });
  });

  it("embedding câu hỏi hỏng thì tìm theo từ khoá và ghi lỗi", async () => {
    const document = await indexDocument(scope, "u/a.pdf", text, embedder);
    embed.mockRejectedValue(new Error("GPU chết"));
    const found = await searchDocuments(scope, [document], "Hoả hoạn chạy đi đâu", embedder, { limit: 1 });
    expect(found[0].chunk.content).toContain("Hoả hoạn");
    expect(await testDb.select().from(errorLog)).toMatchObject([{ context: "rag/search" }]);
  });

  it("tệp chưa lưu được vẫn tìm được theo từ khoá, không gọi model", async () => {
    embed.mockRejectedValueOnce(new Error("GPU chết"));
    const document = await indexDocument(scope, "u/a.pdf", text, embedder);
    embed.mockClear();
    const found = await searchDocuments(scope, [document], "Vắng mặt", embedder, { limit: 1 });
    expect(found[0].chunk.content).toContain("Vắng mặt");
    expect(embed).not.toHaveBeenCalled();
  });

  it("mỗi tệp đều có mặt, tệp trước đứng trước", async () => {
    const a = await indexDocument(scope, "u/a.pdf", { pages: Array(10).fill(PAGES[0]), paged: true }, embedder);
    const b = await indexDocument(scope, "u/b.docx", { pages: [PAGES[2]], paged: false }, embedder);
    const found = await searchDocuments(scope, [a, b], "lương", embedder, { limit: 4 });
    expect(found.map((f) => f.path)).toContain("u/b.docx");
    expect(found.map((f) => f.path)).toEqual([...found.map((f) => f.path)].sort());
    expect(found.at(-1)!.chunk.pageFrom).toBeNull();
  });

  // Hỏi về tệp vừa gửi thì tệp cũ trong đoạn chat không được chen vào cho đủ chỗ.
  it("tệp không nằm trong `ensured` thì không có phần tối thiểu", async () => {
    const a = await indexDocument(scope, "u/a.pdf", { pages: Array(10).fill(PAGES[0]), paged: true }, embedder);
    const old = await indexDocument(scope, "u/cu.docx", { pages: [PAGES[2]], paged: false }, embedder);
    const found = await searchDocuments(scope, [a, old], "lương", embedder, { limit: 4, ensured: ["u/a.pdf"] });
    expect(new Set(found.map((f) => f.path))).toEqual(new Set(["u/a.pdf"]));
  });

  // `documents` nhận từ chỗ gọi: id lạ lọt vào thì vẫn không lộ đoạn của người khác.
  it("id tài liệu của người khác lọt vào cũng không tìm ra gì", async () => {
    const document = await indexDocument(scope, "u/a.pdf", text, embedder);
    const found = await searchDocuments({ userId: OTHER, chatId: CHAT }, [document], "lương", embedder, { limit: 3 });
    expect(found).toEqual([]);
  });

  it("bấm Dừng thì ném ra, không ghi lỗi", async () => {
    const document = await indexDocument(scope, "u/a.pdf", text, embedder);
    const stop = new AbortController();
    stop.abort();
    embed.mockRejectedValue(new Error("aborted"));
    await expect(searchDocuments(scope, [document], "lương", embedder, { signal: stop.signal })).rejects.toThrow();
    expect(await testDb.select().from(errorLog)).toEqual([]);
  });
});
