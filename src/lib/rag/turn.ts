import { DOCX_MEDIA_TYPE, extractDocxBodyImages } from "@/lib/docx-text";
import { logError } from "@/lib/error-log";
import { docxImageLabel, type LocalDocument, shrinkForLocalModel } from "@/lib/local-attachments";
import { MAX_LOCAL_DOCS_TOKENS, takeTokens, textTokens } from "@/lib/local-context";
import { mentionsVisual, pagesMentioned, renderVisualPages } from "@/lib/pdf-text";
import { type Chunk, type DocumentText, joinChunks, MAX_CHUNKS, PAGE_BREAK } from "./chunk";
import type { Embedder } from "./embed";
import { readDocumentText } from "./pages";
import { indexDocument, loadDocument, type Scope, type SearchableDocument, searchDocuments } from "./store";
import { asksAboutWholeFile, demandsWholeFile } from "./whole-file";

/**
 * Một lượt chat có tệp: tệp nào gửi nguyên, tệp nào chỉ gửi vài đoạn liên quan. Route
 * và bộ chấm điểm (`eval/`) cùng đi qua đây.
 *
 * Nova và Gemini khác nhau ở một điều: Nova KHÔNG đọc nổi tệp dài nên phải tìm bằng
 * mọi giá, còn Gemini đọc được cả tệp nên đoạn trích chỉ là đường tắt.
 */

/** Tệp ngắn hơn chừng này luôn gửi nguyên, kể cả khi đi cạnh một tệp dài. */
const SMALL_FILE_TOKENS = 2_000;
/** Chỗ chừa cho các đoạn trích khi tính xem tệp ngắn có còn vừa không. */
const EXCERPT_RESERVE_TOKENS = 4_000;
/** Trần chữ của các trang được nhắc tên ("trang 120"), tính chung mọi tệp. */
const NAMED_PAGES_TOKENS = 4_000;
/** Dòng `--- Trang N ---` và dòng mở đầu mà bản gửi NGUYÊN phải cõng thêm. */
const PAGE_MARKER_TOKENS = 8;
const HEADER_TOKENS = 200;
/** Câu ngắn hơn chừng này ("còn cái thứ hai thì sao?") thì tìm kèm câu ngay trước. */
const SHORT_QUESTION_CHARS = 60;
const MAX_PREVIOUS_CHARS = 1_000;

export type TurnFile = {
  path: string;
  filename?: string;
  data: Buffer;
  mediaType: string;
  /** Thuộc tin nhắn có tệp gần nhất: câu hỏi gần như chắc là về nó. */
  latest: boolean;
};

export type DocumentSearch = {
  question: string;
  scope: Scope;
  embedder: Embedder;
  /** Câu hỏi ngay trước của người dùng. */
  previousQuestion?: string;
  signal?: AbortSignal;
  /** Viết câu hỏi bằng từ khác để tìm thêm (`rephrase.ts`). Chỉ gọi khi thật sự đi tìm. */
  rephrase?: (query: string) => Promise<string | null>;
  /**
   * Có hàm này nghĩa là model đọc được cả tệp (Gemini): chỉ dùng đoạn trích khi mọi
   * thứ đã sẵn, thiếu gì cũng gửi nguyên tệp. Hàm nhận những tệp của lượt để nạp
   * SAU khi trả lời xong (`background.ts`), người dùng không phải chờ.
   */
  indexLater?: (files: TurnFile[]) => void;
};

export type ReadFile = TurnFile & { text: DocumentText; tokens: number };

export async function readFiles(files: TurnFile[]): Promise<ReadFile[]> {
  const read = await Promise.all(
    files.map(async (file) => {
      const text = await readDocumentText(file.data, file.mediaType);
      if (!text || !text.pages.some((page) => page.trim() !== "")) return null;
      const markers = text.paged ? text.pages.length * PAGE_MARKER_TOKENS : 0;
      const tokens = text.pages.reduce((sum, page) => sum + textTokens(page), HEADER_TOKENS + markers);
      return { ...file, text, tokens };
    })
  );
  return read.filter((file) => file !== null);
}

/** Tệp nào phải đi tìm. Rỗng khi mọi tệp gửi nguyên được. */
export function filesToSearch(files: ReadFile[]): ReadFile[] {
  const total = (list: ReadFile[]) => list.reduce((sum, file) => sum + file.tokens, 0);
  if (total(files) <= MAX_LOCAL_DOCS_TOKENS) return [];
  const small = files.filter((file) => file.tokens < SMALL_FILE_TOKENS);
  if (total(small) > MAX_LOCAL_DOCS_TOKENS - EXCERPT_RESERVE_TOKENS) return files;
  return files.filter((file) => !small.includes(file));
}

