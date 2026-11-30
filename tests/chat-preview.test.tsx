// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ChatPreview from "@/components/landing/chat-preview";

/*
 * Khung chat mẫu trên trang giới thiệu tự gõ câu trả lời khi cuộn tới.
 *
 * Thứ cần giữ không phải hiệu ứng mà là ĐƯỜNG LUI của nó: bản đầy đủ phải còn
 * nguyên khi không có hiệu ứng (giảm chuyển động, khung đã nằm trong màn hình),
 * và một khi đã xoá chữ để gõ thì phải gõ cho tới hết. Hỏng chỗ nào trong ba
 * chỗ đó, người xem thấy một câu trả lời trống hoặc cụt — trong khi mọi test
 * thuần và build vẫn xanh.
 *
 * IntersectionObserver và requestAnimationFrame được thay bằng bản giả; phần
 * còn lại là component thật.
 */

let reducedMotion = false;
let observe: (entry: Partial<IntersectionObserverEntry>) => void;
let observerCreated = false;

beforeEach(() => {
  vi.useFakeTimers();
  reducedMotion = false;
  observerCreated = false;
  vi.stubGlobal("matchMedia", () => ({ matches: reducedMotion }));
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: (entries: Partial<IntersectionObserverEntry>[]) => void) {
        observerCreated = true;
        observe = (entry) => callback([entry]);
      }
      observe() {}
      disconnect() {}
    }
  );
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => setTimeout(callback, 16));
  vi.stubGlobal("cancelAnimationFrame", (id: ReturnType<typeof setTimeout>) => clearTimeout(id));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const below = { top: 2000 } as DOMRectReadOnly;
const onScreen = { top: 300 } as DOMRectReadOnly;
const viewport = { height: 800 } as DOMRectReadOnly;

/** Chữ đang NHÌN THẤY được của câu trả lời: bỏ các mảnh giữ chỗ `invisible`. */
function visibleAnswer(container: HTMLElement): string {
  const answer = container.querySelector("[data-answer]")!;
  const clone = answer.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(".invisible").forEach((node) => node.remove());
  return clone.textContent ?? "";
}

describe("landing chat preview typing", () => {
  it("renders the whole answer and never starts when reduced motion is on", () => {
    reducedMotion = true;
    const { container } = render(<ChatPreview />);
    expect(observerCreated).toBe(false);
    expect(container.querySelector(".invisible")).toBeNull();
    expect(visibleAnswer(container)).toContain("nên mỗi lần gọi nó tăng lên");
  });

  it("keeps the full answer when the preview is already on screen", () => {
    const { container } = render(<ChatPreview />);
    act(() => observe({ isIntersecting: true, boundingClientRect: onScreen, rootBounds: viewport }));
    expect(container.querySelector(".invisible")).toBeNull();
  });

  it("clears the answer below the fold, then types it out to the end once scrolled into view", async () => {
    const { container } = render(<ChatPreview />);
    act(() => observe({ isIntersecting: false, boundingClientRect: below, rootBounds: viewport }));
    expect(visibleAnswer(container)).not.toContain("Closure");
    // Phần chưa gõ vẫn giữ chỗ, để khung không đổi chiều cao khi gõ.
    expect(container.textContent).toContain("nên mỗi lần gọi nó tăng lên");

    act(() => observe({ isIntersecting: true, boundingClientRect: onScreen, rootBounds: viewport }));
    await act(() => vi.advanceTimersByTimeAsync(16 * 10));
    const partial = visibleAnswer(container);
    expect(partial.length).toBeGreaterThan(0);
    expect(partial).not.toContain("tăng lên");

    await act(() => vi.runAllTimersAsync());
    expect(container.querySelector(".invisible")).toBeNull();
    expect(container.querySelector("[data-typing]")).toBeNull();
    expect(visibleAnswer(container)).toContain("nên mỗi lần gọi nó tăng lên");
  });
});
