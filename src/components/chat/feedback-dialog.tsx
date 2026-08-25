"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useIsMounted } from "@/hooks/use-is-mounted";
import { LOGO_GRADIENT } from "@/lib/brand";
import { MAX_FEEDBACK_REASON_LENGTH } from "@/lib/feedback";

/**
 * Hỏi lý do khi người dùng bấm không thích, theo mẫu của Gemini.
 *
 * Danh sách lý do CỐ TÌNH ngắn hơn mẫu: mẫu có thêm mục về tính năng cá nhân
 * hoá, mà NovaChat không có tính năng đó — để lại thì thành một lựa chọn không
 * ai chọn đúng được.
 *
 * Bản đầu gửi đi ngay khi bấm một thẻ. Giờ thẻ chỉ là CHỌN, và có thêm ô cho
 * người dùng viết bằng lời của họ: bốn nhãn cố định không đủ để nói "câu trả
 * lời bịa ra một hàm không tồn tại" — mà đó mới là thứ đáng đọc.
 */

const REASONS = [
  "Phản cảm / Không an toàn",
  "Không đúng sự thật",
  "Không tuân theo chỉ dẫn",
  "Khác",
];

interface FeedbackDialogProps {
  onSelect: (reason: string) => void;
  onClose: () => void;
}

export default function FeedbackDialog({ onSelect, onClose }: FeedbackDialogProps) {
  const mounted = useIsMounted();
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState("");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const trimmedDetail = detail.trim();
  // Gửi được khi có ít nhất một trong hai. Không ép chọn thẻ: người ta có thể
  // chỉ muốn kể lại chuyện gì xảy ra mà không thấy nhãn nào đúng.
  const canSubmit = selected !== null || trimmedDetail.length > 0;

  // Ô nhập bị giới hạn theo phần CÒN LẠI sau khi trừ nhãn, để chuỗi ghép lại
  // luôn vừa trần của server. Cắt âm thầm ở server là kiểu mất chữ tệ nhất:
  // người dùng thấy mình gõ được, gửi xong mới mất.
  const prefixLength = selected ? selected.length + 2 : 0;
  const detailLimit = MAX_FEEDBACK_REASON_LENGTH - prefixLength;
  const remaining = detailLimit - detail.length;

  const submit = () => {
    if (!canSubmit) return;
    const reason =
      selected && trimmedDetail
        ? `${selected}: ${trimmedDetail}`
        : selected ?? trimmedDetail;
    onSelect(reason);
  };

  if (!mounted) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center p-4 animate-fade-in"
      style={{ backgroundColor: "rgba(0,0,0,.55)" }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Phản hồi"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] rounded-2xl border p-5 shadow-2xl"
        style={{
          backgroundColor: "var(--nc-popup-bg)",
          borderColor: "var(--nc-popup-border)",
          color: "var(--nc-popup-text)",
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-[16px] font-semibold">Đã xảy ra lỗi gì?</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="p-1 rounded-lg hover:bg-nc-popup-hover transition cursor-pointer flex-shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Nói đúng thứ thật sự xảy ra: phản hồi được ghi vào cột `feedback`
            của tin nhắn và người phát triển đọc nó. KHÔNG có gì quay ngược về
            model — câu cũ ("giúp NovaChat trả lời tốt hơn") hứa một vòng lặp
            không tồn tại. Gemini và ChatGPT cũng chỉ nói phản hồi được gửi về
            cho họ và người thật có thể đọc, chứ không hứa model học từ nó. */}
        <p className="text-[13px] mt-1.5 opacity-70">
          Phản hồi của bạn được gửi tới người phát triển NovaChat.
        </p>

        <div className="flex flex-wrap gap-2 mt-4">
          {REASONS.map((reason) => {
            const isOn = selected === reason;
            return (
              <button
                key={reason}
                type="button"
                // Bấm lại thẻ đang chọn để bỏ chọn — không có cách nào khác để
                // gỡ, và chọn nhầm một nhãn rồi không rút lại được thì khó chịu.
                onClick={() => setSelected(isOn ? null : reason)}
                aria-pressed={isOn}
                className="rounded-full border px-3.5 py-2 text-[13px] transition cursor-pointer"
                style={
                  isOn
                    ? { backgroundImage: LOGO_GRADIENT, borderColor: "transparent", color: "#fff" }
                    : { borderColor: "var(--nc-popup-border)" }
                }
                onMouseEnter={(e) => {
                  if (!isOn) e.currentTarget.style.backgroundColor = "var(--nc-popup-hover)";
                }}
                onMouseLeave={(e) => {
                  if (!isOn) e.currentTarget.style.backgroundColor = "transparent";
                }}
              >
                {reason}
              </button>
            );
          })}
        </div>

        <textarea
          value={detail}
          onChange={(e) => setDetail(e.target.value.slice(0, detailLimit))}
          maxLength={detailLimit}
          rows={3}
          placeholder="Kể rõ hơn giúp người phát triển (không bắt buộc)"
          className="mt-3 w-full resize-none rounded-xl border px-3 py-2.5 text-[14px] outline-none focus:ring-0"
          style={{
            backgroundColor: "var(--nc-input-bg)",
            borderColor: "var(--nc-input-border)",
            color: "var(--nc-input-text)",
          }}
        />

        <div className="mt-3 flex items-center justify-between gap-3">
          {/* Chỉ đếm khi đã gần chạm trần. Hiện suốt thì thành một con số nhấp
              nháy vô nghĩa bên cạnh ô nhập. */}
          <span className="text-[12px] opacity-60">
            {remaining <= 50 ? `Còn ${remaining} ký tự` : ""}
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border px-3.5 py-2 text-[13px] transition cursor-pointer hover:bg-nc-popup-hover"
              style={{ borderColor: "var(--nc-popup-border)" }}
            >
              Huỷ
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={!canSubmit}
              className="rounded-full px-4 py-2 text-[13px] font-medium text-white transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              style={{ backgroundImage: LOGO_GRADIENT }}
            >
              Gửi
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
