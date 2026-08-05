"use client";

import React, { useRef, useEffect, useState } from "react";
import {
  SendHorizontal,
  Square,
  Plus,
  Mic,
  Database,
  Paperclip,
} from "lucide-react";
interface ChatInputProps {
  input: string;
  handleInputChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
  handleSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  isLoading: boolean;
  stop: () => void;
  className?: string;
  style?: React.CSSProperties;
  pendingFile: File | null;
  onFileSelect: (file: File) => void;
  onClearFile: () => void;
  disableAttachments?: boolean;
}

export default function ChatInput({
  input = "",
  handleInputChange,
  handleSubmit,
  isLoading,
  stop,
  className = "",
  style,
  pendingFile,
  onFileSelect,
  onClearFile,
  disableAttachments = false,
}: ChatInputProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null);

  const [showPlusMenu, setShowPlusMenu] = useState(false);
  const [isListening, setIsListening] = useState(false);

  const trimmedInput = input.trim();

  // Auto-resize textarea
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 200)}px`;
  }, [input]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (trimmedInput || isLoading) formRef.current?.requestSubmit();
    }
  };

  // Voice input
  const handleVoiceInput = () => {
    if (isListening) { stopListening(); return; }
    if (typeof window === "undefined") return;
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { alert("Dùng Chrome hoặc Edge để nhập giọng nói."); return; }
    try {
      const rec = new SR();
      rec.continuous = false;
      rec.interimResults = false;
      rec.lang = "vi-VN";
      rec.onstart = () => setIsListening(true);
      rec.onresult = (event: any) => {
        const t = event.results[0][0].transcript;
        if (t) handleInputChange({ target: { value: input ? `${input} ${t}` : t } } as any);
      };
      rec.onerror = () => setIsListening(false);
      rec.onend = () => setIsListening(false);
      rec.start();
      recognitionRef.current = rec;
    } catch { setIsListening(false); }
  };

  const stopListening = () => { recognitionRef.current?.stop(); setIsListening(false); };
  const handleUploadClick = () => {
    if (disableAttachments) return;
    fileInputRef.current?.click();
    setShowPlusMenu(false);
  };

  const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
  const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (!ACCEPTED_IMAGE_TYPES.includes(f.type)) {
      alert("Chỉ hỗ trợ ảnh định dạng JPG, PNG hoặc WEBP.");
      return;
    }
    if (f.size > MAX_IMAGE_BYTES) {
      alert("Ảnh vượt quá giới hạn 4MB.");
      return;
    }
    onFileSelect(f);
  };

  return (
    <div className={`px-4 pb-5 pt-3 relative z-20 ${className}`} style={style}>
      <input type="file" ref={fileInputRef} onChange={handleFileChange} className="hidden" accept="image/jpeg,image/png,image/webp" />

      {pendingFile && (
        <div className="max-w-3xl mx-auto px-2 pb-2 flex items-center gap-2">
          <div
            className="flex items-center gap-2 text-xs rounded-full px-3 py-1.5"
            style={{ backgroundColor: "var(--nc-sidebar-hover)", color: "var(--nc-sidebar-muted)" }}
          >
            <Paperclip className="h-3.5 w-3.5" />
            <span className="truncate max-w-[160px]">{pendingFile.name}</span>
            <button type="button" onClick={onClearFile} className="hover:text-red-500 cursor-pointer">
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Single-row input container */}
      <form
        ref={formRef}
        onSubmit={handleSubmit}
        className="max-w-3xl mx-auto flex items-center gap-1 rounded-3xl px-2 py-2 border transition-all duration-200"
        style={{
          backgroundColor: "var(--nc-input-bg)",
          borderColor: "var(--nc-input-border)",
        }}
      >
        {/* Plus button */}
        <div className="relative flex-shrink-0 pb-0.5">
          <button
            type="button"
            onClick={() => setShowPlusMenu((p) => !p)}
            className="p-2 rounded-full transition-colors cursor-pointer"
            style={{ color: "var(--nc-sidebar-muted)" }}
            onMouseEnter={e => (e.currentTarget.style.backgroundColor = "var(--nc-sidebar-hover)")}
            onMouseLeave={e => (e.currentTarget.style.backgroundColor = "transparent")}
            title="Đính kèm"
          >
            <Plus
              className={`h-5 w-5 transition-transform duration-200 ${showPlusMenu ? "rotate-45 text-purple-500" : ""
                }`}
            />
          </button>

          {showPlusMenu && (
            <>
              <div className="fixed inset-0 z-40 cursor-default" onClick={() => setShowPlusMenu(false)} />
              <div
                className="absolute bottom-12 left-0 z-50 w-52 border rounded-2xl p-1.5 shadow-xl animate-scale-in"
                style={{
                  backgroundColor: "var(--nc-popup-bg)",
                  borderColor: "var(--nc-popup-border)",
                  color: "var(--nc-popup-text)",
                }}
              >
                <button
                  type="button"
                  onClick={handleUploadClick}
                  disabled={disableAttachments}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm rounded-xl transition text-left font-medium ${disableAttachments ? "opacity-40 cursor-not-allowed" : "cursor-pointer"
                    }`}
                  onMouseEnter={e => { if (!disableAttachments) e.currentTarget.style.backgroundColor = "var(--nc-sidebar-hover)"; }}
                  onMouseLeave={e => (e.currentTarget.style.backgroundColor = "transparent")}
                  title={disableAttachments ? "Hãy bắt đầu cuộc trò chuyện trước khi đính kèm ảnh" : undefined}
                >
                  <Paperclip className="h-4 w-4 text-purple-500" />
                  <span>Tải tệp lên</span>
                </button>
                <button
                  type="button"
                  disabled
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 text-sm rounded-xl text-left font-medium opacity-40 cursor-not-allowed"
                  title="Sắp ra mắt"
                >
                  <Database className="h-4 w-4 text-blue-500" />
                  <span>Thêm từ Drive (sắp ra mắt)</span>
                </button>
              </div>
            </>
          )}
        </div>

        {/* Textarea */}
        <textarea
          ref={textareaRef}
          value={input}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          placeholder="Hỏi NovaChat..."
          rows={1}
          className="flex-1 max-h-[180px] resize-none bg-transparent border-0 outline-none text-[15px] py-2.5 px-1 focus:ring-0 leading-normal"
          style={{
            color: "var(--nc-input-text)",
          }}
        />

        {/* Mic */}
        <div className="flex-shrink-0 pb-0.5">
          <button
            type="button"
            onClick={handleVoiceInput}
            className={`p-2 rounded-full transition-colors cursor-pointer ${isListening ? "bg-red-500/20 text-red-500 animate-pulse" : ""
              }`}
            style={isListening ? {} : { color: "var(--nc-sidebar-muted)" }}
            onMouseEnter={e => { if (!isListening) e.currentTarget.style.backgroundColor = "var(--nc-sidebar-hover)"; }}
            onMouseLeave={e => { if (!isListening) e.currentTarget.style.backgroundColor = "transparent"; }}
            title={isListening ? "Đang nghe... nhấn để dừng" : "Nhập bằng giọng nói"}
          >
            <Mic className="h-5 w-5" />
          </button>
        </div>

        {/* Send / Stop */}
        <div className="flex-shrink-0 pb-0.5">
          {isLoading ? (
            <button
              type="button"
              onClick={stop}
              className="w-10 h-10 flex items-center justify-center rounded-full cursor-pointer transition-colors"
              style={{ backgroundColor: "var(--nc-sidebar-hover)", color: "var(--nc-sidebar-muted)" }}
              title="Dừng"
            >
              <Square className="h-4 w-4 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!trimmedInput && !pendingFile}
              className="w-10 h-10 flex items-center justify-center rounded-full cursor-pointer transition-all disabled:pointer-events-none disabled:opacity-40 hover:opacity-90 active:scale-95"
              style={{
                backgroundImage: (trimmedInput || pendingFile)
                  ? "linear-gradient(135deg, #8B5CF6 0%, #6366F1 50%, #3B82F6 100%)"
                  : "none",
                backgroundColor: (trimmedInput || pendingFile) ? "transparent" : "var(--nc-sidebar-hover)",
                color: (trimmedInput || pendingFile) ? "white" : "var(--nc-sidebar-muted)",
                boxShadow: (trimmedInput || pendingFile) ? "0 4px 12px rgba(99, 102, 241, 0.25)" : "none",
              }}
              title="Gửi"
            >
              <SendHorizontal className="h-5 w-5" />
            </button>
          )}
        </div>
      </form>
    </div>
  );
}