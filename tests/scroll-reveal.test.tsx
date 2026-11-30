// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ScrollReveal from "@/components/landing/scroll-reveal";
import styles from "@/components/ui/tech-surface.module.css";

/*
 * Hiệu ứng hiện dần trên trang giới thiệu ẨN nội dung cho tới khi nó cuộn vào
 * màn hình. Thứ phải giữ là: không bao giờ ẩn thứ người xem đang nhìn, không
 * ẩn gì khi bật "giảm chuyển động", và cái đã ẩn thì phải hiện lại khi cuộn
 * tới. Hỏng một trong ba là người xem thấy một mảng trống — CSS và build không
 * hề báo.
 *
 * jsdom không có layout: vị trí được giả bằng cách ghi đè getBoundingClientRect,
 * IntersectionObserver được thay bằng bản giả gọi tay.
 */

let reducedMotion = false;
let fire: (target: Element, isIntersecting: boolean) => void;
let observed: Element[] = [];

beforeEach(() => {
  reducedMotion = false;
  observed = [];
  vi.stubGlobal("matchMedia", () => ({ matches: reducedMotion }));
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: (entries: Partial<IntersectionObserverEntry>[]) => void) {
        fire = (target, isIntersecting) => callback([{ target, isIntersecting }]);
      }
      observe(el: Element) {
        observed.push(el);
      }
      unobserve() {}
      disconnect() {}
    }
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.reveal;
  document.body.innerHTML = "";
});

/** Một phần tử `.reveal` nằm ở `top` px tính từ đỉnh màn hình (cao 768px trong jsdom). */
function placeReveal(top: number): HTMLElement {
  const el = document.createElement("div");
  el.className = styles.reveal;
  el.getBoundingClientRect = () => ({ top }) as DOMRect;
  document.body.appendChild(el);
  return el;
}

describe("landing scroll reveal", () => {
  it("marks what is already on screen as revealed before it turns hiding on", () => {
    const visible = placeReveal(100);
    const below = placeReveal(5000);
    render(<ScrollReveal />);

    expect(document.documentElement.dataset.reveal).toBe("on");
    expect(visible.hasAttribute("data-revealed")).toBe(true);
    expect(below.hasAttribute("data-revealed")).toBe(false);
    expect(observed).toEqual([below]);
  });

  it("reveals an element once it scrolls into view", () => {
    const below = placeReveal(5000);
    render(<ScrollReveal />);
    act(() => fire(below, false));
    expect(below.hasAttribute("data-revealed")).toBe(false);
    act(() => fire(below, true));
    expect(below.hasAttribute("data-revealed")).toBe(true);
  });

  it("hides nothing when reduced motion is on", () => {
    reducedMotion = true;
    placeReveal(5000);
    render(<ScrollReveal />);
    expect(document.documentElement.dataset.reveal).toBeUndefined();
  });

  it("turns hiding off again when the page unmounts", () => {
    placeReveal(5000);
    const { unmount } = render(<ScrollReveal />);
    unmount();
    expect(document.documentElement.dataset.reveal).toBeUndefined();
  });
});
