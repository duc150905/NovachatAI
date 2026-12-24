import sharp from "sharp";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { logError } from "./error-log";
import type { MessageAttachment } from "@/db/schema";
import { createClient } from "@/lib/supabase/server";
import { isFileUIPart, type UIMessage } from "ai";
import { attachmentSource, pathFromAttachmentHref } from "./attachment-source";
import { DOCX_MEDIA_TYPE, extractDocxImages, extractDocxText } from "./docx-text";
import { preparePdfForLocalModel } from "./pdf-text";
import {
  prepareDocxForLocalModel,
  shrinkForLocalModel,
  type LocalDocument,
} from "./local-attachments";
import { type DocumentSearch, excerptsForTurn, type TurnFile } from "./rag/turn";
import { ATTACHMENTS_BUCKET } from "./storage-paths";

/**
 * Lấy BYTES THẬT của tệp đính kèm, cho hai bộ xuất PDF và Word.
 *
 * Khác `attachment-source.ts`: tệp đó trả lời "thứ này nằm ở đâu" và chạy được
 * cả ở client. Tệp này đi lấy nội dung về, nên nó CHỈ được import từ server.
 *
 * KHÔNG dùng gói `server-only` để canh điều đó, dù đó là cách Next khuyến nghị:
 * dự án chưa có gói ấy và không nơi nào khác dùng, nên thêm một dependency chỉ
 * để dựng một hàng rào là không cân xứng. Thứ thật sự canh là `Buffer` và
 * `createClient` của server ở dưới — kéo tệp này vào một component `"use client"`
 * sẽ vỡ ngay khi build.
 *
 * Vì sao hai bộ xuất cần bytes chứ không cần URL: `@react-pdf/renderer` nhận
 * `{ data: Buffer, format }`, còn `ImageRun` của docx nhận `data: Buffer`. Đưa
 * cho chúng một địa chỉ `/api/attachments/...` là vô nghĩa — không ai ở đó đi
 * theo một đường dẫn tương đối, và kể cả có thì nó cũng không mang theo phiên
 * đăng nhập của người đang xuất tệp.
 */

/**
 * Trần TỔNG dung lượng đính kèm đưa vào một bản xuất, dùng chung cho cả PDF lẫn
 * Word — và cũng là ngân sách tải về ở `downloadStoredAttachments`.
 *
 * Một nguồn duy nhất vì ba con số này phải bằng nhau: tải về nhiều hơn mức
 * nhúng được là phí, tải ít hơn là ảnh biến mất khỏi tài liệu mà không ai hiểu
 * vì sao. Trước đây hai bộ xuất mỗi bên tự khai một hằng 10MB riêng.
 */
export const MAX_EMBEDDED_IMAGE_BYTES = 10 * 1024 * 1024;

/** data URL → Buffer. null nếu chuỗi không đúng dạng. */
function dataUrlToBuffer(url: string): Buffer | null {
  const comma = url.indexOf(",");
  if (!url.startsWith("data:") || comma === -1) return null;
  try {
    return Buffer.from(url.slice(comma + 1), "base64");
  } catch {
    return null;
  }
}


/**
 * Bytes đã sẵn sàng để nhúng, kèm kiểu THẬT của chúng.
 *
 * `mediaType` ở đây có thể KHÁC `attachment.mediaType`: một tệp webp được đổi
 * sang PNG trước khi nhúng, nên hàng lưu vẫn ghi "image/webp" còn bytes thì đã
 * là PNG. Bộ dựng phải đọc trường này chứ không đọc trường trong hàng, nếu
 * không nó sẽ khai sai định dạng cho react-pdf và docx.
 */
export type PreparedAttachment = {
  data: Buffer;
  mediaType: string;
};

/**
 * Định dạng mà cả hai bộ xuất nhúng thẳng được, không cần đổi gì.
 *
 * react-pdf nhận PNG và JPEG; `ImageRun` của docx cũng vậy. webp thì KHÔNG bên
 * nào đọc được — nhưng nó lại nằm trong ACCEPTED_FILE_TYPES, nên nạp lên được,
 * hiện trên màn hình được, rồi âm thầm thành một dòng chữ trong tài liệu.
 * Người dùng chỉ phát hiện sau khi đã gửi file cho người khác.
 */
const EMBEDDABLE_DIRECTLY = ["image/png", "image/jpeg"];

