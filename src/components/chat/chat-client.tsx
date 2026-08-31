"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import { attachmentHref } from "@/lib/attachment-source";
import { uploadAttachments } from "@/lib/upload-attachment";
import { DefaultChatTransport, isFileUIPart, type UIMessage } from "ai";
import ChatMessages from "./chat-messages";
import ChatInput from "./chat-input";
import type { MessageAttachment, MessageFeedback } from "@/db/schema";
import { getChatMessages } from "@/app/chat/actions";
import { setMessageFeedback } from "@/app/chat/feedback-actions";
import { useToast } from "@/components/ui/toast";
import { takePendingAttachments } from "@/lib/pending-attachments";
import { buildFeedbackMap } from "@/lib/feedback-map";
import { useModelTier, getModelTier } from "@/hooks/use-model-tier";
import { decideRetry } from "@/lib/chat-retry";
import { createWriteQueue } from "@/lib/write-queue";
import { retryOnce } from "@/lib/retry-once";
import { parseRateLimited, rateLimitNotice } from "@/lib/rate-limit-notice";
import { reportError } from "@/lib/report-error";

// Trần số lần TỰ ĐỘNG gửi lại vì model chết (không tính lần người dùng tự bấm
// "Thử lại"). Xem chat-retry.ts để biết vì sao logic chọn có-nên-gửi-lại được
// tách thành hàm thuần decideRetry thay vì nằm trực tiếp trong onError bên dưới.
const MAX_MODEL_RETRIES = 2;

interface DBMessage {
  id: string;
  chatId: string;
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  attachments?: MessageAttachment[] | null;
  createdAt: Date;
  feedback?: MessageFeedback | null;
  feedbackReason?: string | null;
  model?: string | null;
}

interface ChatClientProps {
  chatId: string;
  initialMessages: DBMessage[];
  /** Còn tin nhắn cũ hơn trang đầu hay không. */
  initialHasMore: boolean;
}

type ChatUIRole = UIMessage["role"];

function isChatUIMessage(message: DBMessage): message is DBMessage & { role: ChatUIRole } {
  return message.role === "system" || message.role === "user" || message.role === "assistant";
}

/**
 * Tính id của tin nhắn CUỐI CÙNG cần giữ lại, để báo cho server biết phải xoá
 * mọi thứ sau nó trước khi ghi lượt mới — dùng khi sửa tin nhắn hoặc tạo lại
 * câu trả lời. Suy ra từ chính mảng `messages` (đã được useChat cắt sẵn ở phía
 * client cho `messageId` đang thao tác), KHÔNG đoán theo vị trí cố định.
 *
 * Gửi tường minh thay vì để server tự SUY RA (ví dụ: xoá mọi tin nhắn mà body
 * lần này không gửi kèm) là chủ đích: nếu server tự suy luận, một tab cũ còn
 * mở — vốn đang giữ trong bộ nhớ một danh sách tin nhắn ngắn hơn — có thể gửi
 * lượt chat của riêng nó và vô tình xoá sạch những tin nhắn mà một tab khác
 * vừa ghi thêm. Đây chính là lỗi mà cả thay đổi lưu trữ tăng dần này được làm
 * ra để loại bỏ, nên tín hiệu xoá phải do client nói rõ, không được đoán ngầm.
 */
function computeTruncateAfterMessageId(
  trigger: "submit-message" | "regenerate-message",
  messageId: string | undefined,
  messages: UIMessage[]
): string | undefined {
  if (trigger === "regenerate-message") {
    // `regenerate()` của AI SDK đã tự cắt `state.messages` tới đúng ngay TRƯỚC
    // tin nhắn bị tạo lại (kể cả khi gọi không kèm id, tức tạo lại tin cuối)
    // trước khi gửi request — nên tin cuối cùng còn lại trong mảng ở đây chính
    // là tin cần giữ lại, không cần tìm theo id.
    return messages.length > 0 ? messages[messages.length - 1].id : undefined;
  }

  if (messageId == null) {
    // Gửi bình thường (submit-message không kèm messageId): không sửa, không
    // tạo lại — không có gì để xoá, bỏ hẳn trường này.
    return undefined;
  }

  // Sửa tin nhắn: `sendMessage({ ..., messageId })` giữ nguyên tin đó ở cuối
  // mảng (đã thay nội dung mới) thay vì cắt bỏ nó. Tìm đúng vị trí của nó rồi
  // lấy tin ngay trước đó; nếu nó đang là tin đầu tiên thì không có gì phía
  // trước để giữ — trả về undefined, khớp với đường "không xoá gì" ở server.
  const index = messages.findIndex((m) => m.id === messageId);
  return index > 0 ? messages[index - 1].id : undefined;
}


