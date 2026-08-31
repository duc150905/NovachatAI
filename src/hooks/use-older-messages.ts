"use client";

import { useCallback, useState } from "react";
import type { UIMessage } from "ai";
import { getChatMessages } from "@/app/chat/actions";
import { reportError } from "@/lib/report-error";
import { isChatUIMessage, toUIMessage, type DBMessage } from "@/lib/chat-ui-message";

/**
 * Phần "cuộn lên để đọc tin nhắn cũ", tách khỏi `chat-client.tsx`.
 *
 * Bước HAI trong ba bước tách tệp đó. Chọn mảng này vì nó là cụm state khép
 * kín thứ hai: bốn ô state chỉ phục vụ đúng một việc, và thứ duy nhất nó cần
 * từ bên ngoài là `setMessages` của useChat.
 *
 * Toàn bộ phần thân chuyển sang đây NGUYÊN VĂN. Ba chú thích trong đó ghi lại
 * ba cái bẫy đã trả giá: vì sao phải đặt lại cờ theo `chatId`, vì sao mốc lùi
 * là state chứ không phải ref, và vì sao việc chỉnh state ngay trong lúc render
 * là ĐÚNG ở đây chứ không phải cẩu thả.
 */
export function useOlderMessages({
  chatId,
  initialMessages,
  initialHasMore,
  setMessages,
}: {
  chatId: string;
  initialMessages: DBMessage[];
  initialHasMore: boolean;
  setMessages: (updater: (current: UIMessage[]) => UIMessage[]) => void;
}) {
  /**
   * Còn tin nhắn cũ hơn những gì đang hiện hay không.
   *
   * Đặt lại theo `chatId`: chuyển sang đoạn chat khác mà giữ cờ cũ sẽ khiến một
   * cuộc trò chuyện ngắn vẫn mọc ra lời mời tải thêm, hoặc tệ hơn, một cuộc dài
   * lại giấu mất phần cũ.
   */
  const [hasOlder, setHasOlder] = useState<boolean>(initialHasMore);
  const [isLoadingOlder, setIsLoadingOlder] = useState<boolean>(false);
  const [olderError, setOlderError] = useState<boolean>(false);

  /**
   * Mốc lùi: `createdAt` của tin nhắn CŨ NHẤT đang hiện.
   *
   * Phải giữ riêng vì `UIMessage` của AI SDK KHÔNG mang `createdAt` — không có
   * nó thì không tính được mốc để hỏi phần cũ hơn. An toàn với việc sửa và tạo
   * lại tin nhắn: những thao tác đó chỉ đụng phần ĐUÔI, còn mốc này chỉ đi lùi
   * về quá khứ mỗi lần chèn thêm.
   *
   * Là STATE chứ không phải ref: nó được đặt lại ngay trong lúc render khi đổi
   * đoạn chat, và ghi vào một ref lúc render là điều React cấm — ref không kích
   * hoạt vẽ lại nên giá trị đọc ra sẽ là của lần render trước.
   */
  const [oldestCreatedAt, setOldestCreatedAt] = useState<Date | null>(
    initialMessages[0]?.createdAt ?? null
  );

  /**
   * Đặt lại khi ĐỔI đoạn chat.
   *
   * Chỉnh state ngay trong lúc render thay vì trong một effect: React thấy
   * state đổi trước khi kịp vẽ nên nó bỏ kết quả dở dang và tính lại, không có
   * khung hình nào lọt ra ngoài. Làm bằng effect thì đoạn chat mới hiện đúng
   * một khung hình với cờ của đoạn cũ — và eslint chặn đúng vì lý do đó.
   *
   * So theo `chatId` chứ không theo `initialHasMore`: router refresh chạy sau
   * mỗi tin nhắn và dựng lại props, nên bám vào giá trị sẽ đặt lại cờ giữa lúc
   * người dùng đang đọc phần cũ vừa tải về.
   */
  const [renderedChatId, setRenderedChatId] = useState(chatId);
  if (chatId !== renderedChatId) {
    setRenderedChatId(chatId);
    setHasOlder(initialHasMore);
    setOlderError(false);
    setOldestCreatedAt(initialMessages[0]?.createdAt ?? null);
  }

  /**
   * Chèn thêm tin nhắn cũ vào ĐẦU danh sách.
   *
   * `all = true` là ĐƯỜNG THOÁT: tải trọn cuộc trò chuyện trong một lượt. Nó
   * tồn tại vì phần cuộn-tải-dần có thể hỏng, và khi nó hỏng thì người dùng
   * không được kẹt giữa cuộc trò chuyện của chính mình. Đó đúng là điều đang
   * xảy ra trên Gemini — diễn đàn của họ đầy người cuộn lên tới một điểm rồi
   * không đi tiếp được, và câu duy nhất họ nhận được là "hãy tải lại trang".
   */
  const loadOlderMessages = useCallback(
    async (all = false) => {
      if (isLoadingOlder) return;
      if (!all && !oldestCreatedAt) return;

      setIsLoadingOlder(true);
      setOlderError(false);
      try {
        const page = all
          ? await getChatMessages(chatId, { limit: 0 })
          : await getChatMessages(chatId, { before: oldestCreatedAt! });

        if (page.messages.length > 0) {
          setOldestCreatedAt(page.messages[0].createdAt);
        }

        const older = page.messages.filter(isChatUIMessage).map(toUIMessage);
        setMessages((current) => {
          // Lọc trùng theo id: lượt "tải toàn bộ" trả về cả những tin đang hiện.
          const seen = new Set(current.map((m) => m.id));
          return [...older.filter((m) => !seen.has(m.id)), ...current];
        });
        setHasOlder(page.hasMore);
      } catch (error) {
        reportError("chat/tin nhắn cũ", error);
        // KHÔNG nuốt lỗi. Một khoảng trắng câm là đúng thứ khiến người dùng
        // tưởng mình vừa mất dữ liệu; giao diện sẽ hiện nút thử lại.
        setOlderError(true);
      } finally {
        setIsLoadingOlder(false);
      }
    },
    [chatId, isLoadingOlder, oldestCreatedAt, setMessages]
  );

  return { hasOlder, isLoadingOlder, olderError, loadOlderMessages };
}