/**
 * Những kiểu mà NỘI DUNG là chữ, nên đưa thẳng vào tài liệu được.
 *
 * Khác ảnh (phải nhúng) và khác PDF (không nhét được vào một PDF khác): với ba
 * kiểu này không có gì cản trở cả, chỉ là trước đây chưa ai viết. Bản xuất bỏ
 * chúng đi là tự tạo một lỗ thủng ở đúng chỗ người dùng từng đính kèm gì đó.
 */
export const INLINABLE_TEXT_TYPES = ["text/plain", "text/markdown", "text/csv"];

/**
 * Chuẩn bị bytes cho MODEL.
 *
 * Khác `prepareForEmbedding` (dành cho tài liệu xuất ra) ở đúng một chỗ, và đó
 * là chỗ đã từng làm hỏng mọi thứ: "dùng được" ở đây rộng hơn nhiều. Gemini đọc
 * PDF, ảnh, webp, văn bản — cứ đưa bytes thô.
 *
 * Riêng `.docx` thì KHÔNG đưa thẳng: tài liệu Gemini chỉ ghi `application/pdf`
 * và `text/plain` là kiểu tài liệu được hỗ trợ, còn khả năng đọc DOCX chỉ tồn
 * tại như hành vi không được tài liệu hoá. Nên server bóc chữ ra rồi gửi dưới
 * dạng `text/plain` — đi đúng con đường có cam kết.
 *
 * Bóc không được thì trả null và file part bị bỏ hẳn: để lại một tệp model
 * không đọc nổi còn tệ hơn, vì nó sẽ trả lời như thể đã đọc.
 */
export async function prepareForModel(
  data: Buffer,
  mediaType: string
): Promise<PreparedAttachment | null> {
  if (mediaType !== DOCX_MEDIA_TYPE) return { data, mediaType };

  const text = await extractDocxText(data);
  if (text === null) return null;
  return { data: Buffer.from(text, "utf8"), mediaType: "text/plain" };
}

/**
 * Trần dung lượng ảnh lấy ra từ MỘT tệp Word để gửi lên model.
 *
 * Bucket đã chặn mỗi tệp ở 5MB nên đây chỉ là lưới đỡ; nó tồn tại để một tài
 * liệu nhồi hàng chục ảnh không nuốt trọn hạn mức token của cả lượt chat.
 */
const MAX_DOCX_IMAGE_BYTES = 4 * 1024 * 1024;

/**
 * Một tệp Word nở ra thành NHIỀU phần cho model: chữ, rồi các ảnh bên trong.
 *
 * VÌ SAO KHÔNG CHỈ LÀ CHỮ: một tài liệu Word có thể không có chữ nào. Người
 * dùng thật gửi lên một tệp 843 KB mà `document.xml` chỉ 7.996 byte, không một
 * `<w:t>`, và năm `<w:drawing>` — toàn bộ nội dung là năm tấm JPEG dán vào.
 * Bóc chữ ra được đúng "[ảnh][ảnh][ảnh][ảnh][ảnh]", và model trả lời "bạn chưa
 * đính kèm tệp Word nào".
 *
 * Gemini đọc ảnh được, nên đưa ảnh lên là cách duy nhất để nó đọc được loại
 * tài liệu ấy. Dấu `[ảnh]` trong phần chữ nhờ vậy cũng có nghĩa hơn: nó chỉ
 * đúng chỗ tấm ảnh đứng, và tấm ảnh thì model đang cầm.
 */
export async function prepareDocxForModel(
  data: Buffer
): Promise<{ text: string | null; images: PreparedAttachment[] }> {
  const text = await extractDocxText(data);

  const images: PreparedAttachment[] = [];
  let total = 0;
  for (const image of await extractDocxImages(data)) {
    if (total + image.data.length > MAX_DOCX_IMAGE_BYTES) break;
    total += image.data.length;
    images.push(image);
  }

  return { text, images };
}

/**
 * Trần số ký tự đưa vào tài liệu cho MỘT tệp văn bản.
 *
 * Một CSV vài megabyte đổ thẳng vào sẽ thành hàng chục nghìn dòng và làm Word
 * không mở nổi. Cắt — nhưng chỗ gọi phải NÓI RÕ là đã cắt: im lặng cắt bớt là
 * để người đọc tin rằng đó là toàn bộ nội dung.
 */
export const MAX_INLINED_TEXT_CHARS = 4000;

