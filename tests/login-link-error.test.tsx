// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("@/app/(auth)/actions", () => ({
  login: vi.fn(),
  signup: vi.fn(),
  signInWithOAuthAction: vi.fn(),
  requestPasswordReset: vi.fn(),
}));
vi.mock("@/lib/report-error", () => ({ reportError: vi.fn() }));

import LoginPage from "@/app/(auth)/login/page";

afterEach(cleanup);

function open(search: string) {
  window.history.replaceState({}, "", `/login${search}`);
  render(<LoginPage />);
}

/** Link hỏng đưa người dùng về đây; trước đây trang im lặng, họ không hiểu vì sao. */
describe("trang đăng nhập khi bị đưa về vì link hỏng", () => {
  it("link email hỏng: nói rõ và chỉ cách làm tiếp", () => {
    open("?error=link");
    expect(screen.getByText(/Link này không dùng được/)).toBeTruthy();
  });

  it("Google chưa xong: nói về Google, không nói về link", () => {
    open("?error=oauth");
    expect(screen.getByText(/Google chưa hoàn tất/)).toBeTruthy();
  });

  it("mở link quá nhiều lần: bảo đợi", () => {
    open("?error=too-many");
    expect(screen.getByText(/thử quá nhiều lần/)).toBeTruthy();
  });

  // Ai cũng sửa được URL: in thẳng chữ trong đó ra là cho kẻ lừa đảo mượn trang này.
  it("không bao giờ in chữ lấy từ URL", () => {
    open("?error=Hay+goi+so+0900");
    expect(screen.queryByText(/0900/)).toBeNull();
  });
});
