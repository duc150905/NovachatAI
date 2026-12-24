"use client";

import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { Loader2 } from "lucide-react";
import NovaLogo from "@/components/nova-logo";
import type { ChatStatus, UIMessage } from "ai";
import { isFileUIPart } from "ai";
import type { MessageFeedback } from "@/db/schema";
import {
  isPendingAssistantMessage,
  shouldShowSearchingLabel,
  shouldShowTypingDots,
} from "@/lib/typing-indicator";
import { MAX_HISTORY_MESSAGES } from "@/lib/history-window";
import ChatMessage from "./chat-message";
import ChatWelcome from "./chat-welcome";
import GpuStartingLabel from "./gpu-starting-label";

interface ChatMessagesProps {
  messages: UIMessage[];
  isLoading: boolean;
  status?: ChatStatus;
  /** Bậc đang chọn chạy trên GPU tự host — lượt đầu có thể phải chờ nó khởi động. */
  selfHosted?: boolean;
  chatInputComponent: React.ReactNode;
  onRegenerate: (messageId: string) => void;
  onEdit: (messageId: string, text: string) => void;
  feedback: Record<string, { value: MessageFeedback; reason: string | null }>;
  /** Còn tin nhắn cũ hơn hay không. */
  hasOlder?: boolean;
  isLoadingOlder?: boolean;
  /** Lượt tải trước hỏng — hiện nút thử lại thay vì một khoảng trắng câm. */
  olderError?: boolean;
  /** `true` = tải trọn cuộc trò chuyện trong một lượt. */
  onLoadOlder?: (all?: boolean) => void;
  onFeedback: (messageId: string, value: MessageFeedback | null, reason?: string) => void;
}

