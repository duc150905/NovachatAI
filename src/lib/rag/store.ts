import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { documentChunks, documents } from "@/db/schema";
import { logError } from "@/lib/error-log";
import { textTokens } from "@/lib/local-context";
import { recordTokenUsage } from "@/lib/token-usage";
import { type Chunk, chunkDocument, CHUNKER_VERSION, type DocumentText, PAGE_BREAK } from "./chunk";
import type { Embedder, EmbedPurpose } from "./embed";
import { fuseRanks, keywordRank, pickPassages } from "./rank";

/** Khoảng 35 MB mỗi người. Gói miễn phí của Supabase có 500 MB cho cả app. */
export const MAX_CHUNKS_PER_USER = 10_000;
/** Số đoạn gửi cho model: 8 đoạn khoảng 2.000 token. */
export const SEARCH_LIMIT = 8;
/** Hỏi nhiều tệp cùng lúc thì tệp nào cũng có ít nhất chừng này đoạn. */
const MIN_PER_DOCUMENT = 2;

/**
 * Ai đang hỏi, ở đoạn chat nào. Database bật RLS nhưng app đọc bằng vai trò bỏ
 * qua nó, nên MỌI câu truy vấn ở đây phải lọc theo cả hai.
 */
export type Scope = { userId: string; chatId: string };

export type SearchableDocument = {
  /** `null` khi chưa lưu được vào database: chỉ tìm được theo từ khoá. */
  id: string | null;
  path: string;
  totalPages: number | null;
  chunks: Chunk[];
};

export type Passage = { path: string; chunk: Chunk };

function sourceFilter(scope: Scope, path: string, model: string) {
  return and(
    eq(documents.userId, scope.userId),
    eq(documents.chatId, scope.chatId),
    eq(documents.path, path),
    eq(documents.embeddingModel, model),
    eq(documents.chunkerVersion, CHUNKER_VERSION)
  );
}

/** Tài liệu đã nạp từ trước, hoặc `null`. Đọc cũng được tính là một lần dùng. */
export async function loadDocument(
  scope: Scope,
  path: string,
  embedder: Embedder
): Promise<SearchableDocument | null> {
  const [found] = await db
    .update(documents)
    .set({ lastUsedAt: sql`now()` })
    .where(sourceFilter(scope, path, embedder.model))
    .returning({ id: documents.id, totalPages: documents.totalPages });
  if (!found) return null;

  const chunks = await db
    .select({
      position: documentChunks.position,
      pageFrom: documentChunks.pageFrom,
      pageTo: documentChunks.pageTo,
      content: documentChunks.content,
    })
    .from(documentChunks)
    .where(eq(documentChunks.documentId, found.id))
    .orderBy(asc(documentChunks.position));
  return { ...found, path, chunks };
}

/** Postgres từ chối vì hàng `chats` không còn (lỗi khoá ngoại). */
function isChatGone(error: unknown): boolean {
  const cause = error instanceof Error ? error.cause : undefined;
  return typeof cause === "object" && cause !== null && "code" in cause && cause.code === "23503";
}

/** Đổi chữ thành vector và ghi số token đã tốn. */
async function embedCounted(
  scope: Scope,
  texts: string[],
  embedder: Embedder,
  purpose: EmbedPurpose,
  signal?: AbortSignal
) {
  const { vectors, tokens } = await embedder.embed(texts, signal, purpose);
  await recordTokenUsage({
    userId: scope.userId,
    kind: "embed",
    model: embedder.model,
    inputTokens: tokens ?? texts.reduce((sum, text) => sum + textTokens(text), 0),
    cachedInputTokens: 0,
    outputTokens: 0,
    estimated: tokens === null,
  });
  return vectors;
}

/**
 * Cắt một tài liệu, đổi từng đoạn thành vector rồi lưu.
 *
 * GPU hay database hỏng thì vẫn trả về các đoạn (`id` là `null`) để tìm theo từ
 * khoá. Chỉ ném lỗi khi người dùng bấm Dừng, và khi đó không lưu gì.
 */
