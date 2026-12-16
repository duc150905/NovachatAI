import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import NovaLogo from "@/components/nova-logo";
import { ACCENT_FILL } from "@/lib/brand";
import {
  Copy,
  Check,
  ThumbsUp,
  ThumbsDown,
  RefreshCw,
  Pencil,
  FileText,
  FileType,
  ChevronRight,
} from "lucide-react";
import type { MessageFeedback } from "@/db/schema";
import { getModelDisplayName } from "@/lib/models";
import { useSmoothText } from "@/hooks/use-smooth-text";
import { completePartialMarkdown } from "@/lib/markdown/complete-partial-markdown";
import { messageTooLongNotice } from "@/lib/message-limits";
import { useToast } from "@/components/ui/toast";
import { copyText } from "@/lib/copy-text";
import ImageLightbox from "./image-lightbox";
import FeedbackDialog from "./feedback-dialog";
import ConfirmDialog from "./confirm-dialog";
import MarkdownContent from "./markdown-content";
import SearchEntryPoint from "./search-entry-point";

interface Message {
  id?: string;
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  isStreaming?: boolean;
  model?: string | null;
  attachments?: { mediaType: string; filename?: string; url: string }[];
  /** Nguồn tra cứu web. Thiếu hoặc rỗng nghĩa là lượt đó không tra cứu gì. */
  sources?: { url: string; title: string }[];
  /**
   * Khối "Google Search Suggestions", HTML nguyên bản của Google.
   *
   * Khác `sources`: cột kia nói model đã ĐỌC trang nào, cái này nói model đã TÌM
   * bằng câu gì. Điều khoản Grounding đòi hiển thị nó nguyên bản.
   */
  searchEntryPoint?: string | null;
}

interface ChatMessageProps {
  message: Message;
  isLast?: boolean;
  isLoading?: boolean;
  // Số tin nhắn còn lại phía sau tin nhắn này. Component không tự biết vị trí
  // của mình trong danh sách, nên chat-messages.tsx phải tính và truyền vào —
  // dùng để quyết định có cần hỏi xác nhận trước khi tạo lại phản hồi hay không
  // (tạo lại một tin nhắn không phải cuối cùng sẽ xoá mọi thứ phía sau nó).
  trailingCount?: number;
  onRegenerate?: (messageId: string) => void;
  onEdit?: (messageId: string, text: string) => void;
  feedback?: MessageFeedback | null;
  onFeedback?: (messageId: string, value: MessageFeedback | null, reason?: string) => void;
}


// Cùng một lời hứa với hộp thoại phản hồi, nên phải nói cùng một sự thật —
// xem ghi chú trong feedback-dialog.tsx.
const THANKS_MESSAGE = "Cảm ơn bạn! Phản hồi đã được gửi tới người phát triển NovaChat.";

