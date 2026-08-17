import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Sparkles,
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
import { useSmoothText } from "@/hooks/use-smooth-text";
import { completePartialMarkdown } from "@/lib/markdown/complete-partial-markdown";
import { useToast } from "@/components/ui/toast";
import ImageLightbox from "./image-lightbox";
import FeedbackDialog from "./feedback-dialog";
import ConfirmDialog from "./confirm-dialog";

interface Message {
  id?: string;
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  isStreaming?: boolean;
  attachments?: { mediaType: string; filename?: string; url: string }[];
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

// Định nghĩa ở phạm vi module, không phải object literal trong JSX: react-markdown
// dùng các hàm này làm KIỂU element (element type). Nếu khai inline thì mỗi lần
// ChatMessage render (tức mỗi khung hình animation lúc đang stream) lại tạo ra
// identity mới, khiến React coi toàn bộ cây con là loại phần tử khác và unmount/
// remount lại hết — mất cả lựa chọn văn bản (text selection) của người dùng.
const REMARK_PLUGINS = [remarkGfm];
const MARKDOWN_COMPONENTS: Components = {
  code({ className, children, ...props }) {
    const match = /language-(\w+)/.exec(className || "");
    const codeValue = String(children).replace(/\n$/, "");
    const isInline = !className;
    return isInline ? (
      <code
        {...props}
        className="inline-code px-1.5 py-0.5 rounded font-mono text-[13px]"
        style={{
          backgroundColor: "var(--nc-code-bg)",
          color: "var(--nc-msg-text)",
          border: "1px solid var(--nc-divider)",
        }}
      >
        {children}
      </code>
    ) : (
      <CodeBlock language={match ? match[1] : "code"} value={codeValue} />
    );
  },
  p: ({ children }) => <p className="mb-3 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="list-disc pl-5 mb-3 space-y-1">{children}</ul>,
  ol: ({ children }) => <ol className="list-decimal pl-5 mb-3 space-y-1">{children}</ol>,
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="text-purple-500 hover:text-purple-400 underline font-medium"
    >
      {children}
    </a>
  ),
  table: ({ children }) => (
    <div
      className="overflow-x-auto my-4 rounded-xl"
      style={{ border: "1px solid var(--nc-divider)" }}
    >
      <table className="min-w-full divide-y text-sm">{children}</table>
    </div>
  ),
  thead: ({ children }) => (
    <thead style={{ backgroundColor: "var(--nc-user-msg-bg)" }}>{children}</thead>
  ),
  th: ({ children }) => (
    <th
      className="px-4 py-3 font-semibold text-left"
      style={{ color: "var(--nc-msg-text)" }}
    >
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td
      className="px-4 py-2"
      style={{
        borderTop: "1px solid var(--nc-divider)",
        color: "var(--nc-msg-subtext)",
      }}
    >
      {children}
    </td>
  ),
};

