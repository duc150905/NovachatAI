"use client";

import { useState, useTransition, useCallback, useEffect, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import { deleteChatSession, renameChatSession, togglePinChatSession } from "@/app/chat/actions";
import { createSharedChat } from "@/app/chat/share-actions";
import type { ChatSession } from "./sidebar-chat-item";
import ChatFilesDialog from "./chat-files-dialog";
import ShareChatDialog from "./share-chat-dialog";
import RenameChatDialog from "./rename-chat-dialog";
import ConfirmDialog from "./confirm-dialog";
import { reportError } from "@/lib/report-error";
import {
  MoreVertical,
  Pin,
  PinOff,
  PencilLine,
  Paperclip,
  Trash2,
  Share2,
  Download,
  FileText,
  FileCode,
} from "lucide-react";
import { useToast } from "@/components/ui/toast";

/**
 * Chờ bấy lâu rồi mới hiện toast "đang tạo tài liệu".
 *
 * 400ms là ngưỡng quen thuộc của các bộ chỉ báo tải: dài hơn cái chớp mắt nên
 * việc nhanh không kịp làm phiền ai, mà vẫn ngắn hơn nhiều so với lúc người ta
 * bắt đầu nghi nút bấm hỏng.
 */
const PENDING_TOAST_DELAY_MS = 400;

interface ChatMenuProps {
  sessions: ChatSession[];
}

/**
 * Đọc tên tệp từ header Content-Disposition mà route PDF trả về (xem
 * `contentDisposition` trong route.tsx). Tải bằng fetch + blob thì trình
 * duyệt không tự đọc header này như khi điều hướng thẳng, nên phải tự lấy —
 * nếu không, tên tệp tải xuống sẽ là một chuỗi ngẫu nhiên vô nghĩa lấy từ URL
 * blob:. Ưu tiên `filename*` (RFC 5987, giữ dấu tiếng Việt) trước `filename`.
 *
 * `fallback` là THAM SỐ chứ không phải chuỗi cứng: hai định dạng xuất ra dùng
 * chung hàm này, và một tên dự phòng cứng đuôi .pdf sẽ khiến tệp Word bị lưu
 * với đuôi .pdf mỗi lần header lỗi định dạng — Windows mở nó bằng trình đọc PDF
 * rồi báo tệp hỏng.
 */
function filenameFromContentDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8Match) {
    try {
      return decodeURIComponent(utf8Match[1]);
    } catch {
      // Header lỗi định dạng — rơi xuống nhánh filename= ASCII bên dưới.
    }
  }
  const asciiMatch = /filename="?([^";]+)"?/i.exec(header);
  return asciiMatch ? asciiMatch[1] : fallback;
}

/**
 * Nút "⋮" nổi phía trên góc phải khung chat, cho phép ghim / đổi tên / xoá /
 * xem tệp ngay tại đây thay vì bắt người dùng phải tìm đúng hàng trong sidebar.
 *
 * Trước đây đây là cả một thanh header (tiêu đề + viền dưới); bỏ đi theo đúng
 * tham chiếu (Gemini không có thanh header, chỉ có nút "⋮" nổi) vì tiêu đề đã
 * hiển thị sẵn ở sidebar, và viền dưới chỉ chia đôi khung chat mà không được
 * gì. Đổi tên bây giờ mở RenameChatDialog thay vì gõ trực tiếp vào tiêu đề,
 * vì tiêu đề không còn hiển thị ở đây nữa.
 *
 * Gọi thẳng các server action mà sidebar đã dùng (không bọc thêm một action
 * khác làm cùng việc), để hai lối vào không thể lệch nhau về hành vi.
 */
