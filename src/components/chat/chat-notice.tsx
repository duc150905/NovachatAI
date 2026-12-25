"use client";

import { CircleAlert, Clock } from "lucide-react";
import type { ModelTier } from "@/lib/models";
import { canSendAgain, parseRateLimited, rateLimitNotice } from "@/lib/rate-limit-notice";

interface ChatNoticeProps {
  /** `error.message` của useChat — với lỗi từ route thì là nguyên văn body. */
  errorMessage: string;
  /** Đang thật sự có một lượt tự gửi lại chờ hoặc chạy. */
  isAutoRetrying: boolean;
  /** Bậc ĐANG chọn: đổi sang mức còn lượt thì gửi lại được. */
  tier: ModelTier;
  onRetry: () => void;
}

/**
 * Khung báo một lượt không gửi được, nằm ngay trên ô nhập: vừa bấm gửi thì mắt
 * đang ở đó, và nút chọn mức cũng ở đó.
 *
 * Màu trung tính, không đỏ: hết lượt không phải là hỏng. Lỗi thật chỉ khác ở icon.
 */
export default function ChatNotice({ errorMessage, isAutoRetrying, tier, onRetry }: ChatNoticeProps) {
  const limit = parseRateLimited(errorMessage);
  const isLimit = limit !== null || errorMessage.includes("ALL_MODELS_EXHAUSTED");

  // Gửi lại nguyên payload quá khổ thì chắc chắn nhận lại đúng lỗi 413, và cả
  // chuỗi model đã cạn thì cũng vậy.
  const canRetry = limit
    ? canSendAgain(limit, tier)
    : !["ATTACHMENTS_TOO_LARGE", "MESSAGE_TOO_LONG", "ALL_MODELS_EXHAUSTED"].some((code) => errorMessage.includes(code));

  return (
    <div className="px-4 pt-3">
      <div
        role="status"
        className="flex items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 text-[13px] leading-5"
        style={{
          backgroundColor: "var(--nc-input-bg)",
          borderColor: "var(--nc-input-border)",
          color: "var(--nc-msg-text)",
        }}
      >
        {isLimit ? (
          <Clock className="h-4 w-4 flex-shrink-0" style={{ color: "var(--nc-msg-subtext)" }} />
        ) : (
          <CircleAlert className="h-4 w-4 flex-shrink-0 text-red-500" />
        )}
        <span className="flex-1">{limit ? rateLimitNotice(limit) : errorText(errorMessage, isAutoRetrying)}</span>
        {canRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="flex-shrink-0 cursor-pointer font-medium underline underline-offset-2 hover:opacity-80"
          >
            Thử lại
          </button>
        )}
      </div>
    </div>
  );
}

function errorText(message: string, isAutoRetrying: boolean): string {
  if (message.includes("ALL_MODELS_EXHAUSTED")) {
    return "Hôm nay đã hết lượt cho mức chất lượng này. Thử đổi sang mức khác, hoặc quay lại sau.";
  }
  if (message.includes("MODEL_EXHAUSTED")) {
    // Hai tình huống giống hệt nhau qua message: còn một lượt tự gửi lại đang
    // chờ, hay đã chạm trần và chỉ còn nút "Thử lại".
    return isAutoRetrying
      ? "Model đang bận. Đang thử model khác…"
      : "Model đang bận và đã thử lại nhưng chưa được. Vui lòng thử lại.";
  }
  if (message.includes("ATTACHMENTS_TOO_LARGE")) return "Tệp đính kèm quá lớn.";
  if (message.includes("MESSAGE_TOO_LONG")) {
    return "Tin nhắn quá dài. Hãy sửa cho ngắn lại hoặc gửi dạng tệp .txt.";
  }
  // Chuỗi lỗi thô từ server là tiếng Anh nội bộ ("Unauthorized", ...), không phải
  // thứ để chường ra cho người dùng đọc.
  return "Có lỗi xảy ra khi kết nối với AI.";
}