/** Hỏng một lần là thôi trong cả lượt: mỗi lần chờ GPU chết mất tới 20 giây. */
function giveUpAfterFailure(embedder: Embedder): Embedder {
  let failure: unknown;
  return {
    model: embedder.model,
    async embed(texts, signal, purpose) {
      if (failure) throw failure;
      try {
        return await embedder.embed(texts, signal, purpose);
      } catch (error) {
        failure = error;
        throw error;
      }
    },
  };
}

function searchQuery(question: string, previous: string | undefined): string {
  if (question.length >= SHORT_QUESTION_CHARS || !previous || asksAboutWholeFile(previous)) return question;
  return `${previous.slice(-MAX_PREVIOUS_CHARS)}\n${question}`;
}

/**
 * Chữ của một trang, số trang ở CẢ HAI đầu.
 *
 * Trước đây chỉ có một dòng `--- Trang 65 ---` ở trên. Đáp án nằm cuối trang thì
 * ngay dưới nó là dòng `--- Trang 66 ---`, và Nova hay nêu số đứng gần hơn. Đo
 * 24/12/2026 trên hai câu như vậy: cách cũ nêu sai 7/18 lượt, cách này 0/12.
 * ĐỪNG ghi số trang vào đầu từng dòng: nêu trang cũng đúng, nhưng Nova trả lời SAI
 * một câu khác ở cả 8/8 lượt.
 */
const pageBlock = (page: number, text: string) => `<trang ${page}>\n${text}\n</trang ${page}>`;

/** Chữ của một đoạn, mỗi trang một khối. Bỏ những trang trong `sent`: chúng đã được gửi trọn. */
function chunkText(chunk: Chunk, sent: Set<number>): string {
  if (chunk.pageFrom === null) return chunk.content;
  return chunk.content
    .split(PAGE_BREAK)
    .map((text, i) => ({ text: text.trim(), page: chunk.pageFrom! + i }))
    .filter(({ text, page }) => text !== "" && !sent.has(page))
    .map(({ text, page }) => pageBlock(page, text))
    .join("\n\n");
}

/** Chữ của các trang được nhắc tên, tới khi hết `budget`. */
function namedPagesText(file: ReadFile, mentioned: number[], budget: number) {
  const blocks: string[] = [];
  const included = new Set<number>();
  let left = budget;
  for (const page of mentioned) {
    const text = file.text.pages[page - 1];
    const { text: kept, tokens } = takeTokens(text, left);
    if (kept.trim() === "") continue;
    left -= tokens;
    const isWhole = kept.length === text.length;
    if (isWhole) included.add(page);
    blocks.push(pageBlock(page, isWhole ? text : `${kept}\n[Trang này dài nên bị cắt bớt từ đây.]`));
  }
  return { blocks, included, left };
}

async function excerptImages(file: ReadFile, name: string, chunks: Chunk[], mentioned: number[]) {
  if (file.mediaType === "application/pdf") {
    const found = chunks.flatMap(({ pageFrom, pageTo }) =>
      Array.from({ length: pageTo! - pageFrom! + 1 }, (_, i) => pageFrom! + i)
    );
    return renderVisualPages(file.data, name, { mentioned, found });
  }
  if (file.mediaType !== DOCX_MEDIA_TYPE) return [];

  const numbers = new Set(
    chunks.flatMap(({ content }) => [...content.matchAll(/\[ảnh (\d+)\]/g)].map((match) => Number(match[1])))
  );
  if (numbers.size === 0) return [];
  const all = await extractDocxBodyImages(file.data);
  const images: LocalDocument["images"] = [];
  for (const number of numbers) {
    const entry = all[number - 1];
    if (entry?.kind !== "image") continue;
    const shrunk = await shrinkForLocalModel(entry.data, entry.mediaType);
    if (shrunk) images.push({ label: docxImageLabel(number, name), ...shrunk });
  }
  return images;
}

function excerptHeader(
  name: string,
  file: ReadFile,
  document: SearchableDocument,
  options: { isEmpty: boolean; canReadWhole: boolean }
): string {
  const size = document.totalPages ? ` (${document.totalPages} trang)` : "";
  const notes = options.isEmpty
    ? ["Không có đoạn nào của tệp này liên quan tới câu hỏi, nên nội dung không được gửi kèm."]
    : [
        "Đây là các ĐOẠN TRÍCH được chọn theo câu hỏi, KHÔNG phải cả tệp.",
        ...(file.text.paged ? ["Khi trả lời hãy nêu số trang của thông tin."] : []),
        "Nếu các đoạn này không có câu trả lời thì nói rõ là không thấy trong phần trích, đừng đoán.",
        ...(options.canReadWhole
          ? ['Khi không thấy, gợi ý người dùng hỏi lại kèm chữ "đọc cả tệp" để bạn được đọc trọn tệp.']
          : []),
      ];
  if (document.chunks.length === MAX_CHUNKS) {
    const last = document.chunks.at(-1)!.pageTo;
    notes.push(`Tệp quá dài nên chỉ ${last ? `trang 1–${last}` : "phần đầu"} được tìm.`);
  }
  return `[Tệp ${name}${size}. ${notes.join(" ")}]`;
}

