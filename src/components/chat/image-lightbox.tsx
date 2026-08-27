"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ImageIcon, Maximize2, ZoomIn, ZoomOut } from "lucide-react";

/**
 * Xem ảnh toàn màn hình, có phóng to / thu nhỏ / kéo để xem phần bị khuất.
 */

interface ImageLightboxProps {
  url: string;
  filename?: string;
  onClose: () => void;
}

/** 1 = vừa khung. Trần 5 lần đủ để đọc chữ trong ảnh chụp màn hình. */
const MIN_SCALE = 1;
const MAX_SCALE = 5;

export default function ImageLightbox({ url, filename = "Ảnh đính kèm", onClose }: ImageLightboxProps) {
  const [scale, setScale] = useState(MIN_SCALE);
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  /**
   * Vừa kéo ảnh xong hay chưa.
   *
   * Cần vì lớp phủ đóng lightbox khi bị bấm. Kéo ảnh để xem phần bị khuất rồi
   * thả tay ra ngoài rìa ảnh sẽ phát ra một sự kiện click trên nền — và tấm ảnh
   * đóng lại ngay giữa lúc người dùng đang xem. Dùng ref chứ không phải state:
   * giá trị này được đọc bên trong chính tay cầm sự kiện click, nên phải đúng
   * NGAY lập tức chứ không đợi tới lần render sau.
   */
  const draggedRef = useRef(false);
  const dragStart = useRef<{ x: number; y: number } | null>(null);

  /**
   * Đang kéo hay không, giữ bằng STATE chứ không đọc `dragStart.current`.
   *
   * Ref không làm component vẽ lại, nên đọc nó lúc render cho ra giá trị của
   * lần render TRƯỚC — hiệu ứng transition sẽ tắt/bật trễ một nhịp, đúng cái
   * cảm giác dính mà nó sinh ra để tránh. Chỉ đặt ở lúc nhấn và nhả, không đặt
   * ở mỗi lần di chuyển, nên tốn thêm đúng hai lần vẽ cho một cú kéo.
   */
  const [isDragging, setIsDragging] = useState(false);

  const zoomTo = useCallback((next: number) => {
    const clamped = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Number(next.toFixed(2))));
    setScale(clamped);
    // Về đúng cỡ vừa khung thì bỏ luôn độ dời — nếu không, ảnh nằm lệch một chỗ
    // vô lý và không còn cách nào kéo nó về giữa.
    if (clamped === MIN_SCALE) setOffset({ x: 0, y: 0 });
  }, []);

  const zoomIn = useCallback(() => zoomTo(scale + 0.5), [scale, zoomTo]);
  const zoomOut = useCallback(() => zoomTo(scale - 0.5), [scale, zoomTo]);
  const resetZoom = useCallback(() => zoomTo(MIN_SCALE), [zoomTo]);

  /**
   * Đổi sang ảnh khác thì trả mọi thứ về mặc định — cần thật, vì khung chat có
   * nút "Xem ảnh tiếp theo" đổi `url` trong lúc lightbox vẫn đang mở. Không có
   * đoạn này thì tấm mới hiện ra đã bị phóng to và dời chỗ theo tấm trước.
   *
   * Chỉnh state NGAY TRONG LÚC RENDER thay vì trong một effect. Đây là cách
   * React khuyến nghị cho việc đặt lại state khi prop đổi: React thấy state đổi
   * trước khi kịp vẽ ra màn hình nên nó bỏ luôn kết quả dở dang và tính lại,
   * không có khung hình nào lọt ra ngoài. Làm bằng effect thì tấm ảnh mới sẽ
   * hiện ở mức phóng cũ đúng một khung hình, rồi mới giật về — và eslint chặn
   * đúng vì lý do đó.
   */
  const [renderedUrl, setRenderedUrl] = useState(url);
  if (url !== renderedUrl) {
    setRenderedUrl(url);
    setScale(MIN_SCALE);
    setOffset({ x: 0, y: 0 });
  }

  /**
   * Phím tắt, BẮT Ở PHA CAPTURE VÀ CHẶN HẲN — không phải addEventListener
   * thường.
   *
   * Lý do: mười một chỗ trong app cùng nghe Escape trên window — các hộp thoại,
   * ngăn kéo ở mobile, ô sửa tin nhắn. Khi lightbox được mở TỪ một hộp thoại
   * (hộp "Tệp trong đoạn chat" là trường hợp thật), một phím Esc chạy CẢ HAI:
   * ảnh đóng, và hộp thoại phía sau đóng theo. Người dùng bấm Esc để thoát khỏi
   * tấm ảnh và mất luôn danh sách tệp.
   *
   * Pha capture trên window chạy TRƯỚC mọi listener pha bubble, kể cả những
   * listener đã đăng ký từ trước — nên thứ tự mount không còn quyết định ai
   * thắng. `stopImmediatePropagation` chặn nốt phần còn lại.
   *
   * Nói cách khác: lightbox đang mở thì nó là lớp trên cùng, và các phím này
   * thuộc về nó. Listener bị gỡ ngay khi lightbox đóng.
   *
   * Gắn ở window vì lớp phủ không giữ focus — người dùng vừa bấm vào ảnh thu
   * nhỏ nên focus vẫn đang ở nút đó.
   */
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        zoomIn();
        return;
      }
      if (e.key === "-" || e.key === "_") {
        e.preventDefault();
        zoomOut();
        return;
      }
      if (e.key === "0") {
        e.preventDefault();
        resetZoom();
        return;
      }
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose, zoomIn, zoomOut, resetZoom]);

  /**
   * Kéo bằng Pointer Events chứ không phải mouse events: cùng một đoạn mã chạy
   * cho cả chuột lẫn ngón tay, nên trên điện thoại cũng kéo được mà không phải
   * viết riêng một nhánh touch.
   */
  const onPointerDown = (e: React.PointerEvent<HTMLImageElement>) => {
    if (scale === MIN_SCALE) return;
    draggedRef.current = false;
    dragStart.current = { x: e.clientX - offset.x, y: e.clientY - offset.y };
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLImageElement>) => {
    if (!dragStart.current) return;
    draggedRef.current = true;
    setOffset({ x: e.clientX - dragStart.current.x, y: e.clientY - dragStart.current.y });
  };

  const onPointerUp = (e: React.PointerEvent<HTMLImageElement>) => {
    dragStart.current = null;
    setIsDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  // Lớp phủ đứng ở z-200. Các hộp thoại của app ở z-150 (chat-files-dialog,
  // confirm-dialog và các hộp cùng khuôn), mà lightbox portal ra document.body
  // nên nó là ANH EM của chúng — z-index là thứ duy nhất phân định ai trên ai.
  // Ở mức 100 như trước, ảnh mở từ hộp "Tệp trong đoạn chat" bị chính hộp đó
  // phủ lên: bấm vào ảnh thì thấy nó chìm xuống dưới, bấm tắt hộp thoại thì mất
  // luôn cả ảnh. Lightbox LUÔN được mở TỪ một thứ khác nên nó luôn là lớp trên
  // cùng; thêm lớp phủ mới thì cho nó số dưới 200.
  //
  // Portal thẳng ra document.body: nếu render tại chỗ, lớp phủ sẽ nằm trong
  // stacking context z-20 của khung nhập liệu (chat-input.tsx), khiến z-index
  // dưới đây chỉ có độ sâu hiệu lực là 20 trên toàn trang — banner lỗi z-50
  // của khung chat khi đó lại vẽ đè lên trên. Component này chỉ mount từ tay
  // cầm sự kiện click phía client nên document luôn tồn tại, không cần chặn SSR.
  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex flex-col animate-fade-in"
      style={{ backgroundColor: "rgba(0,0,0,.92)" }}
      onClick={() => {
        // Vừa kéo ảnh thì bỏ qua cú click này — xem `draggedRef`.
        if (draggedRef.current) {
          draggedRef.current = false;
          return;
        }
        onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={filename}
    >
      <div className="flex items-center gap-3 px-4 py-3 flex-shrink-0">
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng"
          title="Đóng"
          className="h-9 w-9 rounded-full flex items-center justify-center text-white/90 hover:bg-white/10 transition cursor-pointer flex-shrink-0"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <ImageIcon className="h-4 w-4 text-white/60 flex-shrink-0" />
        <p className="text-[13px] text-white/90 truncate min-w-0 flex-1">{filename}</p>

        {/* Bấm vào thanh công cụ KHÔNG được đóng lightbox — nó nằm bên trong
            lớp phủ, mà lớp phủ đóng khi bị bấm. */}
        <div
          className="flex items-center gap-1 flex-shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={zoomOut}
            disabled={scale <= MIN_SCALE}
            aria-label="Thu nhỏ"
            title="Thu nhỏ (phím -)"
            className="h-9 w-9 rounded-full flex items-center justify-center text-white/90 hover:bg-white/10 transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <ZoomOut className="h-5 w-5" />
          </button>

          {/* Bề rộng cố định và chữ số đều nét để hai nút bên cạnh không nhảy
              chỗ mỗi lần con số đổi. */}
          <span className="text-[13px] text-white/70 tabular-nums w-12 text-center select-none">
            {Math.round(scale * 100)}%
          </span>

          <button
            type="button"
            onClick={zoomIn}
            disabled={scale >= MAX_SCALE}
            aria-label="Phóng to"
            title="Phóng to (phím +)"
            className="h-9 w-9 rounded-full flex items-center justify-center text-white/90 hover:bg-white/10 transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <ZoomIn className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={resetZoom}
            disabled={scale === MIN_SCALE}
            aria-label="Vừa khung"
            title="Vừa khung (phím 0)"
            className="h-9 w-9 rounded-full flex items-center justify-center text-white/90 hover:bg-white/10 transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <Maximize2 className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 flex items-center justify-center p-4 overflow-hidden">
        {/* Chặn nổi bọt: bấm vào chính tấm ảnh thì không đóng, chỉ bấm ra nền mới đóng. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt={filename}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (scale === MIN_SCALE) zoomTo(2);
            else resetZoom();
          }}
          onWheel={(e) => zoomTo(scale + (e.deltaY < 0 ? 0.25 : -0.25))}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          draggable={false}
          style={{
            transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
            // Bỏ hiệu ứng khi đang kéo, nếu không ảnh chạy đuổi theo con trỏ
            // chậm một nhịp và cảm giác như bị dính.
            transition: isDragging ? "none" : "transform 120ms ease-out",
            cursor: scale > MIN_SCALE ? "grab" : "default",
            // Chặn trình duyệt tự cuộn/zoom trang khi kéo trên điện thoại.
            touchAction: "none",
          }}
          className="max-h-full max-w-full object-contain rounded-lg select-none"
        />
      </div>
    </div>,
    document.body
  );
}
