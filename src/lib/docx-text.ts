import JSZip from "jszip";
import { logError } from "./error-log";

/** Kiểu MIME của tệp Word — dài và không đáng gõ lại ở bốn chỗ. */
export const DOCX_MEDIA_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/**
 * Bóc chữ khỏi một tệp `.docx` do người dùng nạp lên.
 *
 * VÌ SAO PHẢI BÓC thay vì gửi thẳng tệp cho model: tài liệu Gemini ghi kiểu tài
 * liệu được hỗ trợ là `application/pdf` và `text/plain`. DOCX chỉ chạy như một
 * hành vi KHÔNG được tài liệu hoá. Dự án này đã trả giá một lần cho việc tin
 * vào thứ không viết ra — xem `models.ts`, nơi `gemini-2.5-flash-lite` có mặt
 * trong cả dashboard lẫn danh sách API nhưng gọi thật thì trả 404.
 *
 * `.docx` là một tệp zip; phần chữ chính nằm ở `word/document.xml`.
 *
 * ĐI THEO KHỐI, KHÔNG GOM `<w:t>` MỘT CÁCH MÙ QUÁNG. Ô bảng cũng chứa `<w:p>` y
 * như đoạn văn thường, nên gom hết lại sẽ biến một bảng thành chuỗi dòng rời
 * rạc — chữ còn nguyên nhưng không còn biết đâu là ô, đâu là đoạn. Với một bảng
 * điểm hay bảng số liệu thì đó là mất sạch ý nghĩa.
 *
 * LẤY CẢ những phần nằm NGOÀI `word/document.xml`: đầu trang, chân trang, chú
 * thích. Đó là những chỗ người ta hay đặt tên đề tài, tên cơ quan, số hiệu văn
 * bản và nguồn trích dẫn — bỏ chúng đi là bỏ đúng phần định danh của tài liệu.
 * Mỗi phần có nhãn riêng, vì không có nhãn thì model không phân biệt được một
 * dòng là đầu trang hay là câu mở đầu của tài liệu.
 *
 * Ảnh nhúng để lại dấu `[ảnh]` đúng chỗ nó đứng trong phần chữ; bản thân ảnh
 * lấy riêng bằng `extractDocxImages` và được gửi lên model như ảnh thật.
 *
 * Thứ KHÔNG lấy: bình luận trong `word/comments.xml` — đó là trao đổi bên lề
 * chứ không phải nội dung tài liệu.
 */

/** Giải mã thực thể XML trong nội dung `<w:t>`. */
function decodeXmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    // `&amp;` phải đi CUỐI: giải mã nó trước sẽ biến `&amp;lt;` thành `<` thay
    // vì chuỗi `&lt;` mà tài liệu thật sự muốn nói.
    .replace(/&amp;/g, "&");
}

/** Chữ bên trong một đoạn XML bất kỳ, gộp mọi `<w:t>` theo đúng thứ tự. */
function textOf(fragment: string): string {
  let out = "";
  const pattern = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br\s*\/>|<w:drawing[ >]/g;

  for (const match of fragment.matchAll(pattern)) {
    if (match[1] !== undefined) out += decodeXmlEntities(match[1]);
    else if (match[0].startsWith("<w:tab")) out += "\t";
    else if (match[0].startsWith("<w:br")) out += "\n";
    // Ảnh nhúng: để lại dấu vết thay vì im lặng bỏ qua. Người đọc bản xuất cần
    // biết chỗ đó từng có gì, còn model thì cần biết mình KHÔNG được xem nó.
    else out += "[ảnh]";
  }
  return out;
}

/**
 * Vị trí kết thúc của khối mở tại `start`, có ĐẾM ĐỘ SÂU.
 *
 * Cần đếm vì bảng lồng trong bảng là chuyện hợp lệ trong Word. Một regex
 * không đếm sẽ dừng ở thẻ đóng của bảng CON và cắt đôi bảng mẹ.
 */
function findBlockEnd(xml: string, start: number, tag: string): number {
  const open = new RegExp(`<${tag}(?:\\s[^>]*)?>`, "g");
  const close = new RegExp(`</${tag}>`, "g");
  let depth = 0;
  let cursor = start;

  while (cursor < xml.length) {
    open.lastIndex = cursor;
    close.lastIndex = cursor;
    const nextOpen = open.exec(xml);
    const nextClose = close.exec(xml);

    if (!nextClose) return xml.length;

    if (nextOpen && nextOpen.index < nextClose.index) {
      depth += 1;
      cursor = nextOpen.index + nextOpen[0].length;
      continue;
    }

    depth -= 1;
    cursor = nextClose.index + nextClose[0].length;
    if (depth === 0) return cursor;
  }
  return xml.length;
}

