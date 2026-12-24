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

const FILE = { type: "file", mediaType: "application/pdf", filename: "luat.pdf", url: "/x" } as const;
const IMAGE = { type: "file", mediaType: "image/png", filename: "a.png", url: "/x" } as const;

function show(status: "submitted" | "streaming", selfHosted: boolean, file?: typeof FILE | typeof IMAGE) {
  render(
    <ToastProvider>
      <ChatMessages
        messages={[{ id: "u1", role: "user", parts: [{ type: "text", text: "Chào" }, ...(file ? [file] : [])] }]}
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

it("có tệp thì nói cả việc đọc tệp: GPU thức rồi mà tệp dài vẫn phải chờ", () => {
  show("submitted", true, FILE);
  act(() => vi.advanceTimersByTime(GPU_LABEL_DELAY_MS));
  expect(screen.queryByText(/đọc tệp/)).not.toBeNull();
  expect(label()).toBeNull();
});

it("ảnh không phải là tệp phải đọc", () => {
  show("submitted", true, IMAGE);
  act(() => vi.advanceTimersByTime(GPU_LABEL_DELAY_MS));
  expect(label()).not.toBeNull();
});
