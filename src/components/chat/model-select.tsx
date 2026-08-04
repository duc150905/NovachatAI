"use client";

import { useState } from "react";
import { ChevronDown, Sparkles, Zap } from "lucide-react";

export const AVAILABLE_MODELS = [
  { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash", hint: "Nhanh, phù hợp cho hầu hết tác vụ" },
  { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro", hint: "Chất lượng cao hơn, phản hồi chậm hơn" },
] as const;

interface ModelSelectProps {
  value: string;
  onChange: (modelId: string) => void;
}

export default function ModelSelect({ value, onChange }: ModelSelectProps) {
  const [open, setOpen] = useState(false);
  const current = AVAILABLE_MODELS.find((m) => m.id === value) ?? AVAILABLE_MODELS[0];

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium transition cursor-pointer"
        style={{ color: "var(--nc-sidebar-muted)", backgroundColor: "var(--nc-sidebar-hover)" }}
        title="Chọn model AI"
      >
        <Sparkles className="h-3.5 w-3.5" />
        {current.label}
        <ChevronDown className="h-3 w-3" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40 cursor-default" onClick={() => setOpen(false)} />
          <div
            className="absolute bottom-9 left-0 z-50 w-64 border rounded-2xl p-1.5 shadow-xl"
            style={{
              backgroundColor: "var(--nc-popup-bg)",
              borderColor: "var(--nc-popup-border)",
              color: "var(--nc-popup-text)",
            }}
          >
            {AVAILABLE_MODELS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  onChange(m.id);
                  setOpen(false);
                }}
                className="w-full flex flex-col items-start px-3.5 py-2.5 text-sm rounded-xl transition cursor-pointer text-left"
                style={{
                  backgroundColor: m.id === value ? "var(--nc-sidebar-hover)" : "transparent",
                }}
              >
                <span className="font-medium flex items-center gap-2">
                  <Zap className="h-3.5 w-3.5 text-purple-500" />
                  {m.label}
                </span>
                <span className="text-xs" style={{ color: "var(--nc-sidebar-muted)" }}>
                  {m.hint}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
