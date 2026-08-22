"use client";

import { useState } from "react";
import { ChevronDown, Zap, Sparkles } from "lucide-react";
import { MODEL_TIERS, type ModelTier } from "@/lib/models";

// Khoá localStorage định nghĩa CHÍNH ở src/hooks/use-model-tier.ts (nơi giữ
// toàn bộ logic đọc/ghi/thông báo cho bậc chất lượng). Re-export lại ở đây để
// không phá interface công khai của file này.
export { MODEL_TIER_STORAGE_KEY } from "@/hooks/use-model-tier";

const TIER_ICONS: Record<ModelTier, typeof Zap> = {
  fast: Zap,
  smart: Sparkles,
};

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
  const ActiveIcon = TIER_ICONS[value];

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((previous) => !previous)}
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
            className="absolute bottom-full left-0 z-50 mb-2 w-72 overflow-hidden rounded-xl border shadow-lg"
            style={{
              background: "var(--nc-sidebar-bg)",
              borderColor: "var(--nc-border)",
            }}
          >
            {(Object.keys(MODEL_TIERS) as ModelTier[]).map((tier) => {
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
                  className={`flex w-full flex-col gap-1 px-3 py-2.5 text-left transition cursor-pointer hover:bg-nc-sidebar-hover ${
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
            })}
          </div>
        </>
      )}
    </div>
  );
}