export default function ChatMenu({ sessions }: ChatMenuProps) {
  const params = useParams();
  const router = useRouter();
  const chatId = params.chatId as string;

  const session = sessions.find((s) => s.id === chatId);

  const [isPending, startTransition] = useTransition();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [showRenameDialog, setShowRenameDialog] = useState(false);
  const [showFilesDialog, setShowFilesDialog] = useState(false);
  const [showShareDialog, setShowShareDialog] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [shareError, setShareError] = useState(false);
  // Mỗi lần bấm chia sẻ mang một số thứ tự. Đóng hộp thoại rồi bấm lại ngay thì
  // lời hứa của lần trước vẫn có thể về sau lần sau — số này để bỏ qua kết quả
  // đã cũ thay vì hiện nhầm link.
  const shareRequestRef = useRef(0);
  const { showToast, hideToast } = useToast();

  /**
   * Tạo link chia sẻ NGAY TẠI CÚ BẤM, không phải trong useEffect của hộp thoại.
   *
   * Bản đầu đặt lời gọi này trong một effect chạy lúc hộp thoại mount, và nó đã
   * sinh ra hai link cho một lần bấm: effect chạy lại mỗi khi component mount
   * lại, mà mount lại thì có nhiều đường — Fast Refresh lúc đang mở hộp thoại,
   * một lần render lại làm cây con bị dựng lại, hay bất cứ thứ gì sau này.
   *
   * Đây là thao tác GHI, không phải đồng bộ hoá với thứ gì bên ngoài, nên chỗ
   * của nó là trình xử lý sự kiện: sự kiện chỉ xảy ra khi có người bấm thật.
   */
  const handleShare = useCallback(() => {
    if (!session) return;
    const requestId = shareRequestRef.current + 1;
    shareRequestRef.current = requestId;

    setIsMenuOpen(false);
    setShareUrl(null);
    setShareError(false);
    setShowShareDialog(true);

    createSharedChat(session.id)
      .then((shareId) => {
        if (shareRequestRef.current !== requestId) return;
        setShareUrl(`${window.location.origin}/share/${shareId}`);
      })
      .catch(() => {
        if (shareRequestRef.current !== requestId) return;
        setShareError(true);
      });
  }, [session]);

  /**
   * Tải một tệp xuất ra từ route.
   *
   * fetch + blob thay vì điều hướng thẳng (window.location.href): khi route trả
   * lỗi (401 hết phiên, 500 lỗi server — proxy.ts CỐ Ý loại trừ api/ khỏi
   * matcher nên phiên hết hạn là chuyện thực tế xảy ra), điều hướng thẳng thay
   * nguyên khung chat bằng trang chữ "Unauthorized" hoặc một cục JSON lỗi. Kiểm
   * response.ok trước khi động vào DOM, báo lỗi bằng toast sẵn có và giữ nguyên
   * người dùng ở màn hình chat nếu thất bại.
   *
   * Bọc trong startTransition (React 19 hỗ trợ async trong đây) để tận dụng
   * `isPending` đã có — nút "⋮" mờ đi và không bấm được trong lúc tải.
   */
  const downloadExport = useCallback(
    (
      format: "pdf" | "docx" | "md",
      fallbackName: string,
      pendingMessage: string,
      failureMessage: string
    ) => {
      if (!session) return;
      setIsMenuOpen(false);

      // Toast "đang tạo" HOÃN lại một nhịp thay vì hiện ngay: đoạn chat ngắn
      // dựng xong trong vài trăm mili giây, và một thông báo loé lên rồi tắt
      // ngay còn khó chịu hơn là không có gì. Chỉ việc nào thật sự phải chờ mới
      // đáng nói ra.
      //
      // Và khi đã hiện thì nó ở lại (`sticky`) tới lúc xong: toast thường tự
      // tắt sau 4 giây, mà cuộc trò chuyện dài mất lâu hơn thế — lời nhắn sẽ
      // biến mất đúng lúc người dùng còn đang chờ và tưởng nút bấm hỏng.
      let pendingShown = false;
      const pendingTimer = setTimeout(() => {
        pendingShown = true;
        showToast(pendingMessage, { sticky: true });
      }, PENDING_TOAST_DELAY_MS);

      // Gỡ toast "đang tạo" ở CẢ hai nhánh. Trước đây nhánh lỗi cố ý không gỡ,
      // vì hồi đó toast lỗi tự đè lên toast "đang tạo" — nay toast xếp chồng
      // nên không còn đè nữa, không gỡ thì lời nhắn "đang tạo" nằm lại mãi bên
      // cạnh thông báo lỗi. hideToast() chỉ đụng tới toast sticky, nên gọi nó
      // không nuốt mất thông báo lỗi dù thứ tự hai lời gọi có thế nào.
      const stopPending = () => {
        clearTimeout(pendingTimer);
        if (pendingShown) hideToast();
      };

      startTransition(async () => {
        let objectUrl: string | null = null;
        try {
          const response = await fetch(`/api/chat/${session.id}/${format}`);
          if (!response.ok) {
            stopPending();
            showToast(failureMessage);
            return;
          }
          const blob = await response.blob();
          objectUrl = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = objectUrl;
          link.download = filenameFromContentDisposition(
            response.headers.get("content-disposition"),
            fallbackName
          );
          document.body.appendChild(link);
          link.click();
          link.remove();
          // Tắt hẳn thay vì hiện thêm "đã xong": trình duyệt đã có thanh tải
          // xuống của riêng nó, thông báo thứ hai chỉ là tiếng ồn.
          stopPending();
        } catch (err) {
          reportError(`xuất tài liệu/${format}`, err);
          stopPending();
          showToast(failureMessage);
        } finally {
          // KHÔNG thu hồi ngay. Trên Android Chrome, lượt tải bắt đầu KHÔNG
          // đồng bộ với link.click(): thu hồi blob ngay sau cú click là huỷ
          // luôn lượt tải đó — im lặng, không báo lỗi, không có tệp nào. Trên
          // máy tính lượt tải bắt đầu ngay nên lỗi này không bao giờ lộ ra, và
          // đó là lý do nó sống sót qua mọi lần kiểm trước đây.
          //
          // 60 giây là thừa sức cho trình duyệt đọc xong blob, mà cái giá chỉ
          // là giữ một tệp trong bộ nhớ thêm một phút.
          if (objectUrl) {
            const url = objectUrl;
            setTimeout(() => URL.revokeObjectURL(url), 60_000);
          }
        }
      });
    },
    [session, startTransition, showToast, hideToast]
  );

  const handleTogglePin = useCallback(() => {
    if (!session) return;
    setIsMenuOpen(false);
    startTransition(async () => {
      await togglePinChatSession(session.id, !session.pinned);
      router.refresh();
    });
  }, [session, router]);

  const handleConfirmRename = useCallback(
    (title: string) => {
      if (!session) return;
      startTransition(async () => {
        await renameChatSession(session.id, title);
        router.refresh();
      });
    },
    [session, router]
  );

  // Mở hộp thoại thay vì xoá luôn. Đóng menu trước: hộp thoại phủ kín màn
  // hình, để menu mở phía sau thì bấm "Hủy" xong người dùng quay lại một menu
  // tưởng như chưa từng đóng.
  const handleDelete = useCallback(() => {
    if (!session) return;
    setIsMenuOpen(false);
    setShowDeleteConfirm(true);
  }, [session]);

  const confirmDelete = useCallback(() => {
    if (!session) return;
    setShowDeleteConfirm(false);
    startTransition(async () => {
      await deleteChatSession(session.id);
      router.push("/chat");
    });
  }, [session, router]);

  // Escape đóng menu "⋮" giống như popup tệp đính kèm bên dưới đóng bằng Escape.
  useEffect(() => {
    if (!isMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isMenuOpen]);

  // Chưa xác định được đoạn chat (route /chat, hoặc id lạ) thì không có gì để
  // hiển thị — đây là điều giữ cho màn hình chào mừng không bị dính nút "⋮".
  if (!session) return null;

  return (
    <>
      {/* absolute + z-30: main ở layout.tsx đã là "relative" nên neo đúng vào
          góc khung chat. z-30 cao hơn danh sách tin nhắn (không đặt z-index,
          tức mặc định) để nút luôn bấm được, nhưng thấp hơn hẳn các lớp phủ
          toàn màn hình — lightbox z-[100], hai hộp thoại z-[150], toast
          z-[200] — nên không bao giờ che mất chúng. */}
      <div className="absolute top-3 right-3 z-30">
        <button
          type="button"
          onClick={() => setIsMenuOpen((prev) => !prev)}
          disabled={isPending}
          className="rounded-full border p-2 transition-colors cursor-pointer disabled:opacity-50"
          style={{ borderColor: "var(--nc-divider)", backgroundColor: "transparent", color: "var(--nc-msg-text)" }}
          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "var(--nc-sb-hover)")}
          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
          title="Tuỳ chọn"
          aria-label="Tuỳ chọn cuộc trò chuyện"
        >
          <MoreVertical className="h-[18px] w-[18px]" />
        </button>

        {isMenuOpen && (
          <>
            <div
              className="fixed inset-0 z-40 cursor-default"
              onClick={() => setIsMenuOpen(false)}
            />
            <div
              // w-72: nhãn dài nhất ("Tệp trong cuộc trò chuyện này") cần khoảng
              // 190px cho phần chữ; w-56 cũ chỉ chừa được ~166px sau khi trừ lề
              // và icon nên nó bị bẻ xuống hai dòng.
              className="absolute right-0 top-11 z-50 w-72 rounded-2xl border p-1.5 shadow-xl animate-scale-in"
              style={{
                backgroundColor: "var(--nc-popup-bg)",
                borderColor: "var(--nc-popup-border)",
                color: "var(--nc-popup-text)",
              }}
            >
              {/* Thứ tự các mục bám theo bản thiết kế tham chiếu. Mọi mục ở đây
                  đều làm việc thật — không còn mục nào chỉ có giao diện. */}
              <MenuItem
                icon={<Share2 className="h-4 w-4" />}
                label="Chia sẻ cuộc trò chuyện"
                disabled={isPending}
                onClick={handleShare}
              />
              <MenuItem
                icon={<Paperclip className="h-4 w-4" />}
                label="Tệp trong cuộc trò chuyện này"
                disabled={isPending}
                onClick={() => {
                  setIsMenuOpen(false);
                  setShowFilesDialog(true);
                }}
              />
              <MenuItem
                icon={session.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
                label={session.pinned ? "Bỏ ghim" : "Ghim"}
                disabled={isPending}
                onClick={handleTogglePin}
              />
              <MenuItem
                icon={<PencilLine className="h-4 w-4" />}
                label="Đổi tên"
                disabled={isPending}
                onClick={() => {
                  setIsMenuOpen(false);
                  setShowRenameDialog(true);
                }}
              />
              <MenuItem
                icon={<Download className="h-4 w-4" />}
                label="Tải bản PDF xuống"
                disabled={isPending}
                onClick={() =>
                  downloadExport(
                    "pdf",
                    "cuoc-tro-chuyen.pdf",
                    "Đang tạo bản PDF…",
                    "Không tải được PDF. Vui lòng thử lại."
                  )
                }
              />
              <MenuItem
                icon={<FileText className="h-4 w-4" />}
                label="Xuất sang Tài liệu"
                disabled={isPending}
                onClick={() =>
                  downloadExport(
                    "docx",
                    "cuoc-tro-chuyen.docx",
                    "Đang tạo tài liệu Word…",
                    "Không xuất được tài liệu. Vui lòng thử lại."
                  )
                }
              />
              <MenuItem
                icon={<FileCode className="h-4 w-4" />}
                label="Xuất Markdown"
                disabled={isPending}
                onClick={() =>
                  downloadExport(
                    "md",
                    "cuoc-tro-chuyen.md",
                    "Đang tạo tệp Markdown…",
                    "Không xuất được tệp Markdown. Vui lòng thử lại."
                  )
                }
              />
              <MenuItem
                icon={<Trash2 className="h-4 w-4" />}
                label="Xoá"
                danger
                disabled={isPending}
                onClick={handleDelete}
              />
            </div>
          </>
        )}
      </div>

      {showRenameDialog && (
        <RenameChatDialog
          currentTitle={session.title}
          onCancel={() => setShowRenameDialog(false)}
          onConfirm={(title) => {
            setShowRenameDialog(false);
            handleConfirmRename(title);
          }}
        />
      )}

      {showShareDialog && (
        <ShareChatDialog
          url={shareUrl}
          error={shareError}
          onClose={() => setShowShareDialog(false)}
        />
      )}

      {showFilesDialog && (
        <ChatFilesDialog chatId={session.id} onClose={() => setShowFilesDialog(false)} />
      )}

      {showDeleteConfirm && session && (
        <ConfirmDialog
          title="Xoá cuộc trò chuyện"
          message={`"${session.title}" và toàn bộ tin nhắn bên trong sẽ bị xoá. Không khôi phục lại được.`}
          confirmLabel="Xoá"
          onConfirm={confirmDelete}
          onClose={() => setShowDeleteConfirm(false)}
        />
      )}
    </>
  );
}

function MenuItem({
  icon,
  label,
  onClick,
  danger = false,
  disabled = false,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      // whitespace-nowrap: nhãn luôn nằm gọn một hàng. Panel đã đủ rộng cho các
      // nhãn hiện tại, nhưng khoá luôn ở đây để sau này thêm mục dài hơn thì nó
      // tràn ra cho thấy ngay, chứ không âm thầm bẻ xuống dòng.
      className="w-full flex items-center gap-3 px-3 py-2.5 text-[14px] rounded-xl transition cursor-pointer text-left whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
      style={{ color: danger ? "#ef4444" : "var(--nc-popup-text)" }}
      onMouseEnter={(e) => {
        e.currentTarget.style.backgroundColor = danger
          ? "rgba(239,68,68,.1)"
          : "var(--nc-popup-hover)";
      }}
      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