/** Một hàng bảng thành `| ô | ô | ô |`. */
function renderRow(rowXml: string): string {
  const cells: string[] = [];
  let cursor = 0;

  for (;;) {
    const match = /<w:tc(?:\s[^>]*)?>/.exec(rowXml.slice(cursor));
    if (!match) break;
    const start = cursor + match.index;
    const end = findBlockEnd(rowXml, start, "w:tc");
    // Nhiều đoạn trong một ô thì nối bằng dấu cách — xuống dòng bên trong một ô
    // sẽ phá vỡ hình dạng một-hàng-một-dòng của cả bảng.
    cells.push(textOf(rowXml.slice(start, end)).replace(/\s*\n\s*/g, " ").trim());
    cursor = end;
  }

  return `| ${cells.join(" | ")} |`;
}

function renderTable(tableXml: string): string[] {
  const rows: string[] = [];
  let cursor = 0;

  for (;;) {
    const match = /<w:tr(?:\s[^>]*)?>/.exec(tableXml.slice(cursor));
    if (!match) break;
    const start = cursor + match.index;
    const end = findBlockEnd(tableXml, start, "w:tr");
    rows.push(renderRow(tableXml.slice(start, end)));
    cursor = end;
  }
  return rows;
}

/** Đoạn văn, kèm gạch đầu dòng nếu nó là một mục danh sách. */
function renderParagraph(paragraphXml: string): string {
  // Ký hiệu gạch đầu dòng nằm ở `numbering.xml`, không nằm trong chữ. Không
  // đánh dấu thì một danh sách năm mục trông y hệt năm đoạn văn rời.
  const isListItem = /<w:numPr[\s>]/.test(paragraphXml);
  const text = textOf(paragraphXml);
  return isListItem ? `- ${text}` : text;
}

/** Duyệt một khối XML thành các dòng, theo đúng thứ tự khối gặp được. */
function renderBlocks(body: string): string[] {
  const lines: string[] = [];
  let cursor = 0;

  while (cursor < body.length) {
    // `<w:p[ >/]` chứ không phải `<w:p`: thiếu lớp phân định thì nó khớp luôn
    // `<w:pPr>`, tức phần thuộc tính của chính đoạn văn. Và phải có cả `/`:
    // Word phát ra `<w:p/>` TỰ ĐÓNG cho đoạn trống, nên bỏ sót dạng đó sẽ nuốt
    // mất đúng những dòng trống người dùng cố ý để lại.
    const paragraph = /<w:p[ >/]/.exec(body.slice(cursor));
    const table = /<w:tbl[ >/]/.exec(body.slice(cursor));
    if (!paragraph && !table) break;

    const paragraphAt = paragraph ? cursor + paragraph.index : Infinity;
    const tableAt = table ? cursor + table.index : Infinity;
    const blockAt = Math.min(tableAt, paragraphAt);
    const isTable = tableAt < paragraphAt;

    // Thẻ tự đóng không có thẻ kết, nên `findBlockEnd` sẽ chạy tới hết tệp.
    const selfClosing = /^<w:(?:p|tbl)(?:\s[^>]*)?\/>/.exec(body.slice(blockAt));
    if (selfClosing) {
      if (!isTable) lines.push("");
      cursor = blockAt + selfClosing[0].length;
      continue;
    }

    const end = findBlockEnd(body, blockAt, isTable ? "w:tbl" : "w:p");
    if (isTable) lines.push(...renderTable(body.slice(blockAt, end)));
    else lines.push(renderParagraph(body.slice(blockAt, end)));
    cursor = end;
  }

  return lines;
}

/**
 * Những mục trong `footnotes.xml` / `endnotes.xml` KHÔNG phải chú thích thật.
 *
 * Word luôn chèn sẵn hai mục kỹ thuật — đường kẻ ngăn cách và bản tiếp nối của
 * nó. Đưa chúng vào là rải dòng rỗng vô nghĩa vào tài liệu, và tệ hơn là làm
 * mọc ra mục "[Chú thích]" cho một tài liệu vốn không có chú thích nào.
 */
const TECHNICAL_NOTE_TYPES = ["separator", "continuationSeparator"];

