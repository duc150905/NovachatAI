"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MessageFeedback } from "@/db/schema";
import { setMessageFeedback } from "@/app/chat/feedback-actions";
import { buildFeedbackMap, type FeedbackSourceMessage } from "@/lib/feedback-map";
import { createWriteQueue } from "@/lib/write-queue";
import { retryOnce } from "@/lib/retry-once";
import { reportError } from "@/lib/report-error";

/**
 * Trạng thái thích/không thích của từng tin nhắn, tách khỏi `chat-client.tsx`.
 *
 * Tách vì tệp đó đã 765 dòng và đây là mảng state khép kín nhất trong đó: nó
 * chỉ cần biết đang ở đoạn chat nào và danh sách tin nhắn ban đầu, không dính
 * gì tới luồng trả lời, tệp đính kèm hay việc tải tin nhắn cũ.
 *
 * Toàn bộ phần thân chuyển sang đây NGUYÊN VĂN, kể cả các dòng eslint-disable
 * và những chú thích giải thích vì sao chúng cần thiết — chúng ghi lại những
 * cái bẫy đã trả giá một lần rồi.
 */
export function useMessageFeedback({
  chatId,
  initialMessages,
  showToast,
}: {
  chatId: string;
  /** Đúng kiểu mà `buildFeedbackMap` cần — không phải UIMessage của AI SDK. */
  initialMessages: FeedbackSourceMessage[];
  showToast: (message: string) => void;
}) {
  // Phản hồi đi SONG SONG với messages thay vì nằm trong UIMessage. Kiểu đó của
  // AI SDK không có chỗ cho nó, và chat-messages.tsx dựng lại mỗi tin nhắn hoàn
  // toàn từ `parts` nên thứ gì ngoài `parts` đều bị rơi. Nhét vào `metadata` thì
  // đi được, nhưng metadata theo request lên server ở mọi lượt — tức trả tiền
  // token để gửi cho model một lượt bấm thích mà nó buộc phải bỏ qua.
  const [feedback, setFeedback] = useState<
    Record<string, { value: MessageFeedback; reason: string | null }>
  >(() => buildFeedbackMap(initialMessages));

  // <ChatClient> không được gắn `key` theo chatId ở page.tsx (src/app/chat/[chatId]/page.tsx),
  // nên React TÁI SỬ DỤNG đúng instance này khi người dùng bấm sang đoạn chat
  // khác từ sidebar — state `feedback` phía trên vẫn còn nguyên map của đoạn
  // chat CŨ, nút thích/không thích của đoạn chat mới hiện không màu cho tới khi
  // tải lại trang. Theo đúng cách sidebar đã xử lý (chat-sidebar.tsx, effect
  // đồng bộ initialSessions): dựng lại map khi ĐỔI đoạn chat.
  //
  // Chỉ theo dõi `chatId`, KHÔNG theo dõi `initialMessages`: renameChatSession,
  // togglePinChatSession, deleteChatSession đều gọi revalidatePath("/chat"), tạo
  // ra một mảng `initialMessages` MỚI dù vẫn cùng một đoạn chat. Nếu effect này
  // chạy theo mảng đó, một bản đọc server cũ hơn lượt bấm vừa rồi sẽ dựng lại map
  // và xoá mất dấu thích người dùng vừa đặt, trước khi bản ghi mới kịp trả về.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- chỉ dựng lại khi ĐỔI đoạn chat, xem chú thích trên
    setFeedback(buildFeedbackMap(initialMessages));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- CHỈ phụ thuộc chatId, không phải initialMessages — xem chú thích trên
  }, [chatId]);

  // Một hàng đợi cho cả component, giữ qua mọi lần render: dựng lại ở mỗi lần
  // render thì mỗi lượt bấm lại có hàng đợi riêng, tức là không xếp hàng gì cả.
  const feedbackWrites = useRef(createWriteQueue()).current;

  const handleFeedback = useCallback(
    async (messageId: string, value: MessageFeedback | null, reason?: string) => {
      // `previous` và giá trị lạc quan của LƯỢT NÀY đều được đọc/ghi ngay trong
      // cùng một updater của setFeedback, không phải từ một biến chụp sẵn trước
      // đó (kể cả một ref mirror như trước) — updater luôn thấy đúng state đang
      // xếp hàng mới nhất, kể cả khi nhiều lượt bấm xếp chồng trước khi lượt đầu
      // kịp render.
      let previous: { value: MessageFeedback; reason: string | null } | undefined;
      let ownEntry: { value: MessageFeedback; reason: string | null } | undefined;

      // Đổi màu nút ngay. Đây là thao tác phụ, không đáng để người dùng ngồi chờ
      // một vòng mạng — và cũng không đáng một spinner.
      setFeedback((prev) => {
        previous = prev[messageId];
        const next = { ...prev };
        if (value === null) {
          delete next[messageId];
          ownEntry = undefined;
        } else {
          ownEntry = { value, reason: reason ?? null };
          next[messageId] = ownEntry;
        }
        return next;
      });

      try {
        // XẾP HÀNG THEO messageId, không gọi thẳng. Một lần bấm 👎 sinh ra HAI
        // lệnh ghi — lệnh đầu "down, chưa có lý do" đi ngay lúc bấm, lệnh sau
        // "down + lý do" đi khi người dùng chọn xong trong hộp thoại. Không
        // xếp hàng thì lệnh đầu về đích sau lệnh sau sẽ ghi đè lý do về NULL:
        // người dùng gõ xong, bấm gửi, thấy mọi thứ bình thường, và cái họ
        // viết biến mất không dấu vết.
        //
        // THỬ LẠI MỘT LẦN vì một cuộc đua khác: thanh phản hồi hiện ra khi
        // luồng trả lời đóng, mà hàng tin nhắn của trợ lý cũng được ghi đúng
        // lúc đó. Câu trả lời rất ngắn thì cú bấm có thể tới trước, và người
        // dùng nhận "không lưu được" cho một thao tác hợp lệ. Lệnh này là một
        // UPDATE với đúng các giá trị đó nên gọi lại vô hại.
        await feedbackWrites.run(messageId, () =>
          retryOnce(() => setMessageFeedback(messageId, value, reason), { delayMs: 700 })
        );
      } catch (error) {
        reportError("chat/phản hồi", error);

        // CHỈ hoàn tác nếu ô này vẫn còn đúng giá trị lạc quan mà LƯỢT NÀY vừa
        // đặt. Không có điều kiện này: bấm 👍 rồi bấm 👎 trước khi lượt 👍 kịp
        // ghi xong — nếu lượt 👍 thất bại, catch của nó sẽ xoá sạch ô dù 👎 đã
        // ghi thành công ở server, vì catch của lượt cũ chạy sau và đè lên ý
        // định mới hơn. So khớp bằng giá trị đọc TRỰC TIẾP từ state hiện tại
        // trong updater, không phải từ biến đã chụp trước — biến chụp trước có
        // thể đã lệch khỏi lượt bấm mới nhất.
        setFeedback((prev) => {
          const current = prev[messageId];
          const stillOurs =
            ownEntry === undefined
              ? current === undefined
              : current !== undefined &&
                current.value === ownEntry.value &&
                current.reason === ownEntry.reason;
          if (!stillOurs) return prev;

          const next = { ...prev };
          if (previous) next[messageId] = previous;
          else delete next[messageId];
          return next;
        });
        showToast("Không lưu được phản hồi, thử lại sau.");
      }
    },
    [feedbackWrites, showToast]
  );

  return { feedback, handleFeedback };
}