/**
 * Bytes của một tệp văn bản thành chuỗi đọc được, hoặc null.
 *
 * Trả null khi nội dung có byte NUL: đó là dấu hiệu chắc chắn của một tệp nhị
 * phân bị khai nhầm kiểu, và đổ nó ra dạng chữ sẽ rải ký tự vô nghĩa khắp tài
 * liệu. Thà lui về dòng chỉ-ghi-tên.
 */
export function decodeTextAttachment(
  data: Buffer
): { text: string; truncated: boolean } | null {
  if (data.includes(0)) return null;

  const full = data.toString("utf8");
  if (full.length <= MAX_INLINED_TEXT_CHARS) {
    return { text: full, truncated: false };
  }
  return { text: full.slice(0, MAX_INLINED_TEXT_CHARS), truncated: true };
}

/**
 * Đưa bytes về một định dạng nhúng được, hoặc null nếu không đưa được.
 *
 * PNG và JPEG đi qua NGUYÊN VẸN — không cho qua sharp, vì giải mã rồi mã hoá
 * lại vừa tốn thời gian vừa làm ảnh xấu đi mà chẳng đổi lấy gì.
 *
 * Trả null thay vì ném lỗi: `sharp` là thư viện native, và nó vắng mặt hoặc
 * hỏng nhị phân trên một máy khác là chuyện có thật. Khi đó tệp phải rơi vào
 * nhánh chữ thay thế mà cả hai bộ xuất đã có sẵn, chứ không được kéo đổ cả bản
 * xuất vì một tấm ảnh.
 */
async function prepareForEmbedding(
  data: Buffer,
  mediaType: string
): Promise<PreparedAttachment | null> {
  if (EMBEDDABLE_DIRECTLY.includes(mediaType)) {
    return { data, mediaType };
  }

  // Tệp văn bản đi qua nguyên vẹn: bytes CHÍNH LÀ nội dung, không phải đổi gì.
  if (INLINABLE_TEXT_TYPES.includes(mediaType)) {
    return { data, mediaType };
  }

  // Word: bóc chữ rồi đi tiếp như một tệp văn bản, nên bản xuất chứa nội dung
  // thật chứ không chỉ cái tên.
  if (mediaType === DOCX_MEDIA_TYPE) {
    const text = await extractDocxText(data);
    return text === null ? null : { data: Buffer.from(text, "utf8"), mediaType: "text/plain" };
  }

  if (mediaType !== "image/webp") return null;

  try {
    return { data: await sharp(data).png().toBuffer(), mediaType: "image/png" };
  } catch (error) {
    await logError("attachments/webp sang PNG", error);
    return null;
  }
}

/**
 * Tải trước những tệp nằm trên Storage, trả về map theo đường dẫn.
 *
 * Tải TRƯỚC rồi mới dựng tài liệu, thay vì tải khi gặp: `ChatDocument` của bản
 * PDF là một component React, tức là đồng bộ — không có chỗ nào để `await` vào
 * giữa lúc render. Cả hai bộ xuất vì vậy nhận sẵn một map.
 *
 * `budgetBytes` là trần TỔNG. Nó không phải để tiết kiệm băng thông mà để giữ
 * cho tiến trình sống: một cuộc trò chuyện 500 tin nhắn có thể mang hàng trăm
 * tấm ảnh, và tải hết về bộ nhớ rồi mới nhớ ra là có trần thì đã muộn.
 *
 * Trần được kiểm SAU mỗi lượt tải, nên tổng có thể vượt tối đa một tệp. Chấp
 * nhận được vì bucket đã chặn cứng 5MB mỗi tệp (xem docs/supabase-storage-setup.sql),
 * và đổi lại là không phải tin vào `attachment.bytes` — một con số do lượt ghi
 * trước điền vào và có thể sai hoặc thiếu ở dữ liệu cũ.
 *
 * Dùng client Supabase CỦA NGƯỜI ĐANG ĐĂNG NHẬP, không phải một khoá mạnh: nhờ
 * vậy policy `attachments_owner_select` vẫn là thứ quyết định, và bản xuất
 * không thể nhúng tấm ảnh mà chính người đó không có quyền xem.
 *
 * TRẢ VỀ BYTES THÔ — không lọc, không đổi định dạng.
 *
 * Đây là bài học đã trả giá. Trước đây hàm này tự gọi `prepareForEmbedding`,
 * tức là nó trả lời câu hỏi "nhúng vào tài liệu được không". Nhưng nó còn được
 * dùng cho đường nạp bytes lên MODEL, mà ở đó câu hỏi hoàn toàn khác: Gemini
 * đọc PDF được, còn Word thì không. Hệ quả là mọi tệp PDF bị lặng lẽ loại khỏi
 * phần gửi cho model — người dùng đính một file rồi hỏi "tóm tắt giúp" và nhận
 * về câu trả lời không hề nhắc tới nó.
 *
 * Việc lọc và đổi định dạng giờ nằm ở `prepareAttachmentsForDocument`, đúng
 * chỗ nó thuộc về. Đừng gộp lại.
 */
