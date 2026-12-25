// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

/**
 * Dựng ChatClient THẬT, chỉ giả mạng: thứ cần canh nằm ở chỗ các mảnh nối vào
 * nhau (thông báo đứng ở đâu, có báo lên trang Lỗi không, nút "Thử lại" hiện lúc
 * nào), không nằm trong hàm thuần nào.
 */

const reported = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/app/chat/actions", () => ({}));
vi.mock("@/lib/report-error", () => ({ reportError: reported }));

import ChatClient from "@/components/chat/chat-client";
import { ToastProvider } from "@/components/ui/toast";
import { setModelTier } from "@/hooks/use-model-tier";
import { formatRateLimited } from "@/lib/rate-limit-notice";

const geminiUsedUp = formatRateLimited({
  tier: "fast",
  blocked: { fast: "user-daily", smart: "user-daily", local: null },
  reopensAt: 0,
  gpuDown: false,
});

const fetchMock = vi.fn();

async function sendAndFail(body: string, status = 429) {
  fetchMock.mockImplementation(async () => new Response(body, { status }));
  render(
    <ToastProvider>
      <ChatClient
        chatId="c1"
        initialHasMore={false}
        initialMessages={[
          { id: "u1", role: "user", content: "chào", attachments: null, createdAt: new Date() } as never,
        ]}
      />
    </ToastProvider>
  );
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: "câu hỏi" } });
  await act(async () => {
    fireEvent.keyDown(input, { key: "Enter" });
  });
  return screen.findByRole("status");
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
  setModelTier("fast");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  reported.mockReset();
});

describe("thông báo khi một lượt không gửi được", () => {
  it("nằm ngay trên ô nhập, SAU các tin nhắn", async () => {
    const notice = await sendAndFail(geminiUsedUp);
    expect(notice.textContent).toContain("hết lượt Gemini");
    const follows = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(screen.getByText("câu hỏi").compareDocumentPosition(notice) & follows).toBeTruthy();
    expect(notice.compareDocumentPosition(screen.getByRole("textbox")) & follows).toBeTruthy();
  });

  it("hết lượt KHÔNG phải lỗi, không ghi vào trang Lỗi", async () => {
    await sendAndFail(geminiUsedUp);
    expect(reported).not.toHaveBeenCalled();
  });

  it("lỗi thật thì vẫn ghi", async () => {
    await sendAndFail("Internal Server Error", 500);
    expect(reported).toHaveBeenCalledTimes(1);
  });

  it("mức đang chọn hết lượt thì không cho bấm lại; đổi sang mức còn lượt thì gửi lại được câu đó", async () => {
    await sendAndFail(geminiUsedUp);
    expect(screen.queryByRole("button", { name: "Thử lại" })).toBeNull();

    act(() => setModelTier("local"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const body = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(body.tier).toBe("local");
    expect(body.messages.at(-1)).toMatchObject({ role: "user", parts: [{ type: "text", text: "câu hỏi" }] });
  });
});