const THANKS_MESSAGE = "Cảm ơn bạn! Phản hồi của bạn giúp NovaChat tốt hơn.";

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
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error("Copy error:", err);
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
                  className="text-xs px-3 py-1.5 rounded-full bg-purple-600 text-white cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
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
                  {message.attachments.map((att, i) =>
                    att.mediaType.startsWith("image/") ? (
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
                          <FileType className="h-4 w-4 flex-shrink-0" style={{ color: "#ef4444" }} />
                        ) : (
                          <FileText className="h-4 w-4 flex-shrink-0" style={{ color: "#3b82f6" }} />
                        )}
                        <span className="text-[13px] truncate max-w-[160px]">
                          {att.filename || "Tệp đính kèm"}
                        </span>
                      </a>
                    )
                  )}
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
        {/* Avatar */}
        <div className="flex-shrink-0 pt-0.5">
          <div className="h-7 w-7 bg-gradient-to-tr from-purple-500 to-blue-500 text-white rounded-full flex items-center justify-center shadow-lg shadow-purple-500/10">
            <Sparkles className="h-4 w-4" />
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0 space-y-3.5 overflow-hidden">
          <div
            className="text-[15px] leading-relaxed break-words"
            style={{ color: "var(--nc-msg-text)" }}
          >
            <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={MARKDOWN_COMPONENTS}>
              {markdownSource}
            </ReactMarkdown>
          </div>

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
                className={`p-1.5 rounded-lg hover:bg-nc-sidebar-hover transition cursor-pointer ${feedback === "up" ? "text-purple-500" : ""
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

/* ── Code block component ── */
// Keywords list for JS/TS/Python/Go/C++ etc.
const KEYWORDS = new Set([
  "async", "await", "break", "case", "catch", "class", "const", "continue",
  "default", "do", "else", "export", "extends", "finally", "for", "from",
  "function", "if", "import", "in", "instanceof", "interface", "let", "new",
  "private", "protected", "public", "return", "static", "switch", "this",
  "throw", "try", "type", "var", "void", "while", "int", "long", "float",
  "double", "char", "bool", "boolean"
]);

const BUILTINS = new Set([
  "string", "number", "true", "false", "null", "undefined"
]);

// Token pattern for syntax highlighting including comments, strings, keywords, numbers, function calls, and operators/punctuation
const CODE_TOKEN_PATTERN =
  /(\/\/.*|\/\*[\s\S]*?\*\/|#.*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b[a-zA-Z_]\w*\b|\b\d+(?:\.\d+)?\b|[+\-*/%&|^!=<>:~;.,[\]{}()])/g;

// Map token type to CSS variable color via inline style
function getTokenStyle(token: string, isFunctionCall: boolean): React.CSSProperties {
  // Comments
  if (token.startsWith("//") || token.startsWith("/*") || token.startsWith("#")) {
    return { color: "var(--code-comment)", fontStyle: "italic" };
  }
  // Strings
  if (token.startsWith('"') || token.startsWith("'") || token.startsWith("`")) {
    return { color: "var(--code-string)" };
  }
  // Numbers
  if (/^\d/.test(token)) {
    return { color: "var(--code-number)" };
  }
  // Keywords
  if (KEYWORDS.has(token)) {
    return { color: "var(--code-keyword)", fontWeight: "bold" };
  }
  // Builtins
  if (BUILTINS.has(token)) {
    return { color: "var(--code-builtin)" };
  }
  // Operators & Punctuation
  if (/^[+\-*/%&|^!=<>:~;.,[\]{}()]$/.test(token)) {
    return { color: "var(--code-operator)" };
  }
  // Function calls
  if (isFunctionCall) {
    return { color: "var(--code-function)" };
  }
  // Variables/Identifiers (any other word token)
  if (/^[A-Za-z_]\w*$/.test(token)) {
    return { color: "var(--code-variable)" };
  }
  // Default text
  return { color: "var(--nc-msg-text)" };
}

function highlightCode(value: string) {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  CODE_TOKEN_PATTERN.lastIndex = 0;
  
  // We need to check if the identifier is followed by an open parenthesis to classify it as a function call
  for (const match of value.matchAll(CODE_TOKEN_PATTERN)) {
    const token = match[0];
    const index = match.index ?? 0;
    
    // Determine if it is a function call: it must be a valid identifier and followed by '(' optionally with spaces
    let isFunctionCall = false;
    if (/^[A-Za-z_]\w*$/.test(token) && !KEYWORDS.has(token) && !BUILTINS.has(token)) {
      const remainingText = value.slice(index + token.length);
      const matchParenthesis = /^\s*\(/.test(remainingText);
      if (matchParenthesis) {
        isFunctionCall = true;
      }
    }

    if (index > lastIndex) {
      nodes.push(value.slice(lastIndex, index));
    }
    
    nodes.push(
      <span key={`${index}-${token}`} style={getTokenStyle(token, isFunctionCall)}>
        {token}
      </span>
    );
    lastIndex = index + token.length;
  }
  
  if (lastIndex < value.length) {
    nodes.push(value.slice(lastIndex));
  }
  return nodes;
}

function CodeBlock({ language, value }: { language: string; value: string }) {
  const [copied, setCopied] = useState(false);
  // Component cha remount khối này mỗi khung hình lúc đang stream (xem comment
  // ở MARKDOWN_COMPONENTS) — memo hoá để không tô cú pháp lại từ đầu mỗi lần,
  // chỉ tính lại khi nội dung code thật sự đổi.
  const nodes = useMemo(() => highlightCode(value), [value]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { }
  };

  return (
    <div
      className="my-4 rounded-xl overflow-hidden shadow-lg"
      style={{
        border: "1px solid var(--nc-divider)",
        backgroundColor: "var(--nc-code-bg)",
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-4 py-2 border-b text-xs font-mono"
        style={{
          backgroundColor: "var(--nc-code-header)",
          borderColor: "var(--nc-divider)",
          color: "var(--nc-sidebar-muted)",
        }}
      >
        <span className="uppercase font-semibold tracking-wider text-purple-400">
          {language}
        </span>
        <button
          onClick={handleCopy}
          className="flex items-center gap-1.5 hover:bg-nc-sidebar-hover px-2 py-1 rounded cursor-pointer transition"
          style={{ color: "var(--nc-sidebar-muted)" }}
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-500" />
              <span className="text-emerald-500 font-medium">Đã sao chép!</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>

      {/* Code body */}
      <div
        className="p-4 overflow-x-auto font-mono text-sm leading-relaxed"
        style={{ color: "var(--nc-msg-text)" }}
      >
        <pre>
          <code>{nodes}</code>
        </pre>
      </div>
    </div>
  );
}
