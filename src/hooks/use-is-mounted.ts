import { useSyncExternalStore } from "react";

const emptySubscribe = () => () => {};

/**
 * Cờ "đã mount ở client", dùng trước khi createPortal để portal không bao giờ
 * chạy trên server.
 *
 * Không dùng useState + useEffect(() => setMounted(true), []): eslint-plugin-
 * react-hooks (react-hooks/set-state-in-effect) coi setState đồng bộ trong
 * effect là lỗi, kể cả khi effect chỉ chạy một lần lúc mount. useSyncExternalStore
 * là cách chuẩn để lấy giá trị "chỉ đúng ở client" mà không tự gọi setState:
 * getServerSnapshot trả false lúc SSR/hydrate, getSnapshot trả true sau đó —
 * React tự render lại, không cần effect nào set state cả.
 */
export function useIsMounted(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}