export async function downloadStoredAttachments(
  attachments: MessageAttachment[],
  budgetBytes: number
): Promise<Map<string, PreparedAttachment>> {
  // Giữ kèm mediaType: cần nó để biết tấm nào phải đổi định dạng.
  const wanted = new Map<string, string>();
  for (const attachment of attachments) {
    const source = attachmentSource(attachment);
    // `attachmentSource` đã loại đường dẫn hỏng, nên không có gì tự chế lọt tới
    // lượt gọi Storage bên dưới.
    if (source?.kind !== "stored") continue;
    if (!wanted.has(source.path)) wanted.set(source.path, attachment.mediaType);
  }

  const paths = [...wanted.keys()];
  const result = new Map<string, PreparedAttachment>();
  if (paths.length === 0) return result;

  const supabase = await createClient();
  let total = 0;

  for (const path of paths) {
    // Dừng NGAY khi đã đủ. Tải nốt "cho biết" là đúng thứ trần này sinh ra để
    // tránh.
    if (total >= budgetBytes) break;

    const { data, error } = await supabase.storage.from(ATTACHMENTS_BUCKET).download(path);
    if (error || !data) {
      // Một tệp hỏng KHÔNG được làm hỏng cả bản xuất. Người dùng thà nhận tài
      // liệu thiếu đúng một tấm ảnh còn hơn nhận lỗi 500.
      await logError("attachments/tải cho bản xuất", error ?? new Error("Storage trả về rỗng"), {
        detail: `path=${path}`,
      });
      continue;
    }

    const raw = Buffer.from(await data.arrayBuffer());
    result.set(path, { data: raw, mediaType: wanted.get(path) ?? "" });
    total += raw.length;
  }

  return result;
}

/**
 * Dung lượng thật của các object, đọc từ metadata — KHÔNG tải nội dung về.
 *
 * Dùng cho trần 15MB mỗi tin nhắn trong api/chat/route.ts. Ở đó phải biết dung
 * lượng TRƯỚC khi quyết định nhận hay từ chối, mà tải về rồi mới từ chối thì
 * đúng là thứ cái trần ấy sinh ra để tránh: mười tệp 5MB là 50MB đi qua mạng
 * chỉ để bị vứt đi.
 *
 * Đọc qua Drizzle (vai `postgres`, BYPASSRLS) nên nó KHÔNG tự kiểm quyền. Chỗ
 * gọi phải lọc `isPathOwnedBy` trước — xem api/chat/route.ts.
 *
 * Không tin `attachment.bytes` do client gửi lên: con số đó nằm trong tay người
 * gửi, và cả trần lẫn cửa sổ lịch sử đều dựa vào nó.
 */
export async function storedObjectSizes(paths: string[]): Promise<Map<string, number>> {
  const sizes = new Map<string, number>();
  if (paths.length === 0) return sizes;

  const rows = await db.execute<{ name: string; size: string | number | null }>(sql`
    select name, metadata->>'size' as size
    from storage.objects
    where bucket_id = ${ATTACHMENTS_BUCKET}
      and name in (${sql.join(
        paths.map((path) => sql`${path}`),
        sql`, `
      )})
  `);

  for (const row of rows) {
    const size = Number(row.size);
    if (Number.isFinite(size)) sizes.set(row.name, size);
  }
  return sizes;
}

/**
 * Bytes của MỘT tệp đính kèm, quy cả hai dạng về cùng một thứ.
 *
 * null nghĩa là không dùng được — hoặc data URL hỏng, hoặc tệp Storage chưa tải
 * về được (lỗi mạng, hoặc đã chạm trần). Cả hai bộ xuất đều có sẵn nhánh thay
 * ảnh bằng một dòng chữ cho trường hợp này.
 */
