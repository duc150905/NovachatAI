"use client";

import React, { useCallback, useRef, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Mic, Paperclip, Plus, SendHorizontal, Square } from "lucide-react";
import AttachmentPreview from "./attachment-preview";
import { messageTooLongNotice } from "@/lib/message-limits";
import { useToast } from "@/components/ui/toast";
import { ACCENT, ACCENT_FILL } from "@/lib/brand";
import ModelPicker from "./model-picker";
import type { ModelTier } from "@/lib/models";
import {
  FILE_ACCEPT_ATTR,
  MAX_FILES,
  MAX_FILE_BYTES,
  MAX_TOTAL_BYTES,
  isAcceptedFileType,
} from "@/lib/attachments";

/**
 * Web Speech API chưa có trong lib.dom của TypeScript — chỉ
 * `SpeechRecognitionResultList` và các kiểu con của nó là có sẵn, còn chính
 * `SpeechRecognition` thì không. Nên khai báo tối thiểu đúng những gì chỗ này
 * dùng, và tái dùng phần lib.dom đã có cho `results`.
 */
interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((event: { results: SpeechRecognitionResultList }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

/**
 * Số toast báo lỗi tối đa cho một lần chọn/thả tệp.
 *
 * Mỗi tệp hỏng một toast là đúng cho vài tệp, nhưng ai đó thả nguyên một thư
 * mục ảnh GIF vào thì màn hình sẽ không còn chỗ nào khác. Phần vượt trần được
 * gộp thành một dòng đếm — xem addFiles.
 */
const MAX_REJECT_TOASTS = 5;

interface ChatInputProps {
  input: string;
  // Nhận thẳng giá trị chữ, KHÔNG nhận ChangeEvent: nhập bằng giọng nói không có
  // event nào để truyền, và trước đây phải dựng một event giả rồi ép kiểu để lọt
  // qua. Mọi chỗ gọi vốn chỉ lấy `e.target.value`, nên đổi sang chuỗi không mất
  // gì mà bỏ được cú ép kiểu đó.
  onInputChange: (value: string) => void;
  handleSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  isLoading: boolean;
  /** Tệp đang bay lên Storage — khác hẳn 'model đang trả lời'. */
  isUploading?: boolean;
  stop: () => void;
  className?: string;
  style?: React.CSSProperties;
  pendingFiles: File[];
  onFilesSelect: (files: File[]) => void;
  onRemoveFile: (index: number) => void;
  disableAttachments?: boolean;
  tier: ModelTier;
  onTierChange: (tier: ModelTier) => void;
  /**
   * Hiện dòng "NovaChat là AI và có thể mắc sai lầm." dưới ô nhập.
   *
   * Tắt ở màn hình chào. Ở đó chưa có câu trả lời nào để mà cảnh báo, nên dòng
   * chữ chỉ là chữ thừa dưới một ô nhập trống — và màn hình chào vốn đã đủ
   * thoáng để không cần thêm gì.
   */
  showDisclaimer?: boolean;
}

export default function ChatInput({
  input = "",
  onInputChange,
  handleSubmit,
  isLoading,
  isUploading = false,
  stop,
  className = "",
  style,
  pendingFiles,
  onFilesSelect,
  onRemoveFile,
  disableAttachments = false,
  tier,
  onTierChange,
  showDisclaimer = true,
}: ChatInputProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const { showToast } = useToast();

  const [showPlusMenu, setShowPlusMenu] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isDropping, setIsDropping] = useState(false);
  const dragDepth = useRef(0);

  const trimmedInput = input.trim();
  const hasAttachments = pendingFiles.length > 0;

  /**
   * Có gì để gửi hay không — MỘT nguồn duy nhất cho cả nút gửi lẫn phím Enter.
   *
   * Hai chỗ đó từng khai luật riêng và đã lệch nhau thật: nút xét "có chữ HOẶC
   * có tệp", còn Enter chỉ xét chữ. Hệ quả là đính kèm một tệp rồi gõ Enter thì
   * không có gì xảy ra, trong khi bấm nút thì gửi được — người dùng không có
   * cách nào đoán ra vì sao.
   *
   * Nó lệch vì lịch sử: luật của Enter viết từ lúc chưa có tính năng đính kèm
   * (c947350), còn luật của nút được cập nhật khi thêm tính năng đó (98ca474).
   * Một biến chung là cách duy nhất để lần sau chúng không thể lệch nữa.
   */
  const hasSomethingToSend = trimmedInput.length > 0 || hasAttachments;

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
      if (isUploading) return;
      if (hasSomethingToSend || isLoading) formRef.current?.requestSubmit();
    }
  };

  // Voice input
  // Chặn ở đây vì cả màn hình chào lẫn phòng chat đều gửi qua form này. Chữ vẫn
  // nằm nguyên trong ô nhập để người dùng rút bớt.
  const submitIfNotTooLong = (e: React.FormEvent<HTMLFormElement>) => {
    const notice = messageTooLongNotice(input);
    if (notice) {
      e.preventDefault();
      showToast(notice);
      return;
    }
    handleSubmit(e);
  };

  const handleVoiceInput = () => {
    if (isListening) { stopListening(); return; }
    if (typeof window === "undefined") return;
    const speechWindow = window as typeof window & {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    const SR = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!SR) { showToast("Dùng Chrome hoặc Edge để nhập bằng giọng nói."); return; }
    try {
      const rec = new SR();
      rec.continuous = false;
      rec.interimResults = false;
      rec.lang = "vi-VN";
      rec.onstart = () => setIsListening(true);
      rec.onresult = (event) => {
        const t = event.results[0][0].transcript;
        if (t) onInputChange(input ? `${input} ${t}` : t);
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

  // Dùng chung cho cả chọn tệp, dán từ clipboard lẫn kéo-thả, để ba đường vào
  // không bao giờ áp luật khác nhau.
  //
  // Bọc useCallback vì effect kéo-thả bên dưới cần nó trong deps: một hàm dựng
  // lại sau mỗi lần render sẽ khiến listener của window bị gỡ ra gắn vào liên
  // tục, ngay giữa lúc người dùng đang rê tệp trên màn hình.
  const addFiles = useCallback((picked: File[]) => {
    if (picked.length === 0) return;

    const rejected: string[] = [];
    const accepted: File[] = [];

    for (const file of picked) {
      if (!isAcceptedFileType(file.type)) {
        rejected.push(`Không thêm được ${file.name} — định dạng không hỗ trợ.`);
      } else if (file.size > MAX_FILE_BYTES) {
        rejected.push(
          `Không thêm được ${file.name} — nặng hơn ${MAX_FILE_BYTES / 1024 / 1024}MB.`
        );
      } else {
        accepted.push(file);
      }
    }

    const slotsLeft = MAX_FILES - pendingFiles.length;
    if (accepted.length > slotsLeft) {
      rejected.push(`Chỉ đính kèm được tối đa ${MAX_FILES} tệp mỗi tin nhắn.`);
      accepted.length = Math.max(0, slotsLeft);
    }

    // Cắt theo tổng dung lượng: nhận lần lượt cho tới khi chạm trần, thay vì bỏ
    // cả lô — người dùng chọn 10 ảnh mà quá trần thì vẫn giữ được những ảnh đầu.
    let runningBytes = pendingFiles.reduce((sum, f) => sum + f.size, 0);
    const withinTotal: File[] = [];
    let droppedForTotal = false;
    for (const file of accepted) {
      if (runningBytes + file.size > MAX_TOTAL_BYTES) {
        droppedForTotal = true;
        continue;
      }
      runningBytes += file.size;
      withinTotal.push(file);
    }
    if (droppedForTotal) {
      rejected.push(
        `Tổng dung lượng tệp mỗi tin nhắn không vượt quá ${MAX_TOTAL_BYTES / 1024 / 1024}MB.`
      );
    }
    accepted.length = 0;
    accepted.push(...withinTotal);

    // Mỗi lý do một toast riêng, mỗi toast gọn trong một dòng. Gộp tất cả vào
    // một toast thì hoặc phải xuống dòng (trông như lỗi hiển thị), hoặc phải
    // rút thành "3 tệp sai định dạng" và người dùng mất luôn thông tin tệp NÀO
    // hỏng — thứ duy nhất họ cần để đi sửa.
    //
    // Trần MAX_REJECT_TOASTS có vì chuyện kéo nhầm cả một thư mục: 40 toast phủ
    // kín màn hình còn tệ hơn im lặng. Phần dư gộp thành đúng một dòng đếm, để
    // không tệp nào bị bỏ qua mà không nói gì.
    const shown = rejected.slice(0, MAX_REJECT_TOASTS);
    for (const reason of shown) showToast(reason);
    if (rejected.length > shown.length) {
      showToast(`Và ${rejected.length - shown.length} tệp khác không thêm được.`);
    }

    if (accepted.length > 0) {
      onFilesSelect(accepted);

      // TRẢ CON TRỎ VỀ Ô NHẬP. Không có dòng này thì đính kèm xong, gõ Enter
      // không gửi được — và triệu chứng không hề chỉ về đây.
      //
      // Lý do: `onKeyDown` chỉ gắn trên textarea. Sau khi bấm nút kẹp giấy và
      // chọn xong tệp, trình duyệt trả focus về CHÍNH NÚT ĐÓ, nên Enter là bấm
      // lại nút kẹp giấy — hộp chọn tệp mở ra lần nữa, còn tin nhắn thì không
      // đi đâu cả. Bấm nút gửi bằng chuột thì vẫn được, nên nhìn từ ngoài nó
      // giống hệt "phím Enter hỏng".
      //
      // Đặt ở `addFiles` chứ không ở chỗ bấm nút: cả ba đường thêm tệp (nút kẹp
      // giấy, kéo thả, dán) đều đi qua đây, và cả ba đều để focus ở nơi khác.
      textareaRef.current?.focus();
    }
  }, [pendingFiles, onFilesSelect, showToast]);

  /**
   * Kéo tệp từ ngoài thả vào cửa sổ.
   *
   * Nghe ở `window` chứ không chỉ trên khung nhập: người ta thả vào giữa cuộc
   * trò chuyện chứ hiếm khi nhắm trúng ô nhập cao 48px nằm sát đáy. Và nếu
   * không chặn thì trình duyệt MỞ tệp vừa thả, thay luôn trang chat đang dở —
   * mất sạch những gì đang gõ dở lẫn chỗ đang đọc.
   *
   * Nghe ở window an toàn vì mỗi màn hình chỉ dựng đúng MỘT ChatInput: màn hình
   * chào và khung chat loại trừ nhau (chat-messages.tsx trả về sớm khi chưa có
   * tin nhắn). Nếu chuyện đó đổi, hai bản sao sẽ cùng nhận một cú thả và tệp bị
   * thêm hai lần.
   */
  useEffect(() => {
    // Rê một đoạn chữ hay một cái link cũng bắn dragover. Chỉ nhận khi thứ đang
    // rê thật sự là tệp, nếu không thì kéo-thả chữ vào ô nhập sẽ hỏng.
    const isFileDrag = (event: DragEvent) =>
      event.dataTransfer?.types.includes("Files") ?? false;

    const onDragEnter = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      // dragenter/dragleave bắn cả khi con trỏ đi từ thẻ cha sang thẻ con. Đếm
      // số lần vào/ra thay vì tin vào một lần leave duy nhất — không đếm thì
      // lớp phủ nhấp nháy mỗi lần con trỏ lướt ngang một cái nút.
      dragDepth.current += 1;
      setIsDropping(true);
    };

    const onDragOver = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      // BẮT BUỘC: không chặn dragover thì sự kiện drop không bao giờ bắn.
      event.preventDefault();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = disableAttachments ? "none" : "copy";
      }
    };

    const onDragLeave = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setIsDropping(false);
    };

    const onDrop = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      dragDepth.current = 0;
      setIsDropping(false);
      if (disableAttachments) {
        showToast("Hãy bắt đầu cuộc trò chuyện trước khi đính kèm tệp.");
        return;
      }
      addFiles(Array.from(event.dataTransfer?.files ?? []));
    };

    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [addFiles, disableAttachments, showToast]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    // Xoá ngay để lần sau chọn lại đúng tệp đó vẫn kích hoạt onChange.
    e.target.value = "";
    addFiles(picked);
  };

  // Dán ảnh thẳng vào ô nhập (Ctrl+V sau khi chụp màn hình hoặc copy ảnh).
  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (disableAttachments) return;

    const pasted = Array.from(e.clipboardData.files);
    // Không có tệp nào thì để nguyên hành vi dán chữ bình thường.
    if (pasted.length === 0) return;

    // Chỉ chặn hành vi mặc định khi thật sự có tệp, nếu không sẽ nuốt luôn việc
    // dán văn bản thông thường.
    e.preventDefault();

    // Ảnh chụp màn hình từ clipboard thường không có tên tệp — đặt tên theo thời
    // gian để thẻ xem trước và phần đính kèm đã gửi không hiện trống trơn.
    const named = pasted.map((file) =>
      file.name && file.name !== "image.png"
        ? file
        : new File([file], `anh-dan-${Date.now()}.${file.type.split("/")[1] || "png"}`, {
            type: file.type,
          })
    );

    addFiles(named);
  };


  return (
    // pb-4 (16px) chứ không phải pb-5: khoảng này giờ nằm DƯỚI dòng miễn trừ, và
    // dòng đó có mt-4 ở trên. Để pb-5 thì trên 16px dưới 20px — lệch 4px, đủ để
    // nhìn ra là không cân. Hai con số này phải đi cùng nhau; đổi một cái thì đổi
    // cả cái kia.
    <div className={`px-4 pb-4 pt-3 relative z-20 ${className}`} style={style}>
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileChange}
        className="hidden"
        accept={FILE_ACCEPT_ATTR}
        multiple
      />

      {/* Lớp phủ "thả được". Portal ra body vì lớp cha có z-index riêng và sẽ
          nhốt một phần tử fixed lại — cùng lý do với toast.

          pointer-events-none để chính lớp phủ không trở thành đích kéo-thả:
          nếu không, nó sẽ tự bắn thêm dragenter/dragleave và tự làm mình nhấp
          nháy ngay khi vừa hiện ra. */}
      {isDropping &&
        createPortal(
          <div
            className="fixed inset-0 z-[190] flex items-center justify-center p-6 pointer-events-none animate-fade-in"
            style={{ backgroundColor: "rgba(0,0,0,.55)" }}
          >
            <div
              className="flex items-center gap-3 rounded-2xl border-2 border-dashed px-6 py-5 text-[15px] font-medium"
              style={{
                borderColor: ACCENT,
                backgroundColor: "var(--nc-popup-bg)",
                color: "var(--nc-popup-text)",
              }}
            >
              <Paperclip className="h-5 w-5" style={{ color: ACCENT }} />
              {disableAttachments
                ? "Hãy bắt đầu cuộc trò chuyện trước đã"
                : "Thả tệp vào đây để đính kèm"}
            </div>
          </div>,
          document.body
        )}

      <AttachmentPreview files={pendingFiles} onRemove={onRemoveFile} />

      <div className="mb-1.5 flex items-center px-1">
        <ModelPicker value={tier} onChange={onTierChange} disabled={isLoading || isUploading} />
      </div>

      {/* Single-row input container */}
      <form
        ref={formRef}
        onSubmit={submitIfNotTooLong}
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
              className={`h-5 w-5 transition-transform duration-200 ${showPlusMenu ? "rotate-45 text-nc-sidebar" : ""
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
                  <Paperclip className="h-4 w-4" />
                  <span>Tải tệp lên</span>
                </button>
              </div>
            </>
          )}
        </div>

        {/* Textarea */}
        <textarea
          ref={textareaRef}
          value={input}
          onChange={(e) => onInputChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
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
          {isUploading ? (
            // Đang nạp tệp: KHÔNG phải nút Dừng. Chưa có luồng nào để dừng, nên
            // một nút Dừng ở đây là nút bấm không ăn. Hiện vòng quay và khoá lại.
            <button
              type="button"
              disabled
              aria-label="Đang tải tệp lên"
              title="Đang tải tệp lên..."
              className="w-10 h-10 flex items-center justify-center rounded-full cursor-not-allowed"
              style={{ backgroundColor: "var(--nc-sidebar-hover)", color: "var(--nc-sidebar-muted)" }}
            >
              <Loader2 className="h-4 w-4 animate-spin" />
            </button>
          ) : isLoading ? (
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
              disabled={!hasSomethingToSend}
              className="w-10 h-10 flex items-center justify-center rounded-full cursor-pointer transition-all disabled:pointer-events-none disabled:opacity-40 hover:opacity-90 active:scale-95"
              style={{
                backgroundColor: hasSomethingToSend ? ACCENT_FILL.backgroundColor : "var(--nc-sidebar-hover)",
                color: hasSomethingToSend ? ACCENT_FILL.color : "var(--nc-sidebar-muted)",
              }}
              title="Gửi"
            >
              <SendHorizontal className="h-5 w-5" />
            </button>
          )}
        </div>
      </form>

      {/* Dòng miễn trừ. Bố cục đo trực tiếp trên gemini.google.com (24/08/2026):
          căn giữa, weight 400, cách ô nhập 16px, màu rgb(196,199,197) — đúng
          bằng --nc-msg-subtext ở chế độ tối, nên dùng biến có sẵn thay vì gán
          màu cứng, và chế độ sáng tự đúng theo.

          Cỡ chữ 14px chứ không phải 13px như Gemini: chủ ý của chủ dự án, muốn
          dòng này dễ thấy hơn. Line-height 18px giữ đúng tỉ lệ ~1.3 của bản gốc.

          Đặt ở ĐÂY chứ không ở chat-messages.tsx: ChatWelcome bọc chính component
          này, nên một chỗ khai là dòng chữ có mặt ở cả màn hình chào lẫn trong
          đoạn chat, không phải khai hai lần rồi lệch nhau. */}
      {showDisclaimer && (
        <p
          className="mt-4 px-4 text-center text-[14px] leading-[18px] font-normal"
          style={{ color: "var(--nc-msg-subtext)" }}
        >
          NovaChat là AI và có thể mắc sai lầm.
        </p>
      )}
    </div>
  );
}