/**
 * Một hàng trong database thành một tin nhắn mà AI SDK hiểu.
 *
 * Ở phạm vi module, KHÔNG nằm trong component: cùng phép đổi này dùng cho tin
 * nhắn tải lúc mở trang và cho tin nhắn cũ tải thêm khi cuộn lên. Hai bản chép
 * riêng sẽ lệch nhau ngay lần đầu ai đó sửa một bên — và triệu chứng sẽ là ảnh
 * hoặc nhãn model chỉ hỏng ở phần cuộn lên.
 */
function toUIMessage(m: DBMessage): UIMessage {
  return {
    id: m.id,
    role: m.role as UIMessage["role"],
    // Cùng hình dạng với metadata mà server gắn lúc stream, nên
    // chat-messages.tsx chỉ đọc `msg.metadata` và không cần biết tin nhắn này
    // đến từ luồng hay từ database.
    metadata: m.model ? { model: m.model } : undefined,
    parts: [
      { type: "text" as const, text: m.content },
      // Quy CẢ HAI dạng đính kèm về một địa chỉ dùng được: data URL giữ nguyên,
      // đường dẫn Storage thành `/api/attachments/...` (route tự ký URL ngắn
      // hạn ở mỗi lượt tải).
      ...(m.attachments ?? []).flatMap((att) => {
        const href = attachmentHref(att);
        if (!href) return [];
        return [
          {
            type: "file" as const,
            mediaType: att.mediaType,
            filename: att.filename,
            url: href,
          },
        ];
      }),
    ],
  };
}

