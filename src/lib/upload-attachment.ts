import type { FileUIPart } from "ai";
import { createClient } from "@/lib/supabase/client";
import { isAcceptedFileType } from "./attachments";
import { attachmentHref } from "./attachment-source";
import { ATTACHMENTS_BUCKET, buildAttachmentPath } from "./storage-paths";
import { reportError } from "./report-error";

/** Tệp này làm vượt mức 50 MB trong 24 giờ. Lớp riêng vì đây là chuyện bình thường, không phải lỗi cần ghi. */
export class UploadQuotaError extends Error {
  constructor() {
    super("Tệp này làm bạn vượt mức 50 MB trong 24 giờ. Hãy thử tệp nhỏ hơn, hoặc thử lại sau.");
  }
}

/**
 * Storage từ chối vì policy. Ở đây điều đó chỉ còn một nghĩa là hết mức: đường dẫn
 * luôn do `buildAttachmentPath` dựng trong thư mục của chính người đang đăng nhập.
 */
function isPolicyRefusal(error: { message: string }): boolean {
  // So theo câu chữ, không theo mã 403: phiên hết hạn cũng trả 403.
  return /row-level security/i.test(error.message);
}

/**
 * Nạp tệp đính kèm lên Storage TỪ TRÌNH DUYỆT, trả về file part để gửi kèm
 * tin nhắn.
 *
 * Thay cho `FileReader` + data URL. Đường cũ nhét toàn bộ nội dung tệp vào
 * chính hàng tin nhắn, nên mở lại một đoạn chat cũ là kéo về từng ấy megabyte,
 * mỗi lần.
 *
 * NẠP THẲNG TỪ TRÌNH DUYỆT LÊN SUPABASE, không đi qua server của app. Tệp
 * không phải chạy vòng qua một route Next chỉ để được chuyển tiếp, và policy
 * `attachments_insert_own` vẫn là thứ quyết định — nó đòi đoạn đầu của đường
 * dẫn đúng bằng `auth.uid()`, nên không ai nạp được tệp vào thư mục người khác
 * dù có tự ghép request.
 *
 * Lấy `userId` MỘT LẦN cho cả lô: `auth.getUser()` của client trình duyệt là
 * một lượt gọi mạng, và gọi nó cho từng tệp trong mười tệp là mười lượt thừa.
 */
export async function uploadAttachments(
  files: File[],
  chatId: string
): Promise<FileUIPart[]> {
  if (files.length === 0) return [];

  // Kiểm kiểu TRƯỚC khi chạm mạng. Client đã lọc từ lúc chọn tệp
  // (attachments.ts), nhưng đây là chỗ cuối cùng còn nói được câu tiếng Việt
  // tử tế — để lọt xuống thì bucket từ chối bằng một thông báo của Supabase.
  for (const file of files) {
    if (!isAcceptedFileType(file.type)) {
      throw new Error(`Không hỗ trợ loại tệp: ${file.type || "không rõ"}`);
    }
  }

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    throw new Error("Phiên đăng nhập đã hết hạn. Hãy tải lại trang.");
  }

  const parts: FileUIPart[] = [];

  for (const file of files) {
    const path = buildAttachmentPath(user.id, chatId, file.type);

    const { error } = await supabase.storage
      .from(ATTACHMENTS_BUCKET)
      .upload(path, file, { contentType: file.type });

    if (error) {
      if (isPolicyRefusal(error)) throw new UploadQuotaError();
      // NÉM LỖI, không trả về một part trỏ tới tệp không tồn tại. Nuốt lỗi ở
      // đây nghĩa là tin nhắn vẫn gửi đi và tấm ảnh vỡ vĩnh viễn trong lịch sử,
      // không có gì nói cho ai biết vì sao.
      reportError("tải tệp lên Storage", error ?? new Error(`Storage từ chối ${path}`));
      throw new Error(`Không tải lên được "${file.name}". Hãy thử lại.`);
    }

    // Ghép địa chỉ bằng CHÍNH `attachmentHref`, không tự nối chuỗi: server dùng
    // `pathFromAttachmentHref` để lấy lại đường dẫn, và hai hàm đó là một cặp.
    // Tự nối ở đây là mở đường cho hai bên lệch nhau — biểu hiện sẽ là tệp nạp
    // lên thành công nhưng hàng lưu xuống trỏ vào hư không.
    const url = attachmentHref({ mediaType: file.type, path });
    if (!url) {
      throw new Error(`Không tải lên được "${file.name}". Hãy thử lại.`);
    }

    parts.push({
      type: "file",
      mediaType: file.type,
      filename: file.name,
      url,
    });
  }

  return parts;
}
