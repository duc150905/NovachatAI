"use client";

import { useIsMounted } from "@/hooks/use-is-mounted";

/**
 * Nhãn nhỏ hiện phím tắt ngay cạnh thứ nó điều khiển.
 *
 * Một phím tắt không ai biết thì bằng không có. Chỗ duy nhất người dùng chịu
 * đọc là ngay cạnh cái nút — không phải trong trang trợ giúp mà chẳng ai mở.
 *
 * Chờ mounted rồi mới vẽ: phím bổ trợ khác nhau giữa macOS và phần còn lại, mà
 * server thì không biết mình đang dựng trang cho máy nào. Vẽ trước rồi sửa sau
 * là lệch hydrate — React sẽ than, và người dùng thấy chữ nhấp nháy đổi.
 */
export default function KeyHint({ keys }: { keys: string[] }) {
  const mounted = useIsMounted();
  if (!mounted) return null;

  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

  return (
    <span className="flex items-center gap-0.5" aria-hidden="true">
      {keys.map((key) => (
        <kbd
          key={key}
          className="rounded border px-1 py-px text-[10px] leading-none font-sans"
          style={{
            borderColor: "var(--nc-sb-border)",
            color: "var(--nc-sb-muted)",
          }}
        >
          {key === "mod" ? (isMac ? "⌘" : "Ctrl") : key === "shift" ? (isMac ? "⇧" : "Shift") : key}
        </kbd>
      ))}
    </span>
  );
}
