import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Chốt chặn THẬT của mọi trang dưới /chat.
 *
 * Trước đây việc này do `proxy.ts` làm một mình. Từ khi proxy được đổi thành
 * "hỏng thì cho request đi tiếp" (để Supabase chết không kéo cả app xuống
 * trắng), chốt đó phải có ở đây — nếu không, đúng lúc Supabase hỏng là lúc
 * mọi trang /chat mở được mà không cần đăng nhập.
 *
 * Rà từng trang trước khi đổi: /chat/account tự chuyển hướng, /chat/errors và
 * /chat/feedback tự trả 404 cho người không phải chủ app. Còn /chat và
 * /chat/[chatId] thì KHÔNG tự chặn — chúng sống nhờ proxy. Layout này là chỗ
 * duy nhất phủ được cả hai.
 */

let currentUser: { id: string } | null = null;

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: currentUser }, error: null }) },
  }),
}));

vi.mock("@/app/chat/actions", () => ({
  getChatSessions: async () => ({ sessions: [], hasMore: false }),
}));

vi.mock("@/app/chat/error-log-actions", () => ({
  countUnseenErrors: async () => 0,
}));

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function dungLayout() {
  const { default: ChatLayout } = await import("@/app/chat/layout");
  return ChatLayout({ children: null });
}

describe("layout của /chat", () => {
  it("chưa đăng nhập thì chuyển thẳng về /login", async () => {
    currentUser = null;

    // Hỏi ĐÚNG thứ cần: có phải lỗi điều khiển của `redirect` tới /login không.
    // Bản đầu của bài test này chỉ hỏi "có ném không" và nó XANH GIẢ: gỡ chốt
    // đi thì `user.id` ném TypeError, vẫn là ném, test vẫn xanh.
    const loi = await dungLayout().then(
      () => null,
      (error: unknown) => error as { digest?: string }
    );

    expect(loi?.digest).toContain("NEXT_REDIRECT");
    expect(loi?.digest).toContain("/login");
  });

  it("đã đăng nhập thì dựng bình thường", async () => {
    currentUser = { id: "11111111-1111-1111-1111-111111111111" };

    await expect(dungLayout()).resolves.toBeTruthy();
  });
});