export default function ChatMessages({
  messages,
  isLoading,
  status,
  selfHosted = false,
  chatInputComponent,
  onRegenerate,
  onEdit,
  feedback,
  hasOlder = false,
  isLoadingOlder = false,
  olderError = false,
  onLoadOlder,
  onFeedback,
}: ChatMessagesProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const bottomAnchorRef = useRef<HTMLDivElement>(null);
  // Người dùng cuộn lên đọc lại thì ngừng tự kéo; cuộn về sát đáy thì bật lại.
  const stickToBottomRef = useRef(true);
  // Vị trí cuộn lần trước, để `handleScroll` biết người dùng đang đi lên hay xuống.
  const lastScrollTopRef = useRef(0);

  const hasMessages = messages.length > 0;

  /**
   * Chụp vị trí cuộn RỒI mới xin tin nhắn cũ.
   *
   * Phải chụp ở đây chứ không phải ở component cha: cha không cầm khung cuộn,
   * và tới lúc `setMessages` chạy xong thì `scrollHeight` đã đổi rồi.
   */
  /**
   * Ảnh chụp vị trí cuộn ngay TRƯỚC khi chèn tin nhắn cũ vào đầu danh sách.
   *
   * Chèn vào đầu làm nội dung cao thêm, và nếu không bù lại thì chỗ người dùng
   * đang đọc bị đẩy tụt xuống đúng bằng phần vừa thêm — cảm giác như trang tự
   * nhảy đi mất.
   */
  const prependSnapshotRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);

  /** Lần đổi `messages.length` này đến TỪ việc chèn đầu, không phải tin mới. */
  const justPrependedRef = useRef(false);

  /** Mốc ở ĐẦU danh sách — lọt vào tầm nhìn nghĩa là đã cuộn lên hết. */
  const topSentinelRef = useRef<HTMLDivElement | null>(null);

  const requestOlder = useCallback(
    (all = false) => {
      if (!onLoadOlder || isLoadingOlder) return;
      const container = scrollContainerRef.current;
      if (container) {
        prependSnapshotRef.current = {
          scrollHeight: container.scrollHeight,
          scrollTop: container.scrollTop,
        };
      }
      onLoadOlder(all);
    },
    [onLoadOlder, isLoadingOlder]
  );

  /**
   * Cuộn tới đầu danh sách thì tự tải phần cũ hơn.
   *
   * Đây là tầng TIỆN LỢI. Nó hỏng thì người dùng vẫn còn nút "tải toàn bộ" bên
   * dưới — cố ý không để tầng này thành đường duy nhất, vì đó chính là chỗ
   * Gemini kẹt người dùng lại giữa cuộc trò chuyện của họ.
   */
  useEffect(() => {
    const target = topSentinelRef.current;
    if (!target || !hasOlder || olderError) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) requestOlder();
      },
      { root: scrollContainerRef.current, rootMargin: "300px" }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasOlder, olderError, requestOlder]);



  /**
   * Bù lại vị trí cuộn NGAY trong pha layout, trước khi trình duyệt vẽ.
   *
   * Dùng `useLayoutEffect` chứ không phải `useEffect`: với `useEffect` thì
   * trình duyệt kịp vẽ một khung hình ở vị trí sai rồi mới nhảy về — đúng cái
   * giật mà cả đoạn này sinh ra để tránh.
   */
  useLayoutEffect(() => {
    const snapshot = prependSnapshotRef.current;
    const container = scrollContainerRef.current;
    if (!snapshot || !container) return;

    prependSnapshotRef.current = null;
    justPrependedRef.current = true;
    container.scrollTop = snapshot.scrollTop + (container.scrollHeight - snapshot.scrollHeight);
  }, [messages.length]);

  // Vừa có tin nhắn mới (người dùng gửi, hoặc AI bắt đầu trả lời) thì luôn kéo
  // về đáy, kể cả khi trước đó người dùng đã cuộn lên đọc lại.
  //
  // TRỪ khi số tin nhắn đổi vì vừa CHÈN THÊM PHẦN CŨ. Không có nhánh này thì
  // cuộn lên tải tin cũ sẽ lập tức bị kéo ngược xuống đáy — tức là tính năng tự
  // phá chính nó. `useLayoutEffect` ở trên chạy trước effect này, nên cờ đã
  // được đặt sẵn khi tới đây.
  useEffect(() => {
    if (justPrependedRef.current) {
      justPrependedRef.current = false;
      return;
    }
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

  // Chốt bám đáy được NHẢ và BẬT LẠI bằng hai nguồn khác nhau, có chủ ý.
  //
  // NHẢ: ưu tiên nghe thao tác thật của người dùng (lăn chuột, vuốt, phím), và
  // quyết định NGAY trong sự kiện, không đo vị trí cuộn, vì hai lý do. Một:
  // lệnh cuộn do chính code phát ra cũng sinh sự kiện `scroll`, trình duyệt
  // không phân biệt được — trong lúc stream nội dung phình liên tục, phép đo đọc
  // `scrollHeight` mới với `scrollTop` cũ, ra khoảng hở lớn hơn ngưỡng rồi tự
  // tắt chốt dù người dùng không đụng gì. Hai: nếu hoãn phép đo sang khung hình
  // sau, vòng `pin()` (cũng chạy mỗi khung, lại được đăng ký trước) đã kịp kéo
  // về đáy trước khi đo — lúc nào cũng thấy "đang ở đáy" nên chốt không bao giờ
  // nhả, đúng triệu chứng không cuộn lên đọc lại được. Hướng cuộn đã nằm sẵn
  // trong `deltaY`, không cần đo gì thêm.
  //
  // Ngoại lệ: kéo thanh cuộn và cuộn bằng nút giữa chuột không sinh wheel/
  // touch/key gì cả — chỉ có `scroll`. Hai lý do trên vẫn đúng nhưng không còn
  // lựa chọn nào khác ngoài đo vị trí, nên `handleScroll` so `scrollTop` với
  // lần trước (không phải với `scrollHeight`) để biết hướng, tránh đúng cái
  // bẫy khoảng-hở-do-code-tự-cuộn ở lý do Một.
  //
  // BẬT LẠI (và một lưới an toàn để NHẢ): chỗ này thì đo trên `scroll` mới
  // đúng, vì sự kiện bắn ra sau khi trình duyệt đã cập nhật `scrollTop`. Cuộn
  // do code phát ra cũng lọt vào đây nhưng vô hại: nó chỉ dừng ở đáy, mà bật
  // lại một chốt đang bật là không làm gì.
  //
  // `handleScroll` còn phải tự NHẢ chốt cho các kiểu cuộn không sinh wheel/
  // touch/key: kéo thanh cuộn bằng chuột, hoặc cuộn bằng nút giữa (phổ biến
  // trên Windows). Cả hai chỉ bắn ra sự kiện `scroll` nên phải bắt ở đây.
  const handleWheel = (e: React.WheelEvent) => {
    if (e.deltaY < 0) stickToBottomRef.current = false;
  };

  // Chạm và bàn phím không có dấu hiệu hướng rõ như deltaY, nên không đo gì cả
  // — cứ nhả chốt vô điều kiện. Nếu thao tác đó thực ra không rời khỏi đáy,
  // `handleScroll` bên dưới sẽ bật lại chốt ngay khi sự kiện `scroll` bắn ra.
  const handleTouchOrKey = () => {
    stickToBottomRef.current = false;
  };

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const previous = lastScrollTopRef.current;
    lastScrollTopRef.current = el.scrollTop;

    // Đang đi LÊN thì nhả chốt, và THOÁT LUÔN — không xét bật lại trong cùng
    // lần chạy này.
    //
    // Đây chính là chỗ từng hỏng: trước đây sau khi nhả, phép kiểm tra "còn
    // cách đáy dưới 80px?" bên dưới vẫn chạy tiếp và bật lại chốt ngay. Một nấc
    // lăn chuột chỉ dịch ~50px, tức là vẫn nằm trong 80px, nên chốt bật lại
    // tức thì rồi khung hình sau `pin()` giật tuột về đáy. Người dùng lăn bao
    // nhiêu lần cũng không tích đủ khoảng cách để thoát ra — đúng triệu chứng
    // "cứng ngắc, không cuộn lên đọc lại được".
    //
    // Cũng là lưới an toàn cho các kiểu cuộn không sinh wheel/touch/key: kéo
    // thanh cuộn, hoặc cuộn bằng nút giữa chuột.
    if (el.scrollTop < previous - 1) {
      stickToBottomRef.current = false;
      return;
    }

    // Tới đây nghĩa là đang đứng yên hoặc đi XUỐNG. Ngưỡng 80px: về sát đáy thì
    // bám trở lại. Nội dung phình ra trong lúc chốt đang nhả không lọt vào đây,
    // vì nó không làm `scrollTop` đổi nên không bắn ra sự kiện `scroll` nào.
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) {
      stickToBottomRef.current = true;
    }
  };

  // Dựa vào "đã có gì để đọc chưa", KHÔNG dựa vào trạng thái kết nối — xem
  // src/lib/typing-indicator.ts để biết vì sao cách cũ để lộ một khoảng chết.
  const showTypingDots = shouldShowTypingDots(messages, isLoading);

  // Server báo xuống lượt này CÓ tra cứu hay không, ngay ở phần mở đầu luồng —
  // xem `messageMetadata` trong api/chat/route.ts. Không còn hẹn giờ, không còn
  // đoán: bản đầu đoán theo thời gian và hiện nhầm với mọi câu trả lời chậm.
  const tinCuoi = messages[messages.length - 1];
  const metadata = tinCuoi?.metadata as { searching?: boolean; reading?: boolean } | undefined;
  const dangTimKiem = shouldShowSearchingLabel({
    showingDots: showTypingDots,
    serverSaysSearching: metadata?.searching,
  });
  const waitingLabel = dangTimKiem
    ? "Đang đọc kết quả tìm kiếm trên web"
    : metadata?.reading
      ? "Đang đọc tệp…"
      : null;
  // Chỉ những tin còn được gửi lên model.
  const hasFile = messages
    .slice(-MAX_HISTORY_MESSAGES)
    .some((message) => message.parts.some((part) => isFileUIPart(part) && !part.mediaType.startsWith("image/")));

  // Chỉ số của tin nhắn assistant rỗng đang chờ chữ, hoặc -1 nếu không có.
  // Nó bị BỎ QUA khi vẽ: khối dấu chấm bên dưới đứng thay chỗ cho nó. Vẽ cả hai
  // thì màn hình có một avatar trống ở trên và ba dấu chấm ở hàng dưới.
  const lastIndex = messages.length - 1;
  const pendingIndex =
    showTypingDots && lastIndex >= 0 && isPendingAssistantMessage(messages[lastIndex])
      ? lastIndex
      : -1;

  // Chưa có tin nhắn nào -> màn hình chào dùng chung với trang /chat.
  if (messages.length === 0) {
    return <ChatWelcome>{chatInputComponent}</ChatWelcome>;
  }

  // ── Layout danh sách tin nhắn khi đã bắt đầu chat ──
  // `mt-14` chừa chỗ cho nút "..." nổi ở góc trên bên phải (ChatMenu).
  //
  // Phải là MARGIN của khung cuộn chứ không phải padding: padding nằm bên trong
  // vùng cuộn nên chỉ đẩy tin nhắn đầu tiên xuống, cuộn tiếp là các tin nhắn sau
  // vẫn trôi lên nằm dưới nút. Margin thì cả khung cuộn bắt đầu bên dưới nút,
  // không tin nhắn nào chạm tới được.
  //
  // Và phải đặt ở ĐÂY chứ không phải ở <main>: nhánh này chỉ chạy khi đã có tin
  // nhắn. Đặt ở main thì đệm áp cho cả màn hình chào — vốn căn giữa — nên nội
  // dung bị lệch xuống nửa phần đệm, kể cả ở đoạn chat mới tạo chưa có tin nhắn.
  return (
    <div
      ref={scrollContainerRef}
      onWheel={handleWheel}
      onTouchMove={handleTouchOrKey}
      onKeyDown={handleTouchOrKey}
      onScroll={handleScroll}
      // scrollbar-none: khung này cố ý không có thanh cuộn. Trước đây khai
      // bằng inline style `scrollbarWidth: "none"` — chỉ Firefox và Chrome mới
      // đây hiểu, mà app lại có ::-webkit-scrollbar tuỳ biến nên Chrome đi theo
      // đường webkit và vẫn vẽ thanh. Class trong globals.css khai cả hai.
      className="flex-1 overflow-y-auto mt-14 scrollbar-none"
      style={{ borderBottom: "1px solid var(--nc-divider)" }}
    >
      <div ref={contentRef} className="w-full pb-4">
        {hasOlder && (
          <div
            ref={topSentinelRef}
            className="mx-auto flex w-full max-w-3xl flex-col items-center gap-2 px-4 py-4"
          >
            {olderError ? (
              // Tải hỏng thì nói ra và cho bấm lại. Một khoảng trắng câm là
              // đúng thứ khiến người dùng tưởng mình vừa mất dữ liệu.
              <>
                <p className="text-[13px]" style={{ color: "var(--nc-sb-muted)" }}>
                  Không tải được tin nhắn cũ.
                </p>
                <button
                  type="button"
                  onClick={() => requestOlder()}
                  className="rounded-full border px-4 py-1.5 text-[13px] transition cursor-pointer hover:bg-nc-popup-hover"
                  style={{ borderColor: "var(--nc-popup-border)" }}
                >
                  Thử lại
                </button>
              </>
            ) : isLoadingOlder ? (
              <div role="status">
                <Loader2 className="h-4 w-4 animate-spin" style={{ color: "var(--nc-sb-muted)" }} />
                <span className="sr-only">Đang tải tin nhắn cũ hơn</span>
              </div>
            ) : (
              // ĐƯỜNG THOÁT, luôn có mặt khi còn tin cũ. Phần cuộn-tự-tải ở
              // trên chỉ là tiện lợi; nút này là lời bảo đảm rằng không ai bị
              // kẹt giữa cuộc trò chuyện của chính mình.
              <button
                type="button"
                onClick={() => requestOlder(true)}
                className="rounded-full border px-4 py-1.5 text-[13px] transition cursor-pointer hover:bg-nc-popup-hover"
                style={{ borderColor: "var(--nc-popup-border)", color: "var(--nc-sb-muted)" }}
              >
                Tải toàn bộ cuộc trò chuyện
              </button>
            )}
          </div>
        )}

        {messages.map((msg, index) => {
          const isLast = index === messages.length - 1;
          if (index === pendingIndex) return null;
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
                // chạy animation hiện chữ dần (xem use-smooth-text.ts) thay vì hiện
                // trọn nội dung ngay lập tức.
                isStreaming: isLast && msg.role === "assistant" && status === "streaming",
                model: (msg.metadata as { model?: string } | undefined)?.model ?? null,
                // Khối gợi ý tìm kiếm đi cùng metadata thay vì part, và server
                // gắn nó theo đúng hình dạng này ở cả lượt stream lẫn lúc dựng
                // lại từ database — nên chỗ này không cần biết tin nhắn đến từ
                // đâu, y như nhãn model ngay trên.
                searchEntryPoint:
                  (msg.metadata as { searchEntryPoint?: string } | undefined)
                    ?.searchEntryPoint ?? null,
                attachments: msg.parts.filter(isFileUIPart).map((part) => ({
                  mediaType: part.mediaType,
                  filename: part.filename,
                  url: part.url,
                })),
                // Nguồn tra cứu web đi cùng đường với tệp đính kèm: cả hai đều
                // là part chuẩn của UIMessage, cả hai đều được `toUIMessage`
                // dựng lại khi tải trang, nên chỗ này không cần biết tin nhắn
                // đến từ luồng hay từ database.
                sources: msg.parts
                  .filter((part) => part.type === "source-url")
                  .map((part) => ({ url: part.url, title: part.title ?? part.url })),
              }}
              isLast={isLast}
              isLoading={isLoading}
              trailingCount={messages.length - 1 - index}
              onRegenerate={onRegenerate}
              onEdit={onEdit}
              feedback={msg.id ? feedback[msg.id]?.value ?? null : null}
              onFeedback={onFeedback}
            />
          );
        })}

        {/* ── Typing dots ── */}
        {showTypingDots && (
          <div className="flex w-full justify-start py-5">
            <div className="w-full max-w-3xl mx-auto flex gap-4 items-start px-4">
              {/* max-sm:hidden phải khớp với avatar trong chat-message.tsx —
                  hai khối thay chỗ cho nhau đúng lúc chữ đầu tiên về, nên chỉ
                  một bên ẩn là avatar sẽ nhấp nháy ra rồi biến mất. */}
              <div className="flex-shrink-0 pt-0.5 max-sm:hidden">
                {/* PHẢI giống hệt avatar trong chat-message.tsx — cùng icon,
                    cùng class. Khối này và tin nhắn thật thay chỗ cho nhau, nên
                    lệch một chi tiết là lúc chữ về avatar sẽ nhảy. */}
                <NovaLogo size={28} className="rounded-[25%]" />
              </div>

              <div className="flex items-center gap-1.5 py-2">
                <span className="typing-dot h-2 w-2 rounded-full" style={{ backgroundColor: "var(--nc-sidebar-muted)" }} />
                <span className="typing-dot h-2 w-2 rounded-full" style={{ backgroundColor: "var(--nc-sidebar-muted)" }} />
                <span className="typing-dot h-2 w-2 rounded-full" style={{ backgroundColor: "var(--nc-sidebar-muted)" }} />
                {/* Giữ NGUYÊN ba dấu chấm và chỉ thêm chữ bên cạnh: dấu chấm là
                    thứ nói "vẫn đang chạy", còn dòng chữ nói "vì sao lâu". Thay
                    hẳn dấu chấm bằng chữ thì mất phần chuyển động, và một dòng
                    chữ đứng im lại giống app treo hơn. */}
                {waitingLabel && (
                  <span
                    className="ml-1.5 text-[13px]"
                    style={{ color: "var(--nc-sidebar-muted)" }}
                  >
                    {waitingLabel}
                  </span>
                )}
                {selfHosted && status === "submitted" && <GpuStartingLabel withFile={hasFile} />}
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