function renderNotes(xml: string, tag: string): string[] {
  const lines: string[] = [];

  for (const match of xml.matchAll(new RegExp(`<${tag}(\\s[^>]*)?>`, "g"))) {
    const type = /w:type="([^"]+)"/.exec(match[1] ?? "")?.[1];
    if (type && TECHNICAL_NOTE_TYPES.includes(type)) continue;

    const end = findBlockEnd(xml, match.index, tag);
    const text = renderBlocks(xml.slice(match.index, end)).join("\n").trim();
    if (text) lines.push(text);
  }
  return lines;
}

/**
 * Trả về null khi tệp không đọc được — KHÔNG ném lỗi.
 *
 * Một tệp hỏng hoặc không phải docx không được phép làm đổ cả lượt chat hay cả
 * bản xuất; chỗ gọi sẽ lui về nhánh chỉ-ghi-tên vốn đã có sẵn.
 *
 * Tài liệu rỗng trả về chuỗi RỖNG, khác hẳn null: "đọc được và không có chữ"
 * không phải là "không đọc được".
 */
export async function extractDocxText(data: Buffer): Promise<string | null> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(data);
  } catch (error) {
    // Chỗ gọi lui về nhánh chỉ-ghi-tên và mọi thứ trông như bình thường — đó
    // chính là lý do phải ghi lại. Triệu chứng người dùng thấy là "model bảo
    // tôi chưa đính kèm tệp Word nào", một câu không dẫn tới đây bao giờ.
    await logError("docx/đọc chữ", error);
    return null;
  }

  const main = zip.file("word/document.xml");
  if (!main) return null;

  const xml = await main.async("string");
  const bodyMatch = /<w:body(?:\s[^>]*)?>([\s\S]*)<\/w:body>/.exec(xml);
  const body = renderBlocks(bodyMatch ? bodyMatch[1] : xml).join("\n");

  const extras: string[] = [];

  for (const [label, prefix] of [
    ["[Đầu trang]", "word/header"],
    ["[Chân trang]", "word/footer"],
  ] as const) {
    const parts: string[] = [];
    for (const name of Object.keys(zip.files).sort()) {
      if (!name.startsWith(prefix) || !name.endsWith(".xml")) continue;
      const text = renderBlocks(await zip.file(name)!.async("string")).join("\n").trim();
      if (text) parts.push(text);
    }
    if (parts.length > 0) extras.push(`${label}\n${parts.join("\n")}`);
  }

  for (const [label, file, tag] of [
    ["[Chú thích]", "word/footnotes.xml", "w:footnote"],
    ["[Chú thích cuối]", "word/endnotes.xml", "w:endnote"],
  ] as const) {
    const entry = zip.file(file);
    if (!entry) continue;
    const notes = renderNotes(await entry.async("string"), tag);
    if (notes.length > 0) extras.push(`${label}\n${notes.join("\n")}`);
  }

  return [body, ...extras].join("\n\n").trimEnd();
}

/**
 * Ảnh nhúng trong tài liệu, để gửi kèm lên model.
 *
 * VÌ SAO CẦN: một tệp Word có thể KHÔNG CÓ CHỮ NÀO. Người dùng thật gửi lên một
 * tệp 843 KB mà `document.xml` chỉ 7.996 byte, không một `<w:t>`, và năm
 * `<w:drawing>` — toàn bộ nội dung là năm tấm JPEG dán vào, kiểu ảnh chụp hoặc
 * bản scan. Bóc chữ ra được đúng "[ảnh][ảnh][ảnh][ảnh][ảnh]", model nhận một
 * chuỗi vô nghĩa và trả lời "bạn chưa đính kèm tệp Word nào".
 *
 * Gemini đọc ảnh được, nên gửi ảnh lên là cách duy nhất để model thật sự đọc
 * được loại tài liệu này.
 *
 * CHỈ lấy định dạng model đọc được. Word còn nhúng cả EMF và WMF — metafile của
 * Windows mà không model nào hiểu; gửi lên chỉ tốn băng thông và hạn mức.
 */
const READABLE_IMAGE_EXTENSIONS: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