export function attachmentBuffer(
  attachment: MessageAttachment,
  storedBytes: Map<string, PreparedAttachment>
): PreparedAttachment | null {
  const source = attachmentSource(attachment);
  if (source === null) return null;
  if (source.kind === "stored") return storedBytes.get(source.path) ?? null;

  // Dạng data URL không đi qua bước chuẩn bị ở trên (nó không cần tải về), nên
  // chỉ nhúng được nếu vốn đã ở định dạng nhúng thẳng. Sau bước chuyển đổi dữ
  // liệu cũ thì `messages` không còn hàng nào ở dạng này, nhưng luật vẫn phải
  // đúng: kiểu ghi trong hàng chính là kiểu của bytes.
  const passthrough = [...EMBEDDABLE_DIRECTLY, ...INLINABLE_TEXT_TYPES];
  if (!passthrough.includes(attachment.mediaType)) return null;
  const data = dataUrlToBuffer(source.url);
  return data === null ? null : { data, mediaType: attachment.mediaType };
}

/**
 * Đổi mọi file part dạng Storage thành data URL, để model NHÌN THẤY được ảnh.
 *
 * VÌ SAO CẦN: sau khi đường ghi chuyển sang upload, file part mà client gửi lên
 * mang địa chỉ `/api/attachments/...`. Gemini không đi theo địa chỉ đó — nó là
 * đường dẫn tương đối của app, và kể cả tuyệt đối thì cũng không mang theo
 * phiên đăng nhập để qua được policy. Không có bước này, mọi ảnh vừa nạp lên
 * đều bị `isSafeAttachmentUrl` loại khỏi phần gửi cho model, và người dùng đính
 * ảnh vào để hỏi thì nhận về một câu trả lời bịa.
 *
 * Chạy SAU cửa sổ lịch sử, không phải trước: cửa sổ đã bỏ bớt ảnh cũ, nên chỉ
 * những tấm thật sự đi lên model mới tốn một lượt tải.
 *
 * Tệp tải không về thì file part bị BỎ HẲN, chứ không để lại một địa chỉ mà
 * model không mở được. Ít nhất câu hỏi vẫn tới nơi, chỉ thiếu ảnh.
 */
type FilePart = Extract<UIMessage["parts"][number], { type: "file" }>;

function dataUrl(mediaType: string, data: Buffer): string {
  return `data:${mediaType};base64,${data.toString("base64")}`;
}

/** Tài liệu đã chuẩn bị → các part: khối chữ, rồi từng cặp (nhãn, ảnh). */
function documentParts(part: FilePart, doc: LocalDocument): UIMessage["parts"] {
  const out: UIMessage["parts"] = [];
  if (doc.text !== null) {
    out.push({ ...part, mediaType: "text/plain", url: dataUrl("text/plain", Buffer.from(doc.text, "utf8")) });
  }
  for (const image of doc.images) {
    out.push({ type: "text", text: image.label });
    out.push({ ...part, mediaType: image.mediaType, url: dataUrl(image.mediaType, image.data) });
  }
  return out;
}

/**
 * Dòng thay cho một tệp không đọc được. Bỏ tệp trong im lặng thì model trả lời
 * như thể người dùng chưa đính kèm gì, hoặc bịa ra nội dung.
 */
function unreadableFileNote(part: FilePart): UIMessage["parts"][number] {
  const name = part.filename ? ` "${part.filename}"` : "";
  return {
    type: "text",
    text: `[Người dùng có đính kèm tệp${name} nhưng hệ thống không đọc được nội dung. Hãy nói rõ điều đó, đừng đoán trong tệp có gì.]`,
  };
}

/**
 * Một tệp, chuẩn bị riêng cho model tự host. `null` nghĩa là "không có cách
 * riêng cho tệp này", và chỗ gọi đi tiếp con đường chung.
 *
 * - Word: chữ đã đánh số ảnh, cắt ở trần chung; ảnh theo đúng thứ tự trong tài
 *   liệu, kèm nhãn (`prepareDocxForLocalModel`).
 * - PDF: chữ từng trang, trang được nhắc tên lên trước; ảnh chụp vài trang có
 *   hình (`preparePdfForLocalModel`). PDF hỏng → `null`, part PDF được giữ và
 *   `localModelMessages` đổi nó thành dòng ghi chú "không đọc được".
 * - Ảnh: thu nhỏ nếu quá lớn. Ảnh sharp không đọc nổi thành dòng ghi chú.
 */
async function localPartsFor(
  part: FilePart,
  raw: PreparedAttachment,
  question: string
): Promise<UIMessage["parts"] | null> {
  if (raw.mediaType === DOCX_MEDIA_TYPE) {
    const doc = await prepareDocxForLocalModel(raw.data, part.filename);
    const parts = doc ? documentParts(part, doc) : [];
    return parts.length > 0 ? parts : [unreadableFileNote(part)];
  }
  if (raw.mediaType === "application/pdf") {
    const doc = await preparePdfForLocalModel(raw.data, part.filename, question);
    return doc ? documentParts(part, doc) : null;
  }
  if (raw.mediaType.startsWith("image/")) {
    const shrunk = await shrinkForLocalModel(raw.data, raw.mediaType);
    if (!shrunk) {
      const name = part.filename ? `"${part.filename}" ` : "";
      return [{ type: "text", text: `[Người dùng có đính kèm ảnh ${name}nhưng ảnh bị hỏng hoặc ở định dạng không đọc được.]` }];
    }
    return [{ ...part, mediaType: shrunk.mediaType, url: dataUrl(shrunk.mediaType, shrunk.data) }];
  }
  return null;
}

type FilePartsOptions = {
  /**
   * Chuẩn bị cho model TỰ HOST (xem `localPartsFor`). Bỏ trống cho Gemini:
   * Gemini đọc PDF gốc kể cả bảng và hình, có ngữ cảnh rộng hơn nhiều, nên
   * bóc chữ, cắt bớt hay chụp trang cho nó là tự tay làm mất thông tin.
   *
   * `question` là câu hỏi của lượt này — PDF dùng nó để biết trang nào được
   * nhắc tới, và câu hỏi có nói về hình ảnh hay không.
   */
  forLocalModel?: { question: string };
  /**
   * Tệp dài thì chỉ gửi các đoạn liên quan tới câu hỏi (`src/lib/rag/`). Thiếu nó
   * thì model tự host nhận tệp dài bị cắt từ đầu, còn Gemini nhận nguyên tệp.
   */
  search?: DocumentSearch;
};

/**
 * Bytes của MỘT tệp → các part model nhận được. Tách khỏi `inlineStoredFileParts`
 * để script chấm điểm (`eval/`) đưa tệp trên đĩa đi qua đúng đường này: viết lại
 * ở đó thì điểm số nói về một thứ khác app.
 */
export async function filePartsForModel(
  part: FilePart,
  raw: PreparedAttachment,
  options: FilePartsOptions
): Promise<UIMessage["parts"]> {
  if (options.forLocalModel) {
    const local = await localPartsFor(part, raw, options.forLocalModel.question);
    if (local) return local;
  }

  // Word nở ra thành nhiều phần: chữ, rồi từng tấm ảnh bên trong. Đây là
  // chỗ một file part sinh ra nhiều part, và nó cần thiết vì một
  // tài liệu Word có thể hoàn toàn không có chữ.
  if (raw.mediaType === DOCX_MEDIA_TYPE) {
    const { text, images } = await prepareDocxForModel(raw.data);
    if (text === null) return [unreadableFileNote(part)];

    const parts: UIMessage["parts"] = [];
    // Chỉ gửi phần chữ khi nó thật sự có nội dung: một chuỗi toàn dấu
    // "[ảnh]" không nói gì cả, và chính nó là thứ khiến model kết luận
    // rằng chẳng có tệp nào được đính kèm.
    if (text.replace(/\[ảnh\]/g, "").trim().length > 0) {
      parts.push({ ...part, mediaType: "text/plain", url: dataUrl("text/plain", Buffer.from(text, "utf8")) });
    }
    for (const image of images) {
      parts.push({ ...part, mediaType: image.mediaType, url: dataUrl(image.mediaType, image.data) });
    }
    return parts;
  }

  const prepared = await prepareForModel(raw.data, raw.mediaType);
  if (!prepared) return [];
  // Dùng kiểu của BYTES, không phải kiểu ghi trong part.
  return [{ ...part, mediaType: prepared.mediaType, url: dataUrl(prepared.mediaType, prepared.data) }];
}

