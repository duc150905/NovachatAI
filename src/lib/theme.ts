/**
 * Giao diện sáng/tối: lưu ở đâu, gắn vào đâu, và ai gắn TRƯỚC.
 *
 * Trước đây toàn bộ chuyện này nằm trong `chat-sidebar.tsx` — không phải vì nó
 * thuộc về sidebar, mà chỉ vì cái nút đổi giao diện nằm ở đó. Hệ quả là class
 * `dark` chỉ được gắn trong một `useEffect`, tức là SAU khi trình duyệt đã vẽ
 * xong khung hình đầu tiên. Mà `:root` trong globals.css là bảng màu SÁNG, còn
 * mặc định của app là TỐI — nên mỗi lần tải trang chat, người dùng thấy loé
 * trắng một cái rồi mới tối lại. Ai để giao diện tối (tức là mặc định, tức là
 * gần như tất cả) đều dính, mọi lần tải trang.
 */

export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "theme";

/** Chưa chọn gì thì tối. Đây là mặc định app đã dùng từ đầu, giữ nguyên. */
export const DEFAULT_THEME: Theme = "dark";

function isTheme(value: unknown): value is Theme {
  return value === "light" || value === "dark";
}

/** Gắn class lên `<html>` và ghi lại lựa chọn. Chỉ gọi được ở client. */
export function applyTheme(theme: Theme) {
  const root = window.document.documentElement;
  root.classList.add(theme);
  root.classList.remove(theme === "dark" ? "light" : "dark");
  localStorage.setItem(THEME_STORAGE_KEY, theme);
}

/** Lựa chọn đã lưu, hoặc mặc định nếu chưa có / giá trị rác. */
export function readStoredTheme(): Theme {
  const saved = localStorage.getItem(THEME_STORAGE_KEY);
  return isTheme(saved) ? saved : DEFAULT_THEME;
}

/**
 * Đoạn script chạy CHẶN, nhúng vào `<head>` qua `next/script` với strategy
 * `beforeInteractive` (xem layout.tsx).
 *
 * Phải là script nội tuyến chứ không phải một effect của React: nó cần chạy
 * xong TRƯỚC khung hình đầu tiên, mà mọi effect đều chạy sau đó. `next/script`
 * nhận nội dung nội tuyến cùng với `beforeInteractive` — tài liệu chỉ nêu ví
 * dụ kèm `src`, nhưng đã thử trong trình duyệt: script nằm trong `<head>` và
 * class được gắn đúng cho cả hai lựa chọn sáng/tối.
 *
 * Ghép chuỗi từ chính các hằng số ở trên chứ không viết tay lại "theme" hay
 * "dark": script này không import được gì (nó chạy trước cả bundle), nên đây là
 * cách duy nhất để nó không bao giờ lệch khỏi phần còn lại của file.
 *
 * Bọc try/catch vì `localStorage` ném lỗi khi trình duyệt chặn cookie/site
 * data. Ném ở đây thì script chết giữa chừng và trang mất luôn class — thà rơi
 * về mặc định.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY
)});if(t!=="light"&&t!=="dark")t=${JSON.stringify(
  DEFAULT_THEME
)};var r=document.documentElement;r.classList.add(t);r.classList.remove(t==="dark"?"light":"dark")}catch(e){document.documentElement.classList.add(${JSON.stringify(
  DEFAULT_THEME
)})}})()`;
