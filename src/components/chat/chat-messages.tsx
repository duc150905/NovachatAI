"use client";

import { useEffect, useRef, useState } from "react";
import type { ChatStatus, UIMessage } from "ai";
import { isFileUIPart } from "ai";
import ChatMessage from "./chat-message";
import { createClient } from "@/lib/supabase/client";

interface ChatMessagesProps {
  messages: UIMessage[];
  isLoading: boolean;
  status?: ChatStatus;
  onSelectSuggestion: (text: string) => void;
  chatInputComponent: React.ReactNode;
  onRegenerate: (messageId: string) => void;
  onEdit: (messageId: string, text: string) => void;
}

export default function ChatMessages({
  messages,
  isLoading,
  status,
  onSelectSuggestion,
  chatInputComponent,
  onRegenerate,
  onEdit,
}: ChatMessagesProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const bottomAnchorRef = useRef<HTMLDivElement>(null);
  // Người dùng cuộn lên đọc lại thì ngừng tự kéo; cuộn về sát đáy thì bật lại.
  const stickToBottomRef = useRef(true);
  const [userName, setUserName] = useState<string>("bạn");

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) {
        const name = user.user_metadata?.full_name || user.email?.split("@")[0] || "bạn";
        setUserName(name.split(" ").slice(0, 2).join(" "));
      }
    });
  }, []);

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

    // ─────────── CHẨN ĐOÁN TẠM THỜI — sẽ gỡ sau khi tìm ra nguyên nhân ───────────
    // In ra Console đúng 1 lần, cho biết thẻ nào mới thật sự là vùng cuộn.
    if (process.env.NODE_ENV === "development") {
      let node: HTMLElement | null = content;
      const chain: string[] = [];
      let realScroller: string | null = null;

      while (node && node !== document.body) {
        const style = getComputedStyle(node);
        const canScroll =
          /(auto|scroll|overlay)/.test(style.overflowY) &&
          node.scrollHeight > node.clientHeight;
        chain.push(
          `${node.tagName.toLowerCase()}.${node.className.toString().slice(0, 40)} ` +
            `[overflowY=${style.overflowY} scrollH=${node.scrollHeight} clientH=${node.clientHeight}]` +
            (canScroll ? "  <<< CUỘN ĐƯỢC" : "")
        );
        if (canScroll && !realScroller) realScroller = chain[chain.length - 1];
        node = node.parentElement;
      }

      console.log(
        "%c[NovaChat] Chẩn đoán cuộn",
        "background:#7c3aed;color:#fff;padding:2px 6px;border-radius:4px",
        {
          "Thẻ mình đang nhắm tới (scrollContainerRef)": scrollContainerRef.current
            ? {
                scrollHeight: scrollContainerRef.current.scrollHeight,
                clientHeight: scrollContainerRef.current.clientHeight,
                cuonDuoc:
                  scrollContainerRef.current.scrollHeight >
                  scrollContainerRef.current.clientHeight,
              }
            : "KHÔNG GẮN ĐƯỢC",
          "Vùng cuộn THẬT tìm thấy": realScroller ?? "KHÔNG TÌM THẤY THẺ NÀO CUỘN ĐƯỢC",
          "Chuỗi thẻ cha (từ trong ra ngoài)": chain,
        }
      );
    }
    // ─────────────────────── HẾT PHẦN CHẨN ĐOÁN TẠM THỜI ───────────────────────

    const observer = new ResizeObserver(scrollToBottom);
    observer.observe(content);
    scrollToBottom();

    return () => observer.disconnect();
    // Phụ thuộc vào việc danh sách đã được render hay chưa: khi chat còn trống,
    // component trả về sớm màn hình chào nên các ref trên chưa gắn vào DOM.
    // Không có dep này thì cuộc trò chuyện mới sẽ không bao giờ tự cuộn.
  }, [hasMessages]);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    // Ngưỡng 80px: coi như vẫn đang "bám đáy" nếu chỉ lệch trong khoảng này.
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const lastMsg = messages[messages.length - 1];
  const showTypingDots =
    isLoading && (status === "submitted" || (lastMsg && lastMsg.role === "user"));

  // 🌟 ĐỒNG BỘ TUYỆT ĐỐI: Nếu chưa có tin nhắn, trả về Layout tràn viền giống hệt trang Landing
  if (messages.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center h-full w-full relative overflow-hidden bg-nc-main transition-colors duration-200">

        {/* 🌟 Lớp phủ quầng sáng: Light Mode (Hồng - Tím dịu) | Dark Mode (Xanh - Tím đậm đà) */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[650px] h-[650px] pointer-events-none z-0 rounded-full blur-[140px] transition-all
          bg-gradient-to-tr from-pink-400/15 via-purple-400/20 to-blue-400/15 
          dark:from-blue-600/22 dark:via-purple-600/25 dark:to-indigo-600/20"
        />

        {/* Khung giới hạn nội dung */}
        <div className="w-full max-w-3xl mx-auto px-4 space-y-8 z-10 flex flex-col items-center">
          {/* Màu chữ linh hoạt: text-neutral-900 (Light) và dark:text-white (Dark) */}
          <h1 className="text-3xl md:text-5xl font-black tracking-tight leading-tight max-w-3xl text-center mx-auto text-neutral-900 dark:text-neutral-100 transition-colors">
            <span className="block mb-2 text-neutral-900 dark:text-neutral-100">
              Trò chuyện thông minh cùng
            </span>
            <span className="inline-block bg-gradient-to-r from-pink-500 via-purple-500 to-blue-500 dark:from-purple-400 dark:via-purple-300 dark:to-blue-400 bg-clip-text !text-transparent">
              NovaChat AI
            </span>
          </h1>

          <div className="w-full">
            {chatInputComponent}
          </div>
        </div>
      </div>
    );
  }

  // ── Layout danh sách tin nhắn khi đã bắt đầu chat ──
  return (
    <div
      ref={scrollContainerRef}
      onScroll={handleScroll}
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