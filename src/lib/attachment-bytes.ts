import { sql } from "drizzle-orm";
import { db } from "@/db";
import type { MessageAttachment } from "@/db/schema";
import { createClient } from "@/lib/supabase/server";
import { isFileUIPart, type UIMessage } from "ai";
import { attachmentSource, pathFromAttachmentHref } from "./attachment-source";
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
 * Trần TỔNG dung lượng ảnh nhúng vào một bản xuất, dùng chung cho cả PDF lẫn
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
 */
export async function downloadStoredAttachments(
  attachments: MessageAttachment[],
  budgetBytes: number
): Promise<Map<string, Buffer>> {
  const paths: string[] = [];
  for (const attachment of attachments) {
    const source = attachmentSource(attachment);
    // `attachmentSource` đã loại đường dẫn hỏng, nên không có gì tự chế lọt tới
    // lượt gọi Storage bên dưới.
    if (source?.kind !== "stored") continue;
    if (!paths.includes(source.path)) paths.push(source.path);
  }

  const result = new Map<string, Buffer>();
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
      console.error("Không tải được tệp đính kèm cho bản xuất:", { path, error });
      continue;
    }

    const buffer = Buffer.from(await data.arrayBuffer());
    result.set(path, buffer);
    total += buffer.length;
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
  storedBytes: Map<string, Buffer>
): Buffer | null {
  const source = attachmentSource(attachment);
  if (source === null) return null;
  if (source.kind === "stored") return storedBytes.get(source.path) ?? null;
  return dataUrlToBuffer(source.url);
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
export async function inlineStoredFileParts(
  messages: UIMessage[],
  budgetBytes: number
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

  const bytes = await downloadStoredAttachments(referenced, budgetBytes);

  return messages.map((message) => {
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

      const buffer = bytes.get(path);
      // Tải không về thì BỎ HẲN file part, không giữ lại một địa chỉ model
      // không mở được.
      if (!buffer) continue;

      parts.push({
        ...part,
        url: `data:${part.mediaType};base64,${buffer.toString("base64")}`,
      });
    }

    return { ...message, parts };
  });
}
