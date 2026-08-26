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
          // 11px chứ không phải 10: ở 10px thì "Ctrl" và "Shift" đọc ra thành
          // một vệt xám, mà nhãn phím tắt vô nghĩa nếu phải nheo mắt mới đọc
          // được. Vẫn nhỏ hơn chữ chính (14px) để nó là chú thích, không tranh
          // chỗ với tên nút.
          className="rounded border px-1.5 py-0.5 text-[11px] leading-none font-sans"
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
