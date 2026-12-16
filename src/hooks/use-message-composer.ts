"use client";

import { useCallback, useState } from "react";
import type { UIMessage } from "ai";
import type { UseChatHelpers } from "@ai-sdk/react";
import { uploadAttachments, UploadQuotaError } from "@/lib/upload-attachment";
import { getModelTier } from "@/hooks/use-model-tier";
import { reportError } from "@/lib/report-error";

/**
 * Ô soạn tin: chữ đang gõ, tệp đang chờ gửi, và chính hành động gửi.
 *
 * Bước BA trong ba bước tách `chat-client.tsx`. Ba cụm state ở đây đi liền
 * nhau vì cùng phục vụ một việc — và `submitText` phải nằm cùng chỗ với chúng,
 * chứ không tách riêng phần "nạp tệp": việc nạp tệp đan vào đúng thứ tự dọn ô
 * nhập, và tách đôi là làm hỏng thứ tự đó.
 *
 * Toàn bộ phần thân chuyển sang đây NGUYÊN VĂN, gồm cả hai chú thích ghi lại
 * hai cái bẫy: vì sao `isUploading` KHÔNG được gộp vào `isLoading`, và vì sao
 * phải nạp tệp TRƯỚC khi dọn ô nhập.
 */
export function useMessageComposer({
  chatId,
  isLoading,
  sendMessage,
  showToast,
}: {
  chatId: string;
  /** Đang chờ hoặc đang nhận câu trả lời. Tính ở component vì chỗ khác cũng cần. */
  isLoading: boolean;
  /**
   * Lấy THẲNG kiểu của SDK thay vì tự khai lại một chữ ký gần đúng. Bản đầu tôi
   * tự viết `(message: { text?: string; files?: FileUIPart[] }) => void` và tsc
   * bắt ngay: kiểu thật đòi HOẶC có `text` là chuỗi, HOẶC có `files` — không
   * phải hai trường cùng không bắt buộc. Kiểu tự khai là một lời hứa không ai
   * kiểm; ở đợt trước nó đã làm trang lỗi trắng màn hình một lần.
   */
  sendMessage: UseChatHelpers<UIMessage>["sendMessage"];
  showToast: (message: string) => void;
}) {
  const [input, setInput] = useState("");
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);

  /**
   * Tệp đang bay lên Storage.
   *
   * GIỮ RIÊNG, không gộp vào `isLoading`. Gộp thì nút gửi biến thành nút Dừng
   * trong lúc nạp tệp — mà `stop()` của AI SDK lúc đó không có luồng nào để
   * dừng, nên người dùng bấm vào và không có gì xảy ra.
   */
  const [isUploading, setIsUploading] = useState(false);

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
          if (!(error instanceof UploadQuotaError)) reportError("chat/nạp tệp đính kèm", error);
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

  return { input, setInput, pendingFiles, setPendingFiles, isUploading, submitText };
}
