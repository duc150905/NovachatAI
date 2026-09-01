import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { sharedChats } from "@/db/schema";
import MarkdownContent from "@/components/chat/markdown-content";
import type { Metadata } from "next";
import type { MessageAttachment } from "@/db/schema";
import { attachmentHref } from "@/lib/attachment-source";
import SearchEntryPoint from "@/components/chat/search-entry-point";

// Trang công khai KHÔNG được lập chỉ mục. Gửi link cho một người không có nghĩa
// là muốn cả thế giới tra ra — ChatGPT từng để hàng nghìn đoạn chat riêng tư bị
// tìm thấy trên Google đúng vì thiếu dòng này.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function SharedChatPage({
  params,
}: {
  params: Promise<{ shareId: string }>;
}) {
  const { shareId } = await params;

  // Chặn trước khi chạm database: cột id là kiểu uuid, nên so nó với một chuỗi
  // bậy sẽ khiến Postgres ném lỗi kiểu và trang trả 500 thay vì 404. Ai gõ bừa
  // vào thanh địa chỉ cũng dựng được một trang lỗi 500 — vừa xấu, vừa nói cho
  // họ biết chuỗi nào là "sai định dạng" còn chuỗi nào là "đúng dạng nhưng
  // không tồn tại", tức lộ ra một chút thông tin để dò.
  const isUuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(shareId);
  if (!isUuid) notFound();

  // Không có bộ lọc theo user: đây chính là chỗ trang trở thành công khai. Thứ
  // bảo vệ nó là mã link 122 bit không đoán ra được.
  const [share] = await db
    .select()
    .from(sharedChats)
    .where(eq(sharedChats.id, shareId))
    .limit(1);

  // Link đã xoá và link chưa từng tồn tại phải nhìn GIỐNG HỆT nhau, để không ai
  // dò được sự tồn tại của một link bằng cách đọc thông báo lỗi.
  if (!share) notFound();

  return (
    <div className="min-h-screen bg-nc-main" style={{ color: "var(--nc-msg-text)" }}>
      <div className="mx-auto w-full max-w-3xl px-4 py-10">
        <header className="mb-8 border-b pb-5" style={{ borderColor: "var(--nc-divider)" }}>
          <h1 className="text-2xl font-semibold tracking-tight">{share.title}</h1>
          {/* Chỉ tiêu đề và ngày. KHÔNG hiện email, tên hay ảnh đại diện của
              người chia sẻ — trang này ra thế giới, còn danh tính của họ không
              phải thứ họ chọn chia sẻ. */}
          <p className="mt-1.5 text-[13px]" style={{ color: "var(--nc-sb-muted)" }}>
            Chia sẻ ngày {share.createdAt.toLocaleDateString("vi-VN")}
          </p>
        </header>

        <div className="space-y-8">
          {share.messages.map((message) => (
            <article key={message.id}>
              <p
                className="mb-2 text-[13px] font-medium"
                style={{ color: "var(--nc-sb-muted)" }}
              >
                {message.role === "user" ? "Người dùng" : "NovaChat"}
              </p>

              {message.attachments && message.attachments.length > 0 && (
                <div className="mb-3 flex flex-wrap gap-2">
                  {message.attachments.map((file, index) => (
                    <AttachmentPreview key={index} file={file} />
                  ))}
                </div>
              )}

              <div className="text-[15px] leading-relaxed break-words">
                <MarkdownContent>{message.content}</MarkdownContent>
              </div>

              {/* Nguồn tra cứu web. Đây là BẢN CHÉP THỨ HAI của khối chip trong
                  `chat-message.tsx`, và nó có chủ ý: trang chia sẻ cố tình
                  không dùng chung ChatMessage vì ở đây không có nút phản hồi,
                  nút tạo lại hay ô sửa — gộp lại chỉ để tránh chép mười dòng
                  sẽ kéo cả bộ máy đó sang một trang công khai không đăng nhập.
                  Đổi khối này thì nhớ đổi cả bên kia. */}
              {message.sources && message.sources.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className="text-[12px]" style={{ color: "var(--nc-sb-muted)" }}>
                    Nguồn
                  </span>
                  {message.sources.map((nguon) => (
                    <a
                      key={nguon.url}
                      href={nguon.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[12px] rounded-full border px-2 py-0.5 transition-colors hover:bg-nc-popup-hover"
                      style={{ borderColor: "var(--nc-popup-border)" }}
                    >
                      {nguon.title}
                    </a>
                  ))}
                </div>
              )}

              {/* Gợi ý tìm kiếm của Google. Bản chép thứ hai của khối trong
                  `chat-message.tsx`, cùng lý do với khối nguồn ngay trên: trang
                  này cố tình không dùng chung ChatMessage. Đổi bên này thì nhớ
                  đổi cả bên kia. */}
              <SearchEntryPoint html={message.searchEntryPoint} />
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Ảnh hiện thẳng, tệp khác hiện tên.
 *
 * Đính kèm tồn tại ở HAI dạng (xem MessageAttachment), và trang này không cần
 * biết đang cầm dạng nào: `attachmentHref` quy cả hai về một địa chỉ. Data URL
 * hiện thẳng; đường dẫn Storage thành `/api/attachments/...`, và route đó ký
 * được cho cả người CHƯA ĐĂNG NHẬP nhờ policy `attachments_shared_select`.
 *
 * Người xem trang này không có phiên đăng nhập, nên toàn bộ quyền xem nằm ở
 * policy đó: nó chỉ mở những ảnh thuộc một cuộc trò chuyện đã chia sẻ VÀ có
 * trước thời điểm chia sẻ. Ảnh thêm vào sau khi link đã gửi đi thì không lọt
 * qua — xem docs/supabase-storage-setup.sql.
 *
 * Bản chụp `shared_chats` CỐ Ý không được chuyển đổi sang Storage, nên những
 * link cũ vẫn luôn là data URL và vẫn hiện y như trước.
 */
function AttachmentPreview({ file }: { file: MessageAttachment }) {
  const href = attachmentHref(file);

  if (href && file.mediaType.startsWith("image/")) {
    return (
      // Dùng <img> chứ không phải next/image: nguồn có thể là data URL nằm sẵn
      // trong database, không phải tệp mà bộ tối ưu ảnh của Next xử lý được.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={href}
        alt={file.filename ?? "Ảnh đính kèm"}
        className="max-h-64 rounded-xl border"
        style={{ borderColor: "var(--nc-divider)" }}
      />
    );
  }

  return (
    <span
      className="rounded-lg border px-2.5 py-1.5 text-[13px]"
      style={{ borderColor: "var(--nc-divider)" }}
    >
      {file.filename ?? "Tệp đính kèm"}
    </span>
  );
}
