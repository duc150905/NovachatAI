"use client";

import { useState, useTransition, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useSearchParam } from "@/hooks/use-search-param";
import { createChatSession } from "./actions";
import ChatInput from "@/components/chat/chat-input";
import ChatWelcome from "@/components/chat/chat-welcome";
import AuthStatusCard from "@/components/auth/auth-status-card";
import { setPendingAttachments } from "@/lib/pending-attachments";
import { DEFAULT_TIER, isModelTier, type ModelTier } from "@/lib/models";
import { MODEL_TIER_STORAGE_KEY } from "@/components/chat/model-picker";

export default function ChatLandingPage() {
  const router = useRouter();
  const [input, setInput] = useState("");
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [isPending, startTransition] = useTransition();

  // Cùng khoá localStorage với chat-client.tsx, để bậc chọn ở màn hình chào
  // này (trước khi có chatId) vẫn còn nguyên khi đoạn chat mới được tạo và
  // ChatClient tự đọc lại đúng khoá đó.
  const [tier, setTier] = useState<ModelTier>(DEFAULT_TIER);

  useEffect(() => {
    const saved = localStorage.getItem(MODEL_TIER_STORAGE_KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- khôi phục bậc đã lưu khi mount
    if (isModelTier(saved)) setTier(saved);
  }, []);

  const handleTierChange = useCallback((next: ModelTier) => {
    setTier(next);
    localStorage.setItem(MODEL_TIER_STORAGE_KEY, next);
  }, []);

  // Màn hình chờ SUY RA từ URL, không phải một state được set trong effect —
  // setState đồng bộ trong effect bắt React render lần hai ngay sau lần đầu, nên
  // màn hình chào nhoáng lên một nhịp trước khi bị thay thế.
  //
  // Phải tách thành hai phần chứ không gộp vào `useState(verified === "signup")`:
  // initializer của useState chỉ chạy đúng một lần, mà `verified` lúc render đầu
  // (kể cả khi hydrate) vẫn là null — giá trị thật chỉ tới ở lần render sau, nên
  // gộp lại thì state sẽ mắc ở false mãi. `dismissed` thì là state thật, được đặt
  // trong callback của setTimeout nên không phạm luật.
  const verified = useSearchParam("verified");
  const [dismissed, setDismissed] = useState(false);
  const isVerifying = verified === "signup" && !dismissed;

  useEffect(() => {
    if (verified === "signup") {
      const channel = new BroadcastChannel("auth_verification");

      // Báo cho tab đăng ký ban đầu biết để nó cũng vào chat.
      channel.postMessage({ type: "EMAIL_VERIFIED", verifiedType: "signup" });

      // KHÔNG gọi window.close(): trình duyệt chỉ cho phép đóng tab do chính
      // script mở ra, còn tab này do người dùng bấm link trong mail nên lệnh bị
      // chặn — tab đứng im, người dùng tưởng hỏng. Tab này đã đăng nhập xong và
      // đang ở /chat rồi, nên cứ để họ dùng luôn tại đây.

      // Sau 2.5s tắt màn hình chờ để họ tự do tương tác
      const timer = setTimeout(() => {
        setDismissed(true);
        channel.close();
        // Xóa query param để khi reload không chạy lại logic này
        const newUrl = window.location.pathname;
        window.history.replaceState({}, "", newUrl);
      }, 2500);

      return () => {
        clearTimeout(timer);
        channel.close();
      };
    } else if (verified === "login" || verified === "true") {
      // Đăng nhập thành công -> bỏ qua modal, vào thẳng phòng chat
      const newUrl = window.location.pathname;
      window.history.replaceState({}, "", newUrl);
    }
  }, [verified]);

  const handleStartChat = (promptText: string) => {
    // Cho phép gửi khi chỉ có tệp mà không có chữ.
    if ((!promptText.trim() && pendingFiles.length === 0) || isPending) return;

    startTransition(async () => {
      try {
        // Tạo với tên MẶC ĐỊNH, không tự đặt tên từ 5 từ đầu như trước.
        // api/chat/route.ts chỉ sinh tiêu đề khi tên còn là mặc định — đặt sẵn ở
        // đây sẽ khiến điều kiện đó không bao giờ đúng, và mọi đoạn chat bắt đầu
        // từ trang này sẽ mất phần đặt tên bằng AI.
        const chatId = await createChatSession();
        // Bàn giao tệp qua bộ nhớ tạm — URL không mang được đối tượng File.
        setPendingAttachments(pendingFiles);
        setPendingFiles([]);
        router.push(`/chat/${chatId}?prompt=${encodeURIComponent(promptText)}`);
      } catch (error) {
        console.error("Lỗi khi bắt đầu cuộc trò chuyện mới:", error);
      }
    });
  };

  if (isVerifying) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center h-full w-full relative overflow-hidden bg-nc-main font-sans transition-colors duration-200">
        {/* Quầng sáng: giống hệt màn hình chào (xem chat-welcome.tsx) */}
        <div
          className="absolute inset-0 pointer-events-none z-0 transition-colors duration-200"
          style={{
            backgroundImage:
              "radial-gradient(ellipse 90% 55% at 50% 118%, var(--nc-glow), transparent 70%)",
          }}
        />

        <div className="z-10 w-full flex justify-center px-4">
          <AuthStatusCard
            title="Đăng ký thành công!"
            description="Tài khoản đã sẵn sàng. Bạn bắt đầu trò chuyện ngay tại đây được rồi."
          />
        </div>
      </div>
    );
  }

  return (
    // Dùng chung ChatWelcome với trạng thái rỗng của khung tin nhắn, để hai màn
    // hình không thể lệch nhau như trước.
    <ChatWelcome>
      <ChatInput
        input={input}
        onInputChange={setInput}
        handleSubmit={(e) => {
          e.preventDefault();
          handleStartChat(input);
        }}
        isLoading={isPending}
        stop={() => { }}
        className="bg-transparent w-full !p-0"
        pendingFiles={pendingFiles}
        onFilesSelect={(files) => setPendingFiles((prev) => [...prev, ...files])}
        onRemoveFile={(index) => setPendingFiles((prev) => prev.filter((_, i) => i !== index))}
        tier={tier}
        onTierChange={handleTierChange}
      />
    </ChatWelcome>
  );
}