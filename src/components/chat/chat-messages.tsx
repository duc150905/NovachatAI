"use client";

import { useEffect, useRef } from "react";
import type { ChatStatus, UIMessage } from "ai";
import { isFileUIPart } from "ai";
import ChatMessage from "./chat-message";
import ChatWelcome from "./chat-welcome";

interface ChatMessagesProps {
  messages: UIMessage[];
  isLoading: boolean;
  status?: ChatStatus;
  chatInputComponent: React.ReactNode;
  onRegenerate: (messageId: string) => void;
  onEdit: (messageId: string, text: string) => void;
}

export default function ChatMessages({
  messages,
  isLoading,
  status,
  chatInputComponent,
  onRegenerate,
  onEdit,
}: ChatMessagesProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const bottomAnchorRef = useRef<HTMLDivElement>(null);
  // Người dùng cuộn lên đọc lại thì ngừng tự kéo; cuộn về sát đáy thì bật lại.
  const stickToBottomRef = useRef(true);

  const hasMessages = messages.length > 0;

  // Vừa có tin nhắn mới (người dùng gửi, hoặc AI bắt đầu trả lời) thì luôn kéo
  // về đáy, kể cả khi trước đó người dùng đã cuộn lên đọc lại.
  useEffect(() => {
    stickToBottomRef.current = true;
  }, [messages.length]);

  // Bám đáy theo CHIỀU CAO THẬT của nội dung, không theo `messages`.
  // Chữ được hiện dần bằng animation trong ChatMessage (xem use-smooth-text.ts),
  // nên `messages` không đổi ở phần lớn các khung hình — nếu cuộn theo `messages`
  // thì nội dung cứ cao dần mà thanh cuộn đứng yên. ResizeObserver bắt đúng mọi
  // lần nội dung nở ra, dù do token mới về hay do animation hiện thêm chữ.
  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;

    const scrollToBottom = () => {
      if (!stickToBottomRef.current) return;

      // KHÔNG gán thẳng scrollTop cho một phần tử đã chọn sẵn: nếu phần tử đó
      // không phải nơi cuộn thật (chuỗi flex lồng nhau rất dễ khiến vùng cuộn
      // rơi vào một thẻ cha khác), lệnh gán sẽ im lặng không làm gì.
      // `scrollIntoView` để trình duyệt tự tìm đúng vùng cuộn — đây cũng là cách
      // code cũ hoạt động được. Dùng "auto" (tức thì) vì nội dung nở vài pixel
      // mỗi khung hình, cuộn "smooth" sẽ xếp chồng hàng chục animation mỗi giây.
      bottomAnchorRef.current?.scrollIntoView({ block: "end", behavior: "auto" });

      // Bổ sung cho trường hợp vùng cuộn đúng là thẻ này: rẻ và vô hại nếu không.
      const container = scrollContainerRef.current;
      if (container && container.scrollHeight > container.clientHeight) {
        container.scrollTop = container.scrollHeight;
      }
    };

    const observer = new ResizeObserver(scrollToBottom);
    observer.observe(content);
    scrollToBottom();

    // Bám đáy theo TỪNG KHUNG HÌNH, không chỉ dựa vào ResizeObserver. Đây là bảo
    // đảm trực tiếp cho đúng thứ người dùng cần ("chữ hiện tới đâu, màn hình theo
    // tới đó"), không phụ thuộc vào việc observer có kịp kích hoạt trước khi
    // trình duyệt vẽ hay không.
    //
    // Vòng lặp KHÔNG dừng ngay khi hết stream: use-smooth-text.ts giới hạn tốc độ
    // hiện chữ nên phần chữ còn lại vẫn dâng lên thêm vài giây sau khi dữ liệu đã
    // về xong. Vì vậy chạy tiếp cho tới khi chiều cao nội dung đứng yên hẳn.
    let frameId = 0;
    let lastHeight = content.scrollHeight;
    let idleFrames = 0;

    const pin = () => {
      scrollToBottom();

      const height = content.scrollHeight;
      if (height !== lastHeight) {
        lastHeight = height;
        idleFrames = 0;
      } else {
        idleFrames++;
      }

      // Đã hết stream và nội dung im được ~0.5s thì thôi, khỏi chạy vô ích.
      if (!isLoading && idleFrames > 30) return;
      frameId = requestAnimationFrame(pin);
    };

    frameId = requestAnimationFrame(pin);

    return () => {
      observer.disconnect();
      if (frameId) cancelAnimationFrame(frameId);
    };
    // Phụ thuộc vào việc danh sách đã được render hay chưa: khi chat còn trống,
    // component trả về sớm màn hình chào nên các ref trên chưa gắn vào DOM.
    // Không có dep này thì cuộc trò chuyện mới sẽ không bao giờ tự cuộn.
  }, [hasMessages, isLoading]);

  // CHỈ nghe thao tác cuộn THẬT của người dùng (lăn chuột, vuốt, phím), KHÔNG
  // nghe sự kiện `scroll` chung.
  //
  // Lý do: lệnh cuộn do chính code phát ra cũng sinh ra sự kiện `scroll`, trình
  // duyệt không phân biệt được. Trong lúc stream, nội dung phình liên tục nên
  // handler thường chạy sau khi chiều cao đã tăng thêm: nó đọc `scrollHeight`
  // mới nhưng `scrollTop` cũ, ra khoảng hở lớn hơn ngưỡng, rồi tự tắt chốt bám
  // đáy. Mà `messages.length` không đổi suốt câu trả lời (vẫn một tin nhắn đang
  // phình), nên chốt không bao giờ bật lại — auto-cuộn chết cho tới hết câu.
  const handleUserScrollIntent = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    // Đọc ở khung hình kế tiếp, sau khi trình duyệt đã cập nhật scrollTop.
    requestAnimationFrame(() => {
      // Ngưỡng 80px: coi như vẫn đang "bám đáy" nếu chỉ lệch trong khoảng này.
      stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    });
  };

  const lastMsg = messages[messages.length - 1];
  const showTypingDots =
    isLoading && (status === "submitted" || (lastMsg && lastMsg.role === "user"));

  // Chưa có tin nhắn nào -> màn hình chào dùng chung với trang /chat.
  if (messages.length === 0) {
    return <ChatWelcome>{chatInputComponent}</ChatWelcome>;
  }

  // ── Layout danh sách tin nhắn khi đã bắt đầu chat ──
  return (
    <div
      ref={scrollContainerRef}
      onWheel={handleUserScrollIntent}
      onTouchMove={handleUserScrollIntent}
      onKeyDown={handleUserScrollIntent}
      className="flex-1 overflow-y-auto"
      style={{ scrollbarWidth: "none", borderBottom: "1px solid var(--nc-divider)" }}
    >
      <div ref={contentRef} className="w-full pb-4">
        {messages.map((msg, index) => {
          const isLast = index === messages.length - 1;
          return (
            <ChatMessage
              key={msg.id || index}
              message={{
                id: msg.id,
                role: msg.role,
                content: msg.parts
                  .filter((part) => part.type === "text")
                  .map((part) => part.text)
                  .join(""),
                // Bật cờ này cho tin nhắn cuối khi AI đang trả lời, để ChatMessage
                // render text thường thay vì parse lại toàn bộ Markdown mỗi token.
                isStreaming: isLast && msg.role === "assistant" && status === "streaming",
                attachments: msg.parts.filter(isFileUIPart).map((part) => ({
                  mediaType: part.mediaType,
                  filename: part.filename,
                  url: part.url,
                })),
              }}
              isLast={isLast}
              isLoading={isLoading}
              onRegenerate={onRegenerate}
              onEdit={onEdit}
            />
          );
        })}

        {/* ── Typing dots ── */}
        {showTypingDots && (
          <div className="flex w-full justify-start py-5">
            <div className="w-full max-w-3xl mx-auto flex gap-4 items-start px-4">
              <div className="flex-shrink-0 pt-0.5">
                <div className="h-7 w-7 bg-gradient-to-tr from-purple-500 to-blue-500 text-white rounded-full flex items-center justify-center shadow-lg">
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>
              </div>

              <div className="flex items-center gap-1.5 py-2">
                <span className="typing-dot h-2 w-2 rounded-full" style={{ backgroundColor: "var(--nc-sidebar-muted)" }} />
                <span className="typing-dot h-2 w-2 rounded-full" style={{ backgroundColor: "var(--nc-sidebar-muted)" }} />
                <span className="typing-dot h-2 w-2 rounded-full" style={{ backgroundColor: "var(--nc-sidebar-muted)" }} />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Scroll anchor */}
      {/* Mốc neo để scrollIntoView bám vào đáy danh sách */}
      <div ref={bottomAnchorRef} className="h-4" />
    </div>
  );
}