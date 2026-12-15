// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ChatMessages from "@/components/chat/chat-messages";
import { ToastProvider } from "@/components/ui/toast";
import { GPU_LABEL_DELAY_MS } from "@/components/chat/gpu-starting-label";

beforeEach(() => {
  vi.useFakeTimers();
  Element.prototype.scrollIntoView ??= function () {};
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function show(status: "submitted" | "streaming", selfHosted: boolean) {
  render(
    <ToastProvider>
      <ChatMessages
        messages={[{ id: "u1", role: "user", parts: [{ type: "text", text: "Chào" }] }]}
        isLoading
        status={status}
        selfHosted={selfHosted}
        chatInputComponent={null}
        onRegenerate={() => {}}
        onEdit={() => {}}
        feedback={{}}
        onFeedback={() => {}}
      />
    </ToastProvider>
  );
}
const label = () => screen.queryByText(/GPU đang khởi động/);

it("bậc tự host, server chưa trả lời gì: hiện sau độ trễ, không hiện ngay", () => {
  show("submitted", true);
  expect(label()).toBeNull();
  act(() => vi.advanceTimersByTime(GPU_LABEL_DELAY_MS));
  expect(label()).not.toBeNull();
});

it.each([
  ["bậc Gemini chậm", "submitted", false],
  ["model tự host đã bắt đầu trả lời", "streaming", true],
] as const)("%s thì không bao giờ hiện", (_name, status, selfHosted) => {
  show(status, selfHosted);
  act(() => vi.advanceTimersByTime(GPU_LABEL_DELAY_MS * 10));
  expect(label()).toBeNull();
});