export default function ChatClient({
  chatId,
  initialMessages,
  initialHasMore,
}: ChatClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const promptParam = searchParams.get("prompt");
  const didSendInitialPrompt = useRef(false);
  // Chỉ chờ tên đoạn chat đúng một lần — tên chỉ được sinh cho lượt đầu tiên.
  const didWaitForTitle = useRef(false);
  // Đếm số lần đã tự gửi lại vì model chết. Có TRẦN là bắt buộc: không có nó,
  // một chuỗi cạn sạch sẽ khiến client và server ping-pong vô hạn.
  //
  // Bộ đếm này TRẢI DÀI QUA NHIỀU LƯỢT GỬI, không phải ngân sách riêng cho
  // từng tin nhắn: nó CHỈ được xoá về 0 khi một lượt THỰC SỰ THÀNH CÔNG (xem
  // điều kiện `!isError && !isAbort` trong `onFinish` bên dưới) — gửi một
  // tin nhắn MỚI không tự mở lại ngân sách. Đây là cố ý: một chuỗi vừa thất
  // bại đủ 2 lần liên tiếp khó mà đột nhiên thành công ngay ở tin nhắn kế
  // tiếp của người dùng (cooldown vẫn còn hiệu lực trong database), nên để
  // một tin nhắn mới tự mở lại ngân sách chỉ đổi một vòng lặp vô hạn NHANH
  // thành một vòng lặp vô hạn CHẬM hơn — vẫn tốn một lượt gọi Gemini thật mỗi
  // lần người dùng gõ thêm một câu.
  //
  // Trần 2 chứ không phải bằng độ dài chuỗi: mỗi LƯỢT chỉ cần tìm ra MỘT
  // model còn sống, và cooldown thì ở lại trong database — nên lượt kế tiếp
  // (kể cả ở một tin nhắn khác) đã bỏ qua sẵn những model vừa chết. Trường
  // hợp xấu nhất là người dùng thấy một lỗi và bấm gửi lại thủ công.
  const modelRetriesRef = useRef(0);
  // Có một lượt tự động gửi lại đang chờ/đang chạy hay không — CHỈ dùng để
  // chọn đúng câu chữ hiển thị (xem khối `{error && (...)}` bên dưới), không
  // tham gia quyết định có gửi lại hay không (đó là việc của modelRetriesRef
  // + decideRetry). Không có state này thì "Đang thử model khác…" sẽ hiện cả
  // sau khi đã chạm trần và không còn lượt tự động nào đang chờ nữa — một câu
  // nói dối thầm lặng đứng cạnh nút "Thử lại" thật.
  const [isAutoRetrying, setIsAutoRetrying] = useState(false);
  // Id của hai setTimeout đang chờ (gửi lại tự động 250ms, làm mới tiêu đề
  // 2500ms) — cần huỷ khi KHÔNG CÒN CẦN tới nữa (unmount thật, hoặc chuyển
  // sang đoạn chat khác — xem effect dọn dẹp ngay sau `useChat(...)` bên dưới
  // để biết vì sao hai trường hợp đó KHÔNG giống nhau ở component này).
  const retryTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const titleRefreshTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [input, setInput] = useState("");
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);

  // Bậc chất lượng sống trong một kho ở MODULE-LEVEL (src/hooks/use-model-tier.ts),
  // không phải useState + useEffect đọc localStorage. Lý do không chỉ để tránh
  // trùng code với trang chào /chat (page.tsx) mà còn để SỬA một lỗi thứ tự
  // effect: xem chú thích đầy đủ trong use-model-tier.ts — tóm tắt là closure cũ
  // của effect tự gửi tin nhắn đầu (phía dưới) có thể chạy TRƯỚC khi effect đọc
  // localStorage kịp làm mới closure đó, khiến tin nhắn đầu tiên của một đoạn
  // chat mới luôn đi kèm DEFAULT_TIER dù người dùng vừa chọn "Thông minh" ở
  // trang chào. `tier` ở đây chỉ dùng để RENDER (vẽ đúng nhãn trên nút); mọi nơi
  // GỬI đi phải đọc bằng getModelTier() tại thời điểm gửi, không đóng theo biến
  // này.
  const [tier, handleTierChange] = useModelTier();

  // chuyển File sang định dạng AI SDK hiểu
  const initialUIMessages = useMemo<UIMessage[]>(
    () => initialMessages.filter(isChatUIMessage).map(toUIMessage),
    [initialMessages]
  );

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        body: { chatId },
        // CHÚ Ý: một khi có `prepareSendMessagesRequest`, SDK dùng NGUYÊN body trả
        // về ở đây thay cho body mặc định — body mặc định vốn tự kèm cả `messages`.
        // Vì vậy phải tự đưa lại `messages` (và `chatId` qua `body` — options.body
        // đã gộp sẵn giá trị `{ chatId }` khai báo ở trên) vào, nếu không server sẽ
        // nhận được body thiếu tin nhắn.
        prepareSendMessagesRequest: ({ messages, trigger, messageId, body }) => {
          const truncateAfterMessageId = computeTruncateAfterMessageId(trigger, messageId, messages);
          return {
            body: {
              ...body,
              // GỠ `metadata` trước khi gửi lên: nó chỉ chứa id model để hiện
              // nhãn, mà metadata đi theo request ở MỌI lượt — giữ lại là trả
              // tiền token để gửi cho model một thứ nó buộc phải bỏ qua. Đây
              // đúng là lý do dự án đã từ chối metadata cho `feedback`; gỡ ở
              // đây thì lý do đó không còn.
              //
              // Chọn tường minh từng trường (id, role, parts) thay vì rest-
              // destructure `{ metadata, ...rest }`: config eslint của dự án có
              // `ignoreRestSiblings: false`, nên phần tử bị tách ra vẫn bị coi
              // là biến không dùng dù đặt tên có gạch dưới. Chọn tường minh vừa
              // không cần disable, vừa tự động bỏ luôn mọi trường lạ khác mà
              // UIMessage có thể thêm sau này, không chỉ riêng `metadata`.
              messages: messages.map((m) => ({ id: m.id, role: m.role, parts: m.parts })),
              ...(truncateAfterMessageId ? { truncateAfterMessageId } : {}),
            },
          };
        },
      }),
    [chatId]
  );
  //Xử lí gọi api gửi và nhận dữ liệu,quản lí state messages,cập nhật lại server component 
  const { messages, setMessages, sendMessage, regenerate, status, stop, error } = useChat({
    id: chatId,
    transport,
    messages: initialUIMessages,
    onError: (err) => {
      reportError("chat/trả lời", err);

      // Quyết định gửi lại hay không nằm trong một hàm THUẦN (chat-retry.ts),
      // không viết if/else trực tiếp ở đây — lý do là để có test thật cho thứ
      // tự kiểm tra chuỗi lỗi (ALL_MODELS_EXHAUSTED trước MODEL_EXHAUSTED) và
      // cho cái trần, thay vì chỉ tin vào đọc code bằng mắt.
      const decision = decideRetry({
        errorMessage: err.message,
        attempts: modelRetriesRef.current,
        maxAttempts: MAX_MODEL_RETRIES,
      });

      setIsAutoRetrying(decision.retry);
      if (!decision.retry) return;

      modelRetriesRef.current += 1;
      // Chờ một nhịp trước khi gửi lại: lệnh ghi cooldown ở server không
      // await được (onError phải trả string đồng bộ), nên cho nó thời gian
      // đáp xuống trước khi lượt sau đọc bảng.
      // Không truyền messageId: theo tài liệu của SDK, thiếu nó thì tin nhắn
      // trợ lý CUỐI CÙNG được tạo lại — đúng cái vừa chết. Và `body` nằm
      // chung object với messageId, khác với sendMessage vốn nhận options
      // ở tham số thứ hai.
      //
      // Lưu id vào ref để effect dọn dẹp bên dưới huỷ được nếu component
      // unmount trước khi 250ms trôi qua (ví dụ người dùng bấm sang đoạn chat
      // khác) — không huỷ thì timer vẫn bắn cho đoạn chat đã rời đi.
      retryTimeoutRef.current = setTimeout(() => regenerate({ body: { tier: getModelTier() } }), 250);
    },
    onFinish: ({ isError, isAbort }) => {
      // `onFinish` chạy từ một khối `finally` trong AI SDK (ai/dist/index.mjs),
      // KHÔNG phải callback "thành công" dù tên gợi ý vậy — nó bắn ra ở MỌI
      // lượt, kể cả lượt lỗi, và chạy TRƯỚC KHI lượt gửi lại đã hẹn giờ ở
      // onError phía trên kịp bắn (setTimeout 250ms). Reset vô điều kiện ở
      // đây từng là một lỗi thật: onError đặt trần lên 1 và hẹn giờ gửi lại →
      // onFinish của CHÍNH lượt lỗi đó chạy ngay trong cùng tick → trần bị xoá
      // về 0 → 250ms sau lượt gửi lại chạy, lại lỗi, trần vẫn "còn chỗ" — lặp
      // vô hạn, mỗi vòng là một lượt gọi Gemini thật cộng một vòng xác thực.
      // Chỉ reset khi lượt này THỰC SỰ thành công (không lỗi, không bị huỷ).
      if (!isError && !isAbort) {
        modelRetriesRef.current = 0;
      }
      // `isAutoRetrying` xoá RỘNG hơn `modelRetriesRef` một chút, theo
      // `!isError` chứ không phải `!isError && !isAbort`: khi lỗi thật xảy ra,
      // `onError` ở trên đã chạy TRƯỚC (xem ai/dist/index.mjs — onError nằm
      // trong catch, onFinish nằm trong finally chạy sau) và đã tự đặt đúng
      // giá trị (true nếu vừa hẹn giờ gửi lại, false nếu đã chạm trần/cạn
      // sạch/lỗi không liên quan) — không được ghi đè ở đây. Nhưng khi lỗi là
      // ABORT (người dùng bấm Dừng), `onError` KHÔNG hề chạy (SDK trả sớm
      // trước khi gọi onError — xem cùng file trên), nên nếu một lượt gửi lại
      // tự động đang "chờ" (`isAutoRetrying === true`) mà chính lượt đó bị bấm
      // Dừng, không có nơi nào khác xoá cờ này — nó sẽ treo ở true mãi mãi nếu
      // không xử lý riêng ở đây.
      if (!isError) {
        setIsAutoRetrying(false);
      }
      router.refresh();

      // Làm mới thêm một lần nữa cho lượt trao đổi ĐẦU TIÊN: tên đoạn chat được
      // sinh bằng một lượt gọi model riêng ở server sau khi stream kết thúc (xem
      // generateChatTitle trong api/chat/route.ts), nên lần refresh ngay trên
      // thường chạy trước khi tên kịp ghi vào database — sidebar sẽ còn hiện
      // "Cuộc trò chuyện mới" cho tới lần điều hướng sau.
      if (!didWaitForTitle.current) {
        didWaitForTitle.current = true;
        titleRefreshTimeoutRef.current = setTimeout(() => router.refresh(), 2500);
      }
    },
  });

  // Huỷ hai timer trên (gửi lại tự động 250ms, làm mới tiêu đề 2500ms) khi
  // KHÔNG còn cần tới nữa — cleanup của effect bên dưới chạy cả lúc unmount
  // THẬT SỰ lẫn mỗi lần `chatId` đổi.
  //
  // Phụ thuộc `chatId` chứ không phải mảng rỗng `[]`: comment ở effect đồng
  // bộ `feedback` phía dưới đã ghi rõ — <ChatClient> KHÔNG được gắn `key` theo
  // chatId ở page.tsx, nên React TÁI SỬ DỤNG đúng instance này khi người dùng
  // bấm sang đoạn chat khác từ sidebar, tức component KHÔNG unmount ở đúng
  // cái khoảnh khắc cần huỷ timer nhất. Một cleanup chỉ chạy lúc unmount thật
  // (mảng rỗng) sẽ bỏ sót chính kịch bản mà việc huỷ timer này sinh ra để
  // chặn: bấm sang đoạn chat khác trong lúc timer còn treo, timer vẫn bắn một
  // POST /api/chat thật cho đoạn chat vừa rời đi (transport đã đóng gói sẵn
  // `chatId` CŨ từ lúc lên lịch), tốn một lượt gọi Gemini và có thể ghi thêm
  // một dòng trợ lý vào đúng đoạn chat không còn ai nhìn.
  useEffect(() => {
    return () => {
      if (retryTimeoutRef.current) clearTimeout(retryTimeoutRef.current);
      if (titleRefreshTimeoutRef.current) clearTimeout(titleRefreshTimeoutRef.current);
    };
  }, [chatId]);

  const { showToast } = useToast();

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

  /**
   * Tệp đang bay lên Storage.
   *
   * GIỮ RIÊNG, không gộp vào `isLoading`. Gộp thì nút gửi biến thành nút Dừng
   * trong lúc nạp tệp — mà `stop()` của AI SDK lúc đó không có luồng nào để
   * dừng, nên người dùng bấm vào và không có gì xảy ra.
   */
  const [isUploading, setIsUploading] = useState(false);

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

  const isLoading = status === "submitted" || status === "streaming";
  //  hàm gửi tin nhắn thật sự (được handleSubmit của ChatInput gọi)
  const submitText = useCallback(
    async (text: string, filesOverride?: File[]) => {
      const trimmedText = text.trim();
      // `filesOverride` dùng cho tệp bàn giao từ trang /chat: truyền thẳng vào
      // thay vì set state rồi gọi lại, vì hàm này đã "chụp" lại `pendingFiles`
      // từ lúc được tạo — set state xong gọi ngay vẫn đọc phải mảng cũ.
      const filesToSend = filesOverride ?? pendingFiles;
      if ((!trimmedText && filesToSend.length === 0) || isLoading || isUploading) return;

      if (filesToSend.length > 0) {
        // Nạp tệp lên TRƯỚC khi dọn ô nhập. Dọn trước rồi nạp hỏng là người
        // dùng mất cả câu vừa gõ lẫn tệp vừa chọn, và không có gì lấy lại được.
        setIsUploading(true);
        let parts;
        try {
          parts = await uploadAttachments(filesToSend, chatId);
        } catch (error) {
          reportError("chat/nạp tệp đính kèm", error);
          showToast(
            error instanceof Error ? error.message : "Không tải lên được tệp đính kèm."
          );
          return;
        } finally {
          setIsUploading(false);
        }

        setInput("");
        if (!filesOverride) setPendingFiles([]);

        // `sendMessage` không nhận `text` rỗng, nên gửi kèm tệp không lời nhắn
        // phải bỏ hẳn trường text ra.
        if (trimmedText) {
          sendMessage({ text: trimmedText, files: parts }, { body: { tier: getModelTier() } });
        } else {
          sendMessage({ files: parts }, { body: { tier: getModelTier() } });
        }
        return;
      }

      setInput("");
      if (!filesOverride) setPendingFiles([]);
      sendMessage({ text: trimmedText }, { body: { tier: getModelTier() } });
    },
    [isLoading, isUploading, pendingFiles, sendMessage, chatId, showToast]
  );

  // `messages` đổi theo từng token khi đang stream. Giữ nó trong ref để
  // handleEditMessage có tham chiếu ổn định, nhờ đó memo của ChatMessage
  // không bị vô hiệu ở mọi tin nhắn cũ mỗi lần có token mới.
  const messagesRef = useRef(messages);
  const isLoadingRef = useRef(isLoading);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    isLoadingRef.current = isLoading;
  }, [isLoading]);
  // sửa tin nhắn (gắn với nút Pencil ở chat-message.tsx)
  const handleEditMessage = useCallback(
    (messageId: string, text: string) => {
      if (isLoadingRef.current) return;
      const target = messagesRef.current.find((m) => m.id === messageId);
      const existingFileParts = target?.parts.filter(isFileUIPart) ?? [];
      if (existingFileParts.length > 0) {
        sendMessage({ text, files: existingFileParts, messageId }, { body: { tier: getModelTier() } });
      } else {
        sendMessage({ text, messageId }, { body: { tier: getModelTier() } });
      }
    },
    [sendMessage]
  );
  // tạo lại câu trả lời (gắn nút RefreshCw)
  const handleRegenerate = useCallback(
    (messageId: string) => {
      // Chặn lần hai giống hệt handleEditMessage ở trên: cả hai đều cắt mảng
      // tin nhắn rồi gửi lại, nên bắn chồng lên một request đang chạy sẽ ghi
      // đè lẫn nhau. Nút bên chat-message.tsx cũng đã bị vô hiệu lúc này —
      // chốt ở đây là lớp thứ hai, phòng khi có chỗ khác gọi vào.
      if (isLoadingRef.current) return;
      regenerate({ messageId, body: { tier: getModelTier() } });
    },
    [regenerate]
  );

  useEffect(() => {
    if (didSendInitialPrompt.current || initialMessages.length > 0) return;

    // Nhận tệp mà trang /chat gửi kèm sang (URL không mang được đối tượng File).
    // Phải lấy trước khi kiểm tra promptParam, vì người dùng có thể chỉ đính kèm
    // tệp mà không gõ chữ nào.
    const handedOverFiles = takePendingAttachments();
    if (!promptParam && handedOverFiles.length === 0) return;

    didSendInitialPrompt.current = true;
    // Tự gửi tin nhắn đầu tiên khi vừa mở phòng chat từ trang /chat. Không có
    // thao tác người dùng nào để móc vào: điều kiện kích hoạt là trang được mở
    // kèm `?prompt=`, nên buộc phải nằm trong effect. `didSendInitialPrompt`
    // bảo đảm chỉ chạy đúng một lần.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- xem ghi chú trên
    submitText(promptParam ?? "", handedOverFiles.length > 0 ? handedOverFiles : undefined);
    window.history.replaceState({}, "", window.location.pathname);
  }, [promptParam, submitText, initialMessages.length]);

  // Khai báo component ChatInput để dùng chung ở cả 2 vị trí
  const renderChatInput = (
    <ChatInput
      input={input}
      onInputChange={setInput}
      handleSubmit={(e) => {
        e.preventDefault();
        submitText(input);
      }}
      isLoading={isLoading}
      isUploading={isUploading}
      stop={stop}
      pendingFiles={pendingFiles}
      onFilesSelect={(files) => setPendingFiles((prev) => [...prev, ...files])}
      onRemoveFile={(index) => setPendingFiles((prev) => prev.filter((_, i) => i !== index))}
      tier={tier}
      onTierChange={handleTierChange}
      // Cùng một element này được dùng ở HAI chỗ loại trừ nhau: ChatMessages đưa
      // nó cho màn hình chào khi chưa có tin nhắn, còn khối dưới đáy chỉ dựng khi
      // đã có. Nên một biểu thức duy nhất phân biệt đúng hai trường hợp.
      showDisclaimer={messages.length > 0}
    />
  );

  // Lượt bị chặn vì trần lượt gọi model. Phân tích một lần ở đây thay vì hai
  // lần trong JSX bên dưới (một cho câu chữ, một cho việc ẩn nút "Thử lại").
  const rateLimited = error ? parseRateLimited(error.message) : null;

  return (
    /* ĐỒNG BỘ: Ép layout cha của Client cũng phải tràn viền w-full h-full, không có padding bóp nghẹt input */
    <div className="flex-1 flex flex-col h-full w-full overflow-hidden relative">
      {error && (
        <div className="mx-4 mt-4 p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-xs text-center z-50 flex items-center justify-center gap-3">
          <span>
            {rateLimited
              ? rateLimitNotice(rateLimited.reason, rateLimited.tier, rateLimited.alternative)
              : error.message.includes("ALL_MODELS_EXHAUSTED")
              ? "Hôm nay đã hết lượt cho mức chất lượng này. Thử đổi sang mức khác, hoặc quay lại sau."
              : error.message.includes("MODEL_EXHAUSTED")
                ? // `isAutoRetrying` phân biệt hai tình huống trông giống hệt
                  // nhau qua error.message nhưng khác hẳn về thực tế: đang
                  // thật sự có một lượt tự động gửi lại chờ/chạy, hay đã
                  // chạm trần và không còn lượt tự động nào nữa (chỉ còn
                  // nút "Thử lại" thủ công bên dưới).
                  isAutoRetrying
                  ? "Model đang bận. Đang thử model khác…"
                  : "Model đang bận và đã thử lại nhưng chưa được. Vui lòng thử lại."
                : error.message.includes("ATTACHMENTS_TOO_LARGE")
                  ? "Tệp đính kèm quá lớn."
                  : // Chuỗi lỗi thô từ server (route.ts) là tiếng Anh nội bộ
                    // ("Unauthorized", "Missing messages or chatId", ...) —
                    // không phải thứ để chường ra cho người dùng đọc.
                    "Có lỗi xảy ra khi kết nối với AI."}
          </span>
          {/* Gửi lại sẽ đẩy nguyên payload quá khổ lên lần nữa và chắc chắn nhận lại
              cùng lỗi 413 — ẩn nút "Thử lại" ở nhánh này, người dùng cần tự bớt tệp trước.
              ALL_MODELS_EXHAUSTED cũng ẩn nút: cả chuỗi đã cạn, bấm thử lại chỉ dẫn
              thẳng tới đúng thông báo này lần nữa.
              Chạm trần lượt cũng vậy — và ở đây nút còn tai hại hơn: mỗi lần bấm
              là một request nữa đâm vào đúng cái trần đó. Việc cần làm là đổi bậc
              hoặc quay lại sau, không phải bấm lại. */}
          {!rateLimited &&
            !error.message.includes("ATTACHMENTS_TOO_LARGE") &&
            !error.message.includes("ALL_MODELS_EXHAUSTED") && (
            <button
              onClick={() => regenerate({ body: { tier: getModelTier() } })}
              className="underline font-medium hover:text-red-300 cursor-pointer"
            >
              Thử lại
            </button>
          )}
        </div>
      )}

      {/* TRUYỀN THÊM ô nhập liệu vào làm prop cho ChatMessages */}
      <ChatMessages
        messages={messages}
        isLoading={isLoading}
        status={status}
        chatInputComponent={renderChatInput}
        onRegenerate={handleRegenerate}
        onEdit={handleEditMessage}
        feedback={feedback}
        onFeedback={handleFeedback}
        hasOlder={hasOlder}
        isLoadingOlder={isLoadingOlder}
        olderError={olderError}
        onLoadOlder={loadOlderMessages}
      />

      {/* CHỈ hiện ở đáy màn hình khi ĐÃ CÓ tin nhắn */}
      {messages.length > 0 && (
        // Lớp này KHÔNG có padding, cả dọc lẫn ngang. ChatInput tự lo phần đệm
        // của chính nó (px-4 pt-3 pb-4), nên thêm ở đây nữa là đệm hai lần:
        //
        //   px-4 + px-4 = 32px → viền ô nhập bắt đầu ở +32 tính từ mép max-w-3xl,
        //                        trong khi hàng tin nhắn (chat-message.tsx) chỉ có
        //                        px-4 nên avatar bắt đầu ở +16. Lệch 16px.
        //   pb-4 + pb-4 = 32px → dòng miễn trừ có 16px phía trên, 32px phía dưới.
        //
        // `pl-11` (44px) là chiều rộng cột avatar của hàng tin nhắn: logo 28px +
        // gap-4 16px. Cộng với px-4 của ChatInput thành 60px — đúng chỗ CHỮ trong
        // câu trả lời bắt đầu (chat-message.tsx: px-4 + avatar + gap).
        //
        // Đã thử canh theo mép trái AVATAR trước (bỏ hết padding ở lớp này). Mép
        // phải khớp, nhưng mắt người so ô nhập với KHỐI CHỮ chứ không so với hàng
        // tin nhắn tính cả avatar — nên nhìn vẫn lệch 44px. Đo trên ảnh chụp thật
        // mới thấy ra.
        //
        // Cái giá: ô nhập lệch khỏi tâm màn hình 22px về bên phải. Đã cân nhắc và
        // chấp nhận — thẳng hàng với thứ nằm ngay trên nó đáng giá hơn là đối xứng
        // với hai mép cửa sổ, vốn ở xa và không có gì để so.
        //
        // Cả hai lỗi chỉ hiện ra khi ĐÃ CÓ tin nhắn, vì màn hình chào bọc ChatInput
        // bằng một div không padding — cùng một component, hai kết quả khác nhau
        // tuỳ chỗ nó đứng. Đó là lý do phải kiểm cả hai đường dựng giao diện khi
        // sửa bất cứ thứ gì liên quan tới đệm ở đây.
        // max-sm:pl-0 — trên điện thoại KHÔNG canh theo cột avatar nữa, vì ở
        // tầng đó avatar đã bị ẩn (chat-message.tsx). Giữ pl-11 thì ô nhập bị
        // đẩy sang phải 44px trên màn hình 375px, tức 12% bề ngang, và nhìn ra
        // ngay là lệch khỏi giữa khung.
        <div className="w-full max-w-3xl mx-auto pl-11 max-sm:pl-0 flex-shrink-0">
          {renderChatInput}
        </div>
      )}
    </div>
  );
}