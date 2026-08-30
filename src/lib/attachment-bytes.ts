import type { MessageAttachment } from "@/db/schema";
import { createClient } from "@/lib/supabase/server";
import { attachmentSource } from "./attachment-source";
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