type Searched = { files: ReadFile[]; documents: SearchableDocument[] };

/** Nova: tệp nào chưa nạp thì nạp ngay, người dùng chờ. */
async function indexNow(files: TurnFile[], search: DocumentSearch, embedder: Embedder): Promise<Searched | null> {
  if (asksAboutWholeFile(search.question)) return null;
  const searched = filesToSearch(await readFiles(files));
  const documents: SearchableDocument[] = [];
  // Lần lượt chứ không cùng lúc: GPU trả lời hai việc một lúc, và một trong hai
  // chỗ đó có thể là câu trả lời của người khác.
  for (const file of searched) {
    search.signal?.throwIfAborted();
    documents.push(
      (await loadDocument(search.scope, file.path, embedder)) ??
        (await indexDocument(search.scope, file.path, file.text, embedder, search.signal))
    );
  }
  return { files: searched, documents };
}

const isDocument = ({ mediaType }: TurnFile) =>
  mediaType === "application/pdf" || mediaType === DOCX_MEDIA_TYPE || mediaType.startsWith("text/");

/** Gemini: chỉ dùng những gì đã nạp xong. `null` là gửi nguyên mọi tệp. */
async function onlyIndexed(files: TurnFile[], search: DocumentSearch, embedder: Embedder): Promise<Searched | null> {
  const { question, scope, indexLater } = search;
  const candidates = files.filter(isDocument);
  if (candidates.length === 0) return null;

  const loaded = await Promise.all(candidates.map((file) => loadDocument(scope, file.path, embedder)));
  const documentOf = new Map(loaded.flatMap((document) => (document ? [[document.path, document]] : [])));
  // Chưa có gì thì khỏi đọc tệp: đọc một PDF 94 trang mất hơn nửa giây, và đây là
  // lượt mà người dùng đang chờ Gemini đọc cả tệp.
  if (documentOf.size === 0) {
    indexLater!(candidates);
    return null;
  }

  const searched = filesToSearch(await readFiles(candidates));
  if (searched.some((file) => !documentOf.has(file.path))) {
    indexLater!(candidates);
    return null;
  }
  if (asksAboutWholeFile(question) || demandsWholeFile(question) || mentionsVisual(question)) return null;
  return { files: searched, documents: searched.map((file) => documentOf.get(file.path)!) };
}

/**
 * Phần trích của những tệp không gửi nguyên được, khoá là đường dẫn tệp. Tệp không
 * có mặt trong kết quả thì chỗ gọi chuẩn bị theo cách cũ.
 *
 * Hỏng ở đâu cũng lùi về cách cũ. Chỉ ném lỗi khi người dùng bấm Dừng.
 */
export async function excerptsForTurn(
  files: TurnFile[],
  search: DocumentSearch
): Promise<Map<string, LocalDocument>> {
  const { question, scope, signal } = search;
  const out = new Map<string, LocalDocument>();
  const canReadWhole = search.indexLater !== undefined;

  try {
    const embedder = giveUpAfterFailure(search.embedder);
    const ready = await (canReadWhole ? onlyIndexed : indexNow)(files, search, embedder);
    if (!ready || ready.files.length === 0) return out;
    const { files: searched, documents: indexed } = ready;

    const query = searchQuery(question, search.previousQuestion);
    const passages = await searchDocuments(scope, indexed, query, embedder, {
      alsoSearch: await search.rephrase?.(query),
      ensured: searched.filter((file) => file.latest).map((file) => file.path),
      requireVectors: canReadWhole,
      signal,
    });
    const mentionedIn = searched.map((file) =>
      file.text.paged ? pagesMentioned(question, file.text.pages.length) : []
    );
    if (passages.length === 0 && mentionedIn.every((pages) => pages.length === 0)) return out;

    const wantsVisual = mentionsVisual(question);
    let namedBudget = NAMED_PAGES_TOKENS;
    for (const [i, file] of searched.entries()) {
      const name = file.filename ? `"${file.filename}"` : "đính kèm";
      const named = namedPagesText(file, mentionedIn[i], namedBudget);
      namedBudget = named.left;
      const chunks = passages.filter((passage) => passage.path === file.path).map((passage) => passage.chunk);
      const found = joinChunks(chunks).map((chunk) => chunkText(chunk, named.included));
      const blocks = [...named.blocks, ...found.filter((text) => text !== "")];
      const header = excerptHeader(name, file, indexed[i], { isEmpty: blocks.length === 0, canReadWhole });
      out.set(file.path, {
        text: [header, blocks.join("\n\n[…]\n\n")].filter(Boolean).join("\n\n"),
        images: wantsVisual ? await excerptImages(file, name, chunks, mentionedIn[i]) : [],
      });
    }
    return out;
  } catch (error) {
    signal?.throwIfAborted();
    await logError("rag/turn", error, { userId: scope.userId });
    return new Map();
  }
}