export async function extractDocxImages(
  data: Buffer
): Promise<{ data: Buffer; mediaType: string }[]> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(data);
  } catch (error) {
    await logError("docx/đọc ảnh", error);
    return [];
  }

  const images: { data: Buffer; mediaType: string }[] = [];

  // Sắp theo tên để thứ tự ổn định giữa các lượt gọi — `image1`, `image2`, …
  // cũng thường là thứ tự chúng xuất hiện trong tài liệu.
  for (const name of Object.keys(zip.files).sort()) {
    if (!name.startsWith("word/media/")) continue;
    const file = zip.files[name];
    if (file.dir) continue;

    const dot = name.lastIndexOf(".");
    const mediaType = dot === -1 ? undefined : READABLE_IMAGE_EXTENSIONS[name.slice(dot).toLowerCase()];
    if (!mediaType) continue;

    images.push({ data: Buffer.from(await file.async("nodebuffer")), mediaType });
  }

  return images;
}

/** Một chỗ có ảnh trong THÂN tài liệu, theo đúng thứ tự xuất hiện. */
export type DocxBodyImage =
  | { kind: "image"; data: Buffer; mediaType: string }
  /** Ảnh có thật nhưng ở định dạng model không đọc được (EMF, WMF, …). */
  | { kind: "unsupported"; extension: string }
  /** Hình vẽ không trỏ tới tệp ảnh nào (shape, biểu đồ Word dựng sẵn). */
  | { kind: "missing" };

/**
 * Ảnh trong THÂN tài liệu, theo thứ tự chúng xuất hiện — phần tử thứ N ứng với
 * dấu `[ảnh]` thứ N mà `extractDocxText` để lại trong phần thân.
 *
 * Khác `extractDocxImages` ở hai chỗ, và cả hai đều cần cho việc ĐÁNH SỐ ảnh:
 *
 * 1. Thứ tự. `extractDocxImages` sắp theo TÊN tệp, mà sắp chuỗi thì `image10`
 *    đứng trước `image2` — ảnh thứ mười bị gọi là ảnh thứ hai. Ở đây đi theo
 *    từng `<w:drawing>` trong `document.xml`, tra `r:embed` qua tệp quan hệ.
 * 2. Giữ chỗ. Một EMF hay một shape vẫn để lại dấu `[ảnh]` trong chữ; bỏ hẳn
 *    nó khỏi danh sách thì mọi ảnh phía sau lệch số. Nó được giữ chỗ, để chỗ
 *    gọi nói được "ảnh 3 ở định dạng không đọc được".
 *
 * Ảnh ở đầu/chân trang KHÔNG có ở đây: chúng thường là logo, và dấu `[ảnh]` của
 * chúng nằm SAU phần thân trong chữ, nên không làm lệch số của phần thân.
 */
export async function extractDocxBodyImages(data: Buffer): Promise<DocxBodyImage[]> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(data);
  } catch (error) {
    await logError("docx/đọc ảnh theo thứ tự", error);
    return [];
  }

  const main = zip.file("word/document.xml");
  if (!main) return [];
  const xml = await main.async("string");
  const body = /<w:body(?:\s[^>]*)?>([\s\S]*)<\/w:body>/.exec(xml)?.[1] ?? xml;

  // rId → đường dẫn tệp trong zip. Target là đường dẫn TƯƠNG ĐỐI với `word/`.
  const targets = new Map<string, string>();
  const rels = zip.file("word/_rels/document.xml.rels");
  if (rels) {
    for (const match of (await rels.async("string")).matchAll(/<Relationship\b[^>]*>/g)) {
      const id = /\bId="([^"]+)"/.exec(match[0])?.[1];
      const target = /\bTarget="([^"]+)"/.exec(match[0])?.[1];
      if (id && target) targets.set(id, target.startsWith("/") ? target.slice(1) : `word/${target}`);
    }
  }

  const out: DocxBodyImage[] = [];
  // Cùng mẫu với `textOf`, để số phần tử khớp đúng số dấu `[ảnh]` của phần thân.
  for (const match of body.matchAll(/<w:drawing[ >][\s\S]*?<\/w:drawing>/g)) {
    const embed = /\br:embed="([^"]+)"/.exec(match[0])?.[1];
    const path = embed ? targets.get(embed) : undefined;
    const file = path ? zip.file(path) : null;
    if (!path || !file) {
      out.push({ kind: "missing" });
      continue;
    }
    const dot = path.lastIndexOf(".");
    const extension = dot === -1 ? "" : path.slice(dot).toLowerCase();
    const mediaType = READABLE_IMAGE_EXTENSIONS[extension];
    if (!mediaType) {
      out.push({ kind: "unsupported", extension });
      continue;
    }
    out.push({ kind: "image", data: Buffer.from(await file.async("nodebuffer")), mediaType });
  }
  return out;
}