export async function indexDocument(
  scope: Scope,
  path: string,
  text: DocumentText,
  embedder: Embedder,
  signal?: AbortSignal
): Promise<SearchableDocument> {
  const chunks = chunkDocument(text);
  const totalPages = text.paged ? text.pages.length : null;
  const unsaved = { id: null, path, totalPages, chunks };
  if (chunks.length === 0) return unsaved;

  try {
    const vectors = await embedCounted(
      scope,
      chunks.map((chunk) => chunk.content.replaceAll(PAGE_BREAK, "\n")),
      embedder,
      "document",
      signal
    );
    signal?.throwIfAborted();

    const id = await db.transaction(async (tx) => {
      // Lượt khác đang nạp đúng tệp này thì câu lệnh chờ nó xong rồi trả về rỗng.
      const [created] = await tx
        .insert(documents)
        .values({
          ...scope,
          path,
          embeddingModel: embedder.model,
          chunkerVersion: CHUNKER_VERSION,
          totalPages,
          chunkCount: chunks.length,
        })
        .onConflictDoNothing()
        .returning({ id: documents.id });
      if (!created) return null;

      await tx.insert(documentChunks).values(
        chunks.map((chunk, i) => ({
          ...chunk,
          documentId: created.id,
          // `halfvec` chỉ giữ khoảng ba chữ số; gửi đủ 17 chữ số là gửi gấp đôi dữ liệu.
          embedding: vectors[i].map((value) => Number(value.toPrecision(4))),
        }))
      );
      await tx.execute(sql`
        delete from ${documents} where id <> ${created.id} and id in (
          select id from (
            select id, sum(chunk_count) over (order by last_used_at desc, id) as running
            from ${documents} where user_id = ${scope.userId}
          ) as by_use where running > ${MAX_CHUNKS_PER_USER}
        )`);
      return created.id;
    });

    return id ? { ...unsaved, id } : ((await loadDocument(scope, path, embedder)) ?? unsaved);
  } catch (error) {
    signal?.throwIfAborted();
    // Đoạn chat bị xoá trong lúc nạp: không còn gì để lưu, và không phải lỗi.
    if (isChatGone(error)) return unsaved;
    await logError("rag/index", error, { userId: scope.userId });
    return unsaved;
  }
}

/** Chỉ số của mọi đoạn đã lưu, gần nghĩa với câu hỏi nhất đứng đầu. */
async function semanticRank(
  scope: Scope,
  searched: SearchableDocument[],
  offsets: number[],
  query: string,
  embedder: Embedder,
  options: { requireVectors?: boolean; signal?: AbortSignal }
): Promise<number[]> {
  const { signal } = options;
  const offsetOf = new Map<string, number>();
  searched.forEach((document, i) => {
    if (document.id) offsetOf.set(document.id, offsets[i]);
  });
  if (offsetOf.size === 0) return [];

  try {
    const [vector] = await embedCounted(scope, [query], embedder, "question", signal);
    const rows = await db
      .select({ documentId: documentChunks.documentId, position: documentChunks.position })
      .from(documentChunks)
      .innerJoin(documents, eq(documents.id, documentChunks.documentId))
      .where(
        and(
          eq(documents.userId, scope.userId),
          eq(documents.chatId, scope.chatId),
          inArray(documents.id, [...offsetOf.keys()])
        )
      )
      // Viết kèm schema: không phải kết nối nào cũng có `extensions` trong search_path.
      .orderBy(
        sql`${documentChunks.embedding} operator(extensions.<=>) ${JSON.stringify(vector)}::extensions.halfvec`
      );
    return rows.map((row) => offsetOf.get(row.documentId)! + row.position);
  } catch (error) {
    signal?.throwIfAborted();
    if (options.requireVectors) throw error;
    await logError("rag/search", error, { userId: scope.userId });
    return [];
  }
}

/**
 * Các đoạn liên quan nhất tới câu hỏi, theo thứ tự tệp rồi thứ tự trong tệp.
 *
 * Tìm hai cách rồi gộp: theo nghĩa (vector) và theo từ khoá (BM25). GPU hỏng thì
 * còn cách thứ hai. Trả mảng rỗng khi không cách nào ra gì.
 *
 * `requireVectors`: ném lỗi thay vì chỉ còn từ khoá, cho model đọc được cả tệp.
 * `ensured`: đường dẫn những tệp chắc chắn phải có mặt (mặc định là mọi tệp).
 * `alsoSearch`: cùng câu hỏi nhưng viết bằng từ khác, xếp hạng riêng rồi gộp chung.
 */
export async function searchDocuments(
  scope: Scope,
  searched: SearchableDocument[],
  query: string,
  embedder: Embedder,
  options: {
    limit?: number;
    ensured?: string[];
    requireVectors?: boolean;
    alsoSearch?: string | null;
    signal?: AbortSignal;
  } = {}
): Promise<Passage[]> {
  // Mọi đoạn của mọi tệp nối thành một danh sách, để xếp hạng chỉ bằng chỉ số.
  const passages: Passage[] = [];
  const documentOf: number[] = [];
  const offsets = searched.map((document, i) => {
    const offset = passages.length;
    for (const chunk of document.chunks) {
      passages.push({ path: document.path, chunk });
      documentOf.push(i);
    }
    return offset;
  });

  const texts = passages.map((passage) => passage.chunk.content);
  const rankings = await Promise.all(
    [query, options.alsoSearch].filter((wording) => !!wording).map(async (wording) => [
      await semanticRank(scope, searched, offsets, wording!, embedder, options),
      keywordRank(wording!, texts),
    ])
  );
  const ranking = fuseRanks(rankings.flat());
  return pickPassages(ranking, documentOf, {
    limit: options.limit ?? SEARCH_LIMIT,
    minimum: searched.map(({ path }) =>
      searched.length > 1 && (!options.ensured || options.ensured.includes(path)) ? MIN_PER_DOCUMENT : 0
    ),
  }).map((index) => passages[index]);
}
