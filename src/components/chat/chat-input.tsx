"use client";

import React, { useRef, useEffect } from "react";
import { SendHorizontal, Square, Paperclip } from "lucide-react";

interface ChatInputProps {
  input: string;
  handleInputChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
  handleSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  isLoading: boolean;
  stop: () => void;
  className?: string;
}

export default function ChatInput({
  input = "",
  handleInputChange,
  handleSubmit,
  isLoading,
  stop,
  className = ""
}: ChatInputProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const trimmedInput = input.trim();

  // Tự động thay đổi chiều cao của textarea dựa trên nội dung nhập vào
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 200)}px`;
  }, [input]);

  // Xử lý phím tắt
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter gửi tin nhắn, Shift + Enter xuống dòng mới
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (trimmedInput || isLoading) {
        formRef.current?.requestSubmit();
      }
    }
  };

  return (
    <div className={`p-4 relative z-10 ${className}`}>
      <form
        ref={formRef}
        onSubmit={handleSubmit}
        className="max-w-3xl mx-auto flex items-end gap-3 bg-white/5 border border-white/10 focus-within:border-purple-500/50 rounded-2xl p-2.5 transition duration-200"
      >
        {/* Nút đính kèm tệp tin (Sẽ hoàn thiện ở tính năng RAG) */}
        <button
          type="button"
          className="p-2.5 hover:bg-white/5 rounded-xl text-slate-400 hover:text-slate-200 transition cursor-pointer"
          title="Đính kèm tài liệu"
        >
          <Paperclip className="h-5 w-5" />
        </button>

        {/* Textarea ô nhập */}
        <textarea
          ref={textareaRef}
          value={input}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          placeholder="Hỏi NovaChat bất cứ điều gì..."
          rows={1}
          className="flex-1 max-h-[200px] resize-none bg-transparent border-0 outline-none text-slate-100 text-sm py-2.5 px-1 focus:ring-0 placeholder-slate-500"
        />

        {/* Nút Gửi / Dừng stream */}
        {isLoading ? (
          <button
            type="button"
            onClick={stop}
            className="p-2.5 bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded-xl cursor-pointer transition active:scale-[0.95]"
            title="Dừng tạo phản hồi"
          >
            <Square className="h-4.5 w-4.5 fill-red-400" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!trimmedInput}
            className="p-2.5 bg-gradient-to-tr from-purple-600 to-blue-600 hover:from-purple-500 hover:to-blue-500 disabled:from-slate-800 disabled:to-slate-800 disabled:text-slate-600 disabled:opacity-50 text-white rounded-xl cursor-pointer transition duration-200 shadow-md shadow-purple-600/10 active:scale-[0.95] disabled:pointer-events-none"
          >
            <SendHorizontal className="h-4.5 w-4.5" />
          </button>
        )}
      </form>
    </div>
  );
}
