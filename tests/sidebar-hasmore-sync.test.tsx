// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import ChatSidebar from "@/components/chat/chat-sidebar";
import { ToastProvider } from "@/components/ui/toast";

/**
 * `hasMore` phải đi theo dữ liệu server trả về, không được mắc ở giá trị cũ.
 *
 * Lỗi bài này canh: thanh bên đồng bộ lại `sessions` mỗi lần `revalidatePath`
 * làm server trả danh sách mới, nhưng `hasMore` thì KHÔNG — nó chỉ được đặt lúc
 * mount và lúc bấm tải thêm.
 *
 * Hỏng ra sao trong thực tế: tài khoản có hơn 40 đoạn chat, người dùng cuộn hết
 * xuống đáy (lúc này `hasMore` đã thành false vì đã tải đủ), rồi đổi tên một
 * đoạn bất kỳ. Server revalidate và trả về TRANG ĐẦU — 40 đoạn, còn nữa. Danh
 * sách co lại còn 40 nhưng `hasMore` vẫn là false, nên mốc tải thêm biến mất và
 * những đoạn chat cũ hơn không còn cách nào với tới, trừ khi tải lại cả trang.
 *
 * Bài test dựng đúng bước chuyển đó ở dạng nhỏ nhất: prop nói "còn nữa" trong
 * khi state đang giữ "hết rồi". Không mô phỏng cú cuộn thật vì jsdom không có
 * IntersectionObserver thật — thứ cần canh là HỢP ĐỒNG "prop thắng state", và
 * đó là thứ điều khiển được từ đây.
 */

vi.mock("next/navigation", () => ({
  useParams: () => ({}),
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
}));

vi.mock("@/app/chat/actions", () => ({
  createChatSession: vi.fn(),
  deleteChatSession: vi.fn(),
  getChatSessions: vi.fn(async () => ({ sessions: [], hasMore: false })),
  renameChatSession: vi.fn(),
  searchChats: vi.fn(async () => []),
  togglePinChatSession: vi.fn(),
}));

vi.mock("@/app/(auth)/actions", () => ({ logout: vi.fn() }));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: null } }) },
  }),
}));

vi.mock("@/lib/report-error", () => ({ reportError: vi.fn() }));

/** Một đoạn chat tối thiểu, đủ để thanh bên dựng được một hàng. */
function chat(id: string) {
  return {
    id,
    userId: "u",
    title: `Đoạn chat ${id}`,
    pinned: false,
    createdAt: new Date(Date.UTC(2026, 0, 1)),
  };
}

function dung(props: Partial<React.ComponentProps<typeof ChatSidebar>> = {}) {
  return render(
    <ToastProvider>
      <ChatSidebar
        initialSessions={[chat("1")]}
        initialHasMore={false}
        isOwner={false}
        unseenErrors={0}
        onOpenDrawer={() => {}}
        isDrawerOpen={false}
        onCloseDrawer={() => {}}
        {...props}
      />
    </ToastProvider>
  );
}

/** Mốc tải thêm chỉ được dựng khi `hasMore` là true. */
function mocTaiThem() {
  return screen.queryByText("Đang tải thêm cuộc trò chuyện");
}

beforeEach(() => {
  // jsdom không có hai API này; thanh bên gọi cả hai ngay lúc mount.
  window.matchMedia = vi.fn().mockReturnValue({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }) as unknown as typeof window.matchMedia;

  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("thanh bên — đồng bộ hasMore từ server", () => {
  it("hiện lại mốc tải thêm khi server nói vẫn còn đoạn chat cũ hơn", () => {
    // Mở đầu: state đang giữ "hết rồi", đúng như sau khi người dùng cuộn tới đáy.
    const { rerender } = dung({ initialHasMore: false });
    expect(mocTaiThem()).toBeNull();

    // revalidatePath làm server dựng lại layout: trang đầu, và CÒN NỮA.
    rerender(
      <ToastProvider>
        <ChatSidebar
          initialSessions={[chat("1"), chat("2")]}
          initialHasMore
          isOwner={false}
          unseenErrors={0}
          onOpenDrawer={() => {}}
          isDrawerOpen={false}
          onCloseDrawer={() => {}}
        />
      </ToastProvider>
    );

    expect(mocTaiThem()).not.toBeNull();
  });

  it("giấu mốc tải thêm khi server nói đã hết", () => {
    const { rerender } = dung({ initialHasMore: true });
    expect(mocTaiThem()).not.toBeNull();

    rerender(
      <ToastProvider>
        <ChatSidebar
          initialSessions={[chat("1")]}
          initialHasMore={false}
          isOwner={false}
          unseenErrors={0}
          onOpenDrawer={() => {}}
          isDrawerOpen={false}
          onCloseDrawer={() => {}}
        />
      </ToastProvider>
    );

    expect(mocTaiThem()).toBeNull();
  });
});
