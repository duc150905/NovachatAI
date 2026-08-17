import { useSyncExternalStore } from "react";

const emptySubscribe = () => () => {};

/**
 * Đọc một query param của URL hiện tại, an toàn khi render trên server.
 *
 * Vì sao không dùng `useSearchParams` của next/navigation: hook đó buộc trang
 * phải nằm dưới một Suspense boundary, và khi đó Next bỏ hẳn việc dựng sẵn phần
 * cây bên trong — HTML tĩnh chỉ còn cái fallback, nội dung thật đợi hydrate mới
 * hiện. Với /login thì nghĩa là người dùng thấy spinner nhoáng lên trước form.
 *
 * Vì sao không dùng useState + useEffect: `react-hooks/set-state-in-effect` coi
 * setState đồng bộ trong effect là lỗi, và nó có lý — React phải render lần hai
 * ngay sau lần đầu, nên màn hình đúng luôn xuất hiện muộn một nhịp.
 *
 * useSyncExternalStore giải quyết cả hai: `getServerSnapshot` trả null lúc SSR
 * và lúc hydrate (server không có URL của trình duyệt), `getSnapshot` đọc URL
 * thật sau đó, và React tự render lại — không effect, không setState, trang vẫn
 * được dựng sẵn đầy đủ. Cùng lối với [useIsMounted].
 *
 * LƯU Ý: hook này KHÔNG theo dõi URL đổi về sau (`emptySubscribe` không đăng ký
 * gì cả). Nó dùng cho param chỉ đọc một lần lúc vào trang. Cụ thể là an toàn với
 * `window.history.replaceState` mà hai trang gọi để xoá param khỏi thanh địa chỉ:
 * React không được thông báo, nên giá trị đọc được không đổi giữa các lần render
 * và logic đã chạy sẽ không bị chạy lại.
 */
export function useSearchParam(name: string): string | null {
  return useSyncExternalStore(
    emptySubscribe,
    () => new URLSearchParams(window.location.search).get(name),
    () => null
  );
}
