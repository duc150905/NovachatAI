"use client";

import type { NovaUsageView } from "@/app/chat/nova-usage-actions";
import { useIsMounted } from "@/hooks/use-is-mounted";

/**
 * Hạn mức Nova còn lại hôm nay. `null` là đang đọc: vẫn chiếm đủ chỗ, để bảng chọn
 * model không giật lên đúng lúc người dùng sắp bấm.
 *
 * Hiện phần trăm chứ không hiện số token: số đó đã nhân hệ số (`nova-quota.ts`) nên
 * người dùng có đếm cũng không khớp.
 */
export default function NovaUsageBar({ usage }: { usage: NovaUsageView | null }) {
  // Giờ chỉ vẽ ở trình duyệt: máy chủ ở múi giờ khác, vẽ cả hai nơi là lỗi hydration.
  const mounted = useIsMounted();
  const percent = usage?.remainingPercent ?? 0;
  const reopens =
    usage && mounted
      ? new Date(usage.reopensAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
      : null;

  return (
    <div className="space-y-1.5 text-xs" style={{ color: "var(--nc-sidebar-muted)" }}>
      <p className="flex justify-between gap-2">
        <span>Nova hôm nay: {usage ? `còn ${percent}%` : "…"}</span>
        <span>{reopens && `Đầy lại ${reopens}`}</span>
      </p>
      <div
        role="progressbar"
        aria-label="Hạn mức Nova còn lại hôm nay"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-1.5 overflow-hidden rounded-full"
        style={{ backgroundColor: "var(--nc-popup-border)" }}
      >
        <div
          className="h-full rounded-full"
          style={{ width: `${percent}%`, backgroundColor: "var(--nc-msg-text)" }}
        />
      </div>
    </div>
  );
}