// `isLast` không còn được đọc trong thân component (nút "tạo lại" giờ dựa vào
// `trailingCount`, không phải vị trí cuối cùng) nên KHÔNG destructure ở đây để
// tránh unused-var — nhưng prop vẫn giữ trong ChatMessageProps vì bộ so sánh
// memo bên dưới vẫn cần nó.
function ChatMessage({
  message,
  isLoading,
  trailingCount,
  onRegenerate,
  onEdit,
  feedback,
  onFeedback,
}: ChatMessageProps) {
  const isUser = message.role === "user";
  // Chữ đã về máy rồi, chỉ hiện dần ra cho mượt — không làm chậm câu trả lời.
  // `isAnimating` vẫn true một lúc sau khi luồng đóng, để hiện nốt phần chữ
  // chưa kịp hiện thay vì quăng ra một cục.
  const { text: streamedContent, isAnimating } = useSmoothText(
    message.content,
    message.isStreaming === true
  );
  // Vá cú pháp dở dang trước khi đưa cho trình phân tích markdown: phần chữ
  // đang hiện chỉ là tiền tố của câu trả lời (xem complete-partial-markdown).
  //
  // CHỈ vá khi còn đang hiện dần (isAnimating) — đây là heuristic, không phải
  // trình phân tích đầy đủ, nên có thể còn sót trường hợp. Giới hạn nó vào lúc
  // đang stream để lỗi sót (nếu có) chỉ là một khung hình nhấp nháy, không bao
  // giờ đụng vào chữ đã hoàn chỉnh (tin nhắn đã xong hoặc tải lại từ DB).
  const markdownSource = useMemo(
    () => (isAnimating ? completePartialMarkdown(streamedContent) : message.content),
    [isAnimating, streamedContent, message.content]
  );
  const [copied, setCopied] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState(message.content);
  const { showToast } = useToast();
  const [showFeedbackDialog, setShowFeedbackDialog] = useState(false);
  // Hỏi xác nhận trước khi tạo lại một phản hồi KHÔNG PHẢI cái cuối cùng — thao
  // tác đó xoá luôn mọi tin nhắn phía sau, không hoàn tác được. Đặt cùng khối
  // hook với showFeedbackDialog, phía trên mọi early return bên dưới (nhánh tin
  // nhắn người dùng và nhánh đang sửa), dù chỉ nhánh AI mới dùng tới.
  const [showRegenerateConfirm, setShowRegenerateConfirm] = useState(false);

  // Ảnh đính kèm đã gửi, đang xem toàn màn hình — null là không mở. Đặt ở đây
  // (không phải trong nhánh isUser) để thứ tự hook luôn cố định, dù component
  // này chỉ dùng đến với tin nhắn của người dùng.
  const [zoomedAttachment, setZoomedAttachment] = useState<{ url: string; filename?: string } | null>(null);
  // Hàng ảnh đính kèm cuộn ngang; ref để lái nút "tiếp theo", state để biết
  // còn ảnh phía sau hay không mà ẩn/hiện nút cho đúng.
  const attachmentsRowRef = useRef<HTMLDivElement>(null);
  const [canScrollNext, setCanScrollNext] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = attachmentsRowRef.current;
    if (!el) return;
    // Cách mép phải hơn vài px mới coi là "còn ảnh phía sau" — số thực làm
    // tròn khiến scrollLeft lệch 1-2px so với scrollWidth dù đã cuộn hết cỡ.
    setCanScrollNext(el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
  }, []);

  // Kích thước ảnh trong hàng là cố định qua class, không phụ thuộc ảnh tải
  // xong hay chưa, nên bố cục đã ổn định ngay khi commit — dùng useLayoutEffect
  // để đo trước khi vẽ khung hình đầu, tránh một nhịp hàng đã tràn mà mũi tên
  // còn chưa kịp hiện (file này luôn nằm dưới "use client" của chat-messages.tsx
  // nên không phát sinh cảnh báo render phía server).
  useLayoutEffect(() => {
    updateScrollState();
  }, [updateScrollState]);

  // Sidebar có thể đóng/mở (chat-sidebar.tsx), đổi bề rộng cột chat max-w-3xl
  // bên dưới dù nội dung hàng ảnh không đổi — ResizeObserver theo dõi đúng bề
  // rộng hàng để tính lại còn cuộn được hay không, thay vì chỉ dựa vào lúc
  // mount và lúc cuộn (2 dịp đó không bắt được thay đổi do sidebar).
  useEffect(() => {
    const el = attachmentsRowRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => updateScrollState());
    observer.observe(el);
    return () => observer.disconnect();
  }, [updateScrollState]);

  const openEditor = () => {
    // Re-seed from the latest content every time the editor is opened, so a
    // stale value from a previous edit session (e.g. one silently dropped
    // while a response was streaming) never lingers in the textarea.
    setEditValue(message.content);
    setIsEditing(true);
  };

  const handleCopyMessage = async () => {
    // copyText có đường lui cho context không an toàn — xem @/lib/copy-text.
    // Chỉ báo "đã chép" khi thật sự chép được, đừng nói dối rồi để người dùng
    // dán ra một chỗ trống.
    if (await copyText(message.content)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  // Tạo lại ngay nếu đây đã là phản hồi cuối cùng (không xoá gì cả); còn lại
  // thì phải hỏi trước vì sẽ xoá `trailingCount` tin nhắn phía sau.
  const handleRegenerateClick = () => {
    if (!message.id) return;
    // Đang có câu trả lời chạy dở thì không cho tạo lại.
    //
    // Trước đây nút chỉ hiện ở câu cuối, mà câu cuối lúc đang stream thì cả
    // hàng nút bị ẩn (`!isAnimating`) — nên không có đường nào bấm được. Bỏ
    // điều kiện `isLast` để hiện nút ở mọi câu đã xong lại mở ra đúng đường đó:
    // câu cũ đã hiện xong nên nút của nó vẫn bấm được trong lúc câu mới đang
    // chạy. Hai request chồng nhau sẽ vừa cắt mảng tin nhắn vừa ghi token vào
    // chính mảng đó, mà route lại xoá-rồi-ghi-lại toàn bộ theo những gì nhận
    // được — đủ để lịch sử chat hỏng. Đây cũng là lý do `handleEditMessage`
    // bên chat-client.tsx đã chặn sẵn theo cách này.
    if (isLoading) return;
    if (!trailingCount) {
      onRegenerate?.(message.id);
    } else {
      setShowRegenerateConfirm(true);
    }
  };

  /* ── User message ── */
  if (isUser) {
    const submitEdit = () => {
      if (isLoading) return;
      const trimmed = editValue.trim();
      if (!trimmed || !message.id) {
        setIsEditing(false);
        return;
      }
      const notice = messageTooLongNotice(trimmed);
      if (notice) {
        showToast(notice);
        return;
      }
      onEdit?.(message.id, trimmed);
      setIsEditing(false);
    };

    if (isEditing) {
      return (
        <div className="flex w-full justify-end py-3">
          <div className="w-full max-w-3xl mx-auto flex justify-end px-4">
            <div
              className="max-w-[70%] w-full rounded-[20px] px-4 py-3"
              style={{
                backgroundColor: "var(--nc-user-msg-bg)",
                border: "1px solid var(--nc-user-msg-border)",
              }}
            >
              <textarea
                autoFocus
                rows={2}
                value={editValue}
                disabled={isLoading}
                onChange={(e) => setEditValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    submitEdit();
                  }
                  if (e.key === "Escape") {
                    setEditValue(message.content);
                    setIsEditing(false);
                  }
                }}
                className="w-full bg-transparent border-0 outline-none text-[15px] leading-relaxed resize-none disabled:opacity-50"
                style={{ color: "var(--nc-msg-text)" }}
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => {
                    setEditValue(message.content);
                    setIsEditing(false);
                  }}
                  className="text-xs px-3 py-1.5 rounded-full cursor-pointer"
                  style={{ color: "var(--nc-sidebar-muted)" }}
                >
                  Hủy
                </button>
                <button
                  onClick={submitEdit}
                  disabled={isLoading}
                  className="text-xs px-3 py-1.5 rounded-full cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                  style={ACCENT_FILL}
                >
                  Gửi
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="flex w-full justify-end py-3 group">
        <div className="w-full max-w-3xl mx-auto flex justify-end items-start gap-1.5 px-4">
          {message.id && (
            <button
              onClick={openEditor}
              disabled={isLoading}
              className="opacity-0 group-hover:opacity-100 p-1.5 rounded-lg transition cursor-pointer mt-1.5 disabled:opacity-30 disabled:cursor-not-allowed"
              style={{ color: "var(--nc-sidebar-muted)" }}
              title="Sửa tin nhắn"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          )}
          <div
            className="max-w-[70%] rounded-[20px] px-4 py-3 text-[15px] leading-relaxed break-words shadow-sm whitespace-pre-wrap"
            style={{
              backgroundColor: "var(--nc-user-msg-bg)",
              border: "1px solid var(--nc-user-msg-border)",
              color: "var(--nc-msg-text)",
            }}
          >
            {message.attachments && message.attachments.length > 0 && (
              // Nhiều ảnh xếp thành lưới cũ hay bị so le kích thước và tràn nhiều
              // hàng, nhìn lộn xộn — giờ dồn vào một hàng ngang duy nhất, cuộn
              // khi không đủ chỗ, thay vì xuống dòng.
              <div className="relative mb-2">
                <div
                  ref={attachmentsRowRef}
                  onScroll={updateScrollState}
                  className="flex flex-nowrap gap-2 overflow-x-auto"
                >
                  {message.attachments.map((att, i) => {
                    // `url` tới đây ĐÃ là địa chỉ dùng được: chat-client quy
                    // cả data URL lẫn đường dẫn Storage về một href duy nhất
                    // (xem attachmentHref). Vẫn kiểm rỗng, vì TypeScript KHÔNG
                    // bắt được `<img src="">` — nó chỉ vẽ ra một tấm ảnh vỡ.
                    if (!att.url) {
                      return (
                        <div
                          key={i}
                          className="flex items-center gap-2 rounded-xl px-3 py-2 border flex-shrink-0 opacity-60"
                          style={{
                            borderColor: "var(--nc-user-msg-border)",
                            backgroundColor: "var(--nc-code-bg)",
                            color: "var(--nc-msg-text)",
                          }}
                        >
                          <span className="text-[13px]">
                            {att.filename || "Tệp đính kèm"}
                          </span>
                        </div>
                      );
                    }

                    return att.mediaType.startsWith("image/") ? (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setZoomedAttachment({ url: att.url, filename: att.filename })}
                        title="Xem ảnh"
                        aria-label={`Xem ${att.filename || "ảnh đính kèm"}`}
                        className="flex-shrink-0 cursor-pointer"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={att.url}
                          alt={att.filename || "Ảnh đính kèm"}
                          className="h-28 w-28 rounded-xl object-cover block"
                        />
                      </button>
                    ) : (
                      // Tài liệu không xem trước được thì hiện thẻ có tên tệp, thay
                      // vì bỏ qua im lặng như trước — người dùng sẽ không biết mình
                      // đã gửi gì.
                      <a
                        key={i}
                        href={att.url}
                        download={att.filename || "tep-dinh-kem"}
                        className="flex items-center gap-2 rounded-xl px-3 py-2 border no-underline flex-shrink-0"
                        style={{
                          borderColor: "var(--nc-user-msg-border)",
                          backgroundColor: "var(--nc-code-bg)",
                          color: "var(--nc-msg-text)",
                        }}
                      >
                        {att.mediaType === "application/pdf" ? (
                          <FileType className="h-4 w-4 flex-shrink-0" style={{ color: "var(--nc-sidebar-muted)" }} />
                        ) : (
                          <FileText className="h-4 w-4 flex-shrink-0" style={{ color: "var(--nc-sidebar-muted)" }} />
                        )}
                        <span className="text-[13px] truncate max-w-[160px]">
                          {att.filename || "Tệp đính kèm"}
                        </span>
                      </a>
                    );
                  })}
                </div>
                {canScrollNext && (
                  // Chỉ hiện khi hàng còn cuộn được tiếp — không render thì cũng
                  // không chiếm chỗ bấm đè lên ảnh phía dưới khi đã hết.
                  <button
                    type="button"
                    onClick={() => attachmentsRowRef.current?.scrollBy({ left: 140, behavior: "smooth" })}
                    aria-label="Xem ảnh tiếp theo"
                    title="Ảnh tiếp theo"
                    className="absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7 rounded-full flex items-center justify-center cursor-pointer"
                    style={{ backgroundColor: "rgba(0,0,0,.6)", color: "#fff" }}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                )}
              </div>
            )}
            {message.content}
            {zoomedAttachment && (
              <ImageLightbox
                url={zoomedAttachment.url}
                filename={zoomedAttachment.filename}
                onClose={() => setZoomedAttachment(null)}
              />
            )}
          </div>
        </div>
      </div>
    );
  }

  /* ── AI message ── */
  return (
    <div className="flex w-full justify-start py-5 bg-transparent">
      <div className="w-full max-w-3xl mx-auto flex gap-4 items-start px-4">
        {/* Avatar — ẩn ở tầng điện thoại.

            Cột này ngốn 44px (28px avatar + gap-4) trên màn hình 375px, đẩy
            toàn bộ câu trả lời sang phải mà không có gì cân lại ở mép kia: bảng
            và khối code bị ép hẹp rồi tràn ngang. Bỏ nó đi thì chữ chạy từ 16px
            (px-4) như ô nhập, hai thứ thẳng hàng và cân giữa.

            Không mất thông tin gì: tin của người dùng là bong bóng canh phải,
            câu trả lời là chữ trần canh trái — vẫn phân biệt được mà không cần
            avatar. Gemini và ChatGPT trên điện thoại cũng bỏ avatar.

            PHẢI đổi kèm khối ba dấu chấm trong chat-messages.tsx, nếu không thì
            đúng lúc chữ đầu tiên về, avatar sẽ nhảy ra rồi biến mất. */}
        <div className="flex-shrink-0 pt-0.5 max-sm:hidden">
          {/* PHẢI giống hệt avatar của khối ba dấu chấm trong chat-messages.tsx —
              cùng component, cùng cỡ, cùng class. Hai khối thay chỗ cho nhau đúng
              lúc chữ đầu tiên về, nên lệch một chi tiết là avatar nhảy. */}
          <NovaLogo size={28} className="rounded-[25%]" />
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0 space-y-3.5 overflow-hidden">
          <div
            className="text-[15px] leading-relaxed break-words"
            style={{ color: "var(--nc-msg-text)" }}
          >
            <MarkdownContent>{markdownSource}</MarkdownContent>
          </div>

          {/* Nguồn tra cứu web. Nhãn là TÊN MIỀN, không phải URL: Google trả về
              link chuyển tiếp của chính họ, nên in địa chỉ ra thì người đọc chỉ
              thấy "vertexaisearch.cloud.google.com" ở mọi nguồn.

              Hiện HẾT, không cắt bớt — đo thực tế Google chỉ trả về vài nguồn,
              và cắt bớt là bỏ đi đúng thứ người ta cần để kiểm chứng. */}
          {message.sources && message.sources.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12px]" style={{ color: "var(--nc-sidebar-muted)" }}>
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

          {/* Gợi ý tìm kiếm của Google, ngay dưới khối nguồn. Bản chép thứ hai
              nằm ở `share/[shareId]/page.tsx` — đổi bên này thì đổi cả bên kia. */}
          <SearchEntryPoint html={message.searchEntryPoint} />

          {/* Feedback bar — chỉ hiện khi đã hiện xong chữ, tránh nút nhấp nháy
              rồi lại đổi vị trí khi phần chữ còn lại hiện nốt */}
          {!isAnimating && (
            <div
              className="flex items-center gap-1 pt-1"
              style={{ color: "var(--nc-sidebar-muted)" }}
            >
              <button
                onClick={() => {
                  if (!message.id || !onFeedback) return;
                  const next = feedback === "up" ? null : "up";
                  onFeedback(message.id, next);
                  if (next === "up") showToast(THANKS_MESSAGE);
                }}
                className={`p-1.5 rounded-lg hover:bg-nc-sidebar-hover transition cursor-pointer ${feedback === "up" ? "text-nc-sidebar" : ""
                  }`}
                title="Thích"
              >
                <ThumbsUp className="h-4 w-4" />
              </button>
              <button
                onClick={() => {
                  if (!message.id || !onFeedback) return;
                  const next = feedback === "down" ? null : "down";
                  // Ghi NGAY, không đợi hộp thoại: người dùng đóng nó bằng X hay
                  // Escape thì nút vẫn phải giữ được dấu đỏ sau khi tải lại trang.
                  onFeedback(message.id, next);
                  if (next === "down") setShowFeedbackDialog(true);
                }}
                className={`p-1.5 rounded-lg hover:bg-nc-sidebar-hover transition cursor-pointer ${feedback === "down" ? "text-red-500" : ""
                  }`}
                title="Không thích"
              >
                <ThumbsDown className="h-4 w-4" />
              </button>
              {message.id && (
                <button
                  onClick={handleRegenerateClick}
                  disabled={isLoading}
                  className="p-1.5 rounded-lg hover:bg-nc-sidebar-hover transition cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                  title="Tạo lại phản hồi"
                >
                  <RefreshCw className="h-4 w-4" />
                </button>
              )}
              <button
                onClick={handleCopyMessage}
                className="p-1.5 rounded-lg hover:bg-nc-sidebar-hover transition cursor-pointer"
                title="Sao chép"
              >
                {copied ? (
                  <Check className="h-4 w-4 text-emerald-500 animate-scale-in" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </button>
              {!isUser && message.model && (
                <span
                  className="ml-1 text-[11px] select-none"
                  style={{ color: "var(--nc-sidebar-muted)" }}
                  title="Model đã tạo câu trả lời này"
                >
                  {getModelDisplayName(message.model)}
                </span>
              )}
            </div>
          )}

          {showFeedbackDialog && (
            <FeedbackDialog
              onSelect={(reason) => {
                setShowFeedbackDialog(false);
                // Lượt ghi thứ hai của một lần không thích: cùng giá trị "down"
                // đã ghi lúc bấm nút, giờ điền thêm lý do vừa chọn.
                if (message.id) onFeedback?.(message.id, "down", reason);
                showToast(THANKS_MESSAGE);
              }}
              onClose={() => setShowFeedbackDialog(false)}
            />
          )}

          {showRegenerateConfirm && (
            <ConfirmDialog
              title="Tạo lại phản hồi"
              message={`Tạo lại câu trả lời này sẽ xoá ${trailingCount} tin nhắn phía sau. Bạn có chắc không?`}
              confirmLabel="Tạo lại"
              onConfirm={() => {
                setShowRegenerateConfirm(false);
                if (message.id) onRegenerate?.(message.id);
              }}
              onClose={() => setShowRegenerateConfirm(false)}
            />
          )}
        </div>
      </div>
    </div>
  );
}

// `message` là object literal mới ở mỗi lần render của ChatMessages, nên so sánh
// nông mặc định của memo luôn trượt. So sánh theo giá trị để các tin nhắn cũ
// không phải parse lại Markdown mỗi khi tin nhắn đang stream nhận thêm token.
export default memo(ChatMessage, (prev, next) => {
  const a = prev.message;
  const b = next.message;
  return (
    a.id === b.id &&
    a.role === b.role &&
    a.content === b.content &&
    a.isStreaming === b.isStreaming &&
    a.model === b.model &&
    prev.isLast === next.isLast &&
    prev.isLoading === next.isLoading &&
    prev.trailingCount === next.trailingCount &&
    prev.onRegenerate === next.onRegenerate &&
    prev.onEdit === next.onEdit &&
    prev.feedback === next.feedback &&
    prev.onFeedback === next.onFeedback &&
    (a.attachments?.length ?? 0) === (b.attachments?.length ?? 0) &&
    (a.attachments ?? []).every((att, i) => att.url === b.attachments?.[i]?.url)
  );
});