export async function inlineStoredFileParts(
  messages: UIMessage[],
  budgetBytes: number,
  options: FilePartsOptions = {}
): Promise<UIMessage[]> {
  const referenced: MessageAttachment[] = [];
  for (const message of messages) {
    for (const part of message.parts) {
      if (!isFileUIPart(part)) continue;
      const path = pathFromAttachmentHref(part.url);
      if (path) referenced.push({ mediaType: part.mediaType, path });
    }
  }

  if (referenced.length === 0) return messages;

  return inlineFileParts(messages, await downloadStoredAttachments(referenced, budgetBytes), options);
}

/** Những tệp có bytes trong tay, mỗi tệp một lần, theo thứ tự trong cuộc trò chuyện. */
function turnFiles(messages: UIMessage[], bytes: Map<string, PreparedAttachment>): TurnFile[] {
  const files = new Map<string, TurnFile>();
  for (const message of messages) {
    const own: TurnFile[] = message.parts.filter(isFileUIPart).flatMap((part) => {
      const path = pathFromAttachmentHref(part.url);
      const raw = path ? bytes.get(path) : undefined;
      return path && raw ? [{ ...raw, path, filename: part.filename, latest: true }] : [];
    });
    if (own.length === 0) continue;
    for (const file of files.values()) file.latest = false;
    for (const file of own) files.set(file.path, file);
  }
  return [...files.values()];
}

/**
 * Nửa sau của `inlineStoredFileParts`, khi đã có bytes. Tách ra để bộ chấm điểm
 * (`eval/`) đưa tệp trên đĩa qua đúng đường này.
 */
export async function inlineFileParts(
  messages: UIMessage[],
  bytes: Map<string, PreparedAttachment>,
  options: FilePartsOptions
): Promise<UIMessage[]> {
  const excerpts = options.search
    ? await excerptsForTurn(turnFiles(messages, bytes), options.search)
    : new Map<string, LocalDocument>();

  return Promise.all(
    messages.map(async (message) => {
    // Dựng mảng tường minh thay vì flatMap: kiểu `parts` là một union rất rộng,
    // và flatMap trả về union CỦA CÁC MẢNG, thứ TypeScript không thu gọn lại
    // được. Vòng lặp với một biến đã khai kiểu thì không gặp chuyện đó.
    const parts: UIMessage["parts"] = [];

    for (const part of message.parts) {
      if (!isFileUIPart(part)) {
        parts.push(part);
        continue;
      }

      const path = pathFromAttachmentHref(part.url);
      if (!path) {
        parts.push(part);
        continue;
      }

      const raw = bytes.get(path);
      // Tải không về thì không giữ lại một địa chỉ model không mở được.
      if (!raw) {
        parts.push(unreadableFileNote(part));
        continue;
      }

      const excerpt = excerpts.get(path);
      parts.push(...(excerpt ? documentParts(part, excerpt) : await filePartsForModel(part, raw, options)));
    }

      return { ...message, parts };
    })
  );
}

/**
 * Tải bytes RỒI chuẩn bị chúng cho một tài liệu — dùng cho hai bộ xuất.
 *
 * Tách khỏi `downloadStoredAttachments` vì hai đường có hai định nghĩa khác
 * nhau về "dùng được":
 *
 *   model     — Gemini đọc được PDF, webp, ảnh, văn bản. Cứ đưa bytes thô.
 *   tài liệu  — react-pdf và docx chỉ đọc PNG/JPEG; webp phải đổi, PDF thì
 *               không có cách nào nhét vào.
 *
 * Gộp hai thứ này làm một là lỗi đã xảy ra một lần rồi, và biểu hiện của nó
 * không nằm ở chỗ bị sửa: file PDF biến mất khỏi phần gửi cho model.
 */
export async function prepareAttachmentsForDocument(
  attachments: MessageAttachment[],
  budgetBytes: number
): Promise<Map<string, PreparedAttachment>> {
  const raw = await downloadStoredAttachments(attachments, budgetBytes);
  const prepared = new Map<string, PreparedAttachment>();

  for (const [path, entry] of raw) {
    const ready = await prepareForEmbedding(entry.data, entry.mediaType);
    // Không đưa vào tài liệu được thì bỏ hẳn — bộ dựng sẽ rơi vào nhánh chữ
    // thay thế vốn đã có sẵn.
    if (ready) prepared.set(path, ready);
  }

  return prepared;
}
