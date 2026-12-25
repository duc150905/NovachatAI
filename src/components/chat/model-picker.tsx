"use client";

import { useState, type MouseEvent } from "react";
import { ChevronDown, Zap, Sparkles, Cpu, CodeXml } from "lucide-react";
import { isQuotaTier, MODEL_TIERS, type ModelTier } from "@/lib/models";
import { getNovaUsage, type NovaUsageView } from "@/app/chat/nova-usage-actions";
import NovaUsageBar from "@/components/nova-usage-bar";

const TIER_ICONS: Record<ModelTier, typeof Zap> = {
  fast: Zap,
  smart: Sparkles,
  local: Cpu,
  "local-code": CodeXml,
};

const TIERS = Object.keys(MODEL_TIERS) as ModelTier[];
const GEMINI_TIERS = TIERS.filter(isQuotaTier);
const NOVA_TIERS = TIERS.filter((tier) => !isQuotaTier(tier));

/** Chiều cao bảng, cộng khoảng hở với nút. */
const MENU_SPACE = 320;
/** Nút ☰ ở góc trên bên trái của màn hình hẹp. */
const TOP_CLEARANCE = 60;
const GAP = 8;

interface ModelPickerProps {
  value: ModelTier;
  onChange: (tier: ModelTier) => void;
  disabled?: boolean;
}

/**
 * Nút chọn bậc chất lượng.
 *
 * Nút thu gọn CHỈ ghi tên bậc, không bao giờ ghi tên một model cụ thể. Ghi
 * "Gemini 3.7 Flash" rồi để mắt xích dự phòng trả lời là nói sai với người
 * dùng — và người phỏng vấn là người dễ phát hiện nhất. Menu mở ra thì bày cả
 * chuỗi, nên không có gì bị giấu: người dùng thấy đúng những model có thể trả
 * lời, còn nhãn dưới mỗi câu trả lời cho biết model nào đã trả lời thật.
 */
export default function ModelPicker({ value, onChange, disabled }: ModelPickerProps) {
  const [open, setOpen] = useState(false);
  const [usage, setUsage] = useState<NovaUsageView | null>(null);
  const [usageFailed, setUsageFailed] = useState(false);
  const ActiveIcon = TIER_ICONS[value];

  const [place, setPlace] = useState({ above: true, maxHeight: MENU_SPACE });

  const toggle = (event: MouseEvent<HTMLButtonElement>) => {
    setOpen(!open);
    if (open) return;

    // Ở trang chào, ô nhập nằm giữa màn hình: điện thoại nhỏ không đủ chỗ phía trên,
    // mở lên thì mất phần đầu bảng.
    const { top, bottom } = event.currentTarget.getBoundingClientRect();
    const roomAbove = top - TOP_CLEARANCE;
    const roomBelow = window.innerHeight - bottom;
    const above = roomAbove >= MENU_SPACE || roomAbove >= roomBelow;
    setPlace({ above, maxHeight: (above ? roomAbove : roomBelow) - GAP });

    // Đọc lại mỗi lần mở: con số đổi sau từng câu Nova trả lời. Đọc hỏng thì chỉ ẩn
    // thanh này đi, việc chọn model không phụ thuộc vào nó.
    getNovaUsage().then(
      (latest) => {
        setUsage(latest);
        setUsageFailed(false);
      },
      () => setUsageFailed(true)
    );
  };

  const renderTier = (tier: ModelTier) => {
    const Icon = TIER_ICONS[tier];
    const isActive = tier === value;
    return (
      <button
        key={tier}
        type="button"
        onClick={() => {
          onChange(tier);
          setOpen(false);
        }}
        className={`flex w-full flex-col gap-1 px-3 py-2 text-left transition cursor-pointer hover:bg-nc-sidebar-hover ${
          isActive ? "bg-nc-sidebar-hover" : ""
        }`}
      >
        <span
          className="flex items-center gap-2 text-sm"
          style={{ color: "var(--nc-msg-text)" }}
        >
          <Icon className="h-4 w-4" />
          {MODEL_TIERS[tier].label}
        </span>
        {/* Bày cả chuỗi là CỐ Ý. Nó vừa trung thực về việc mắt xích nào
            cũng có thể trả lời, vừa cho người xem thấy tính năng này có
            suy nghĩ đằng sau chứ không phải chỉ đổi một chuỗi id. */}
        <span className="text-xs" style={{ color: "var(--nc-sidebar-muted)" }}>
          {MODEL_TIERS[tier].chain.map((link) => link.name).join(" → ")}
        </span>
      </button>
    );
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={toggle}
        disabled={disabled}
        className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs transition cursor-pointer hover:bg-nc-sidebar-hover disabled:opacity-40 disabled:cursor-not-allowed"
        style={{ color: "var(--nc-sidebar-muted)" }}
        title="Chọn mức chất lượng"
      >
        <ActiveIcon className="h-3.5 w-3.5" />
        <span>{MODEL_TIERS[value].label}</span>
        <ChevronDown className="h-3 w-3" />
      </button>

      {open && (
        <>
          {/* Lớp phủ bắt cú bấm ra ngoài. Cùng khuôn với menu dấu cộng trong
              chat-input.tsx — z thấp hơn menu để menu vẫn bấm được. */}
          <div className="fixed inset-0 z-40 cursor-default" onClick={() => setOpen(false)} />
          <div
            className={`absolute left-0 z-50 w-72 overflow-y-auto rounded-xl border shadow-lg ${
              place.above ? "bottom-full mb-2" : "top-full mt-2"
            }`}
            style={{
              background: "var(--nc-sidebar-bg)",
              borderColor: "var(--nc-popup-border)",
              maxHeight: place.maxHeight,
            }}
          >
            <p className="px-3 pt-2.5 pb-1 text-xs" style={{ color: "var(--nc-sidebar-muted)" }}>
              Gemini: miễn phí, giới hạn theo lượt
            </p>
            {GEMINI_TIERS.map(renderTier)}
            <div className="border-t px-3 pt-2.5 pb-1.5" style={{ borderColor: "var(--nc-popup-border)" }}>
              {usageFailed ? (
                <p className="text-xs" style={{ color: "var(--nc-sidebar-muted)" }}>
                  Nova: giới hạn theo ngày
                </p>
              ) : (
                <NovaUsageBar usage={usage} />
              )}
            </div>
            {NOVA_TIERS.map(renderTier)}
          </div>
        </>
      )}
    </div>
  );
}
