/**
 * Cắt một tài liệu thành các đoạn ngắn để tìm (RAG).
 *
 * Mỗi đoạn được đổi thành MỘT vector. Đoạn dài quá thì vector nói về nhiều chuyện
 * cùng lúc và không giống câu hỏi nào; ngắn quá thì đoạn tìm được không đủ ý để
 * trả lời. Các con số dưới đây là cỡ đã đo ngày 23/12/2026.
 */
export const CHUNK_CHARS = 900;
/** Đoạn sau nhắc lại chừng này chữ cuối đoạn trước, để ý nằm ngay chỗ cắt không bị xẻ đôi. */
export const OVERLAP_CHARS = 150;
/** Khoảng 450.000 ký tự. Tệp dài hơn thì chỉ phần đầu được nạp. */
export const MAX_CHUNKS = 600;
/** PHẢI tăng mỗi khi đổi cách cắt: đoạn cắt kiểu cũ còn nằm trong database. */
export const CHUNKER_VERSION = 1;

/** Ngăn cách hai trang trong chữ của một đoạn. */
export const PAGE_BREAK = "\f";

/** `paged: false` cho Word, TXT…: chúng chỉ có một "trang" và không có số trang để nêu. */
export type DocumentText = { pages: string[]; paged: boolean };

/** `content` có `PAGE_BREAK` ở mỗi chỗ sang trang. */
export type Chunk = { position: number; pageFrom: number | null; pageTo: number | null; content: string };

/** Chỉ tìm chỗ ngắt ở phần cuối đoạn: ngắt sớm quá thì đoạn cụt. */
const MIN_FILL = 0.6;
/** Chỗ ngắt tốt nhất đứng trước: hết trang hoặc hết đoạn văn, hết câu, hết dòng, hết từ. */
const BREAKS = [/\f|\n\n/g, /[.!?;…]\s/g, /\n/g, /\s/g];

function isLowSurrogate(text: string, index: number): boolean {
  const code = text.charCodeAt(index);
  return code >= 0xdc00 && code <= 0xdfff;
}

/** Vị trí kết thúc của đoạn bắt đầu ở `start`. */
function findEnd(text: string, start: number): number {
  const limit = start + CHUNK_CHARS;
  if (limit >= text.length) return text.length;
  const from = start + Math.floor(CHUNK_CHARS * MIN_FILL);
  const tail = text.slice(from, limit);
  for (const pattern of BREAKS) {
    const last = [...tail.matchAll(pattern)].at(-1);
    if (last) return from + last.index + last[0].length;
  }
  return isLowSurrogate(text, limit) ? limit - 1 : limit;
}

/** Vị trí bắt đầu của đoạn kế tiếp: lùi lại phần chồng, rồi nhích tới đầu một từ. */
function nextStart(text: string, end: number): number {
  const back = end - OVERLAP_CHARS;
  const space = text.slice(back, end).search(/\s\S/);
  if (space !== -1) return back + space + 1;
  return isLowSurrogate(text, back) ? back + 1 : back;
}

export function chunkDocument(doc: DocumentText): Chunk[] {
  const text = doc.pages
    .map((page) => page.replaceAll("\0", "").replaceAll(PAGE_BREAK, " "))
    .join(PAGE_BREAK);

  const chunks: Chunk[] = [];
  let page = 1;
  let counted = 0;
  /** Trang của ký tự ở `index`. Chỉ đi tới, nên không phải đếm lại từ đầu. */
  const pageAt = (index: number) => {
    for (; counted < index; counted++) if (text[counted] === PAGE_BREAK) page++;
    return page;
  };

  for (let start = 0; start < text.length && chunks.length < MAX_CHUNKS; ) {
    const end = findEnd(text, start);
    const raw = text.slice(start, end);
    const content = raw.trim();
    if (content !== "") {
      const first = start + raw.indexOf(content);
      const pageFrom = pageAt(first);
      const pageTo = pageFrom + content.split(PAGE_BREAK).length - 1;
      chunks.push({
        position: chunks.length,
        pageFrom: doc.paged ? pageFrom : null,
        pageTo: doc.paged ? pageTo : null,
        content,
      });
    }
    if (end === text.length) break;
    start = nextStart(text, end);
  }
  return chunks;
}

/** Độ dài phần cuối của `before` lặp lại ở đầu `after`. */
function overlapLength(before: string, after: string): number {
  // Dư một chút: `nextStart` có thể nhích phần chồng đi vài ký tự.
  for (let length = Math.min(OVERLAP_CHARS + 10, before.length, after.length); length > 0; length--) {
    if (after.startsWith(before.slice(-length))) return length;
  }
  return 0;
}

/**
 * Ghép những đoạn liền nhau thành một, bỏ phần chữ lặp ở chỗ chồng. `chunks` phải
 * theo thứ tự trong tài liệu. Gửi nguyên từng đoạn thì model đọc hai lần cùng một
 * câu, và một điều luật bị cắt đôi trông như hai điều.
 */
export function joinChunks(chunks: Chunk[]): Chunk[] {
  const out: Chunk[] = [];
  let lastPosition = NaN;
  for (const chunk of chunks) {
    const previous = out.at(-1);
    if (previous && chunk.position === lastPosition + 1) {
      const overlap = overlapLength(previous.content, chunk.content);
      previous.content += (overlap === 0 ? "\n" : "") + chunk.content.slice(overlap);
      previous.pageTo = chunk.pageTo;
    } else {
      out.push({ ...chunk });
    }
    lastPosition = chunk.position;
  }
  return out;
}
