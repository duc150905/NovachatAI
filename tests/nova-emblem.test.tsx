// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NovaEmblem from "@/components/landing/nova-emblem";

// jsdom cannot allocate a GPU context. Keep the real component lifecycle and
// replace only the WebGL boundary with a canvas that has the same cleanup contract.
const { createScene, disposeScene } = vi.hoisted(() => ({
  createScene: vi.fn(),
  disposeScene: vi.fn(),
}));
vi.mock("@/components/landing/nova-emblem-scene", () => ({ createNovaEmblem: createScene }));

let eligible = false;
let onMediaChange: () => void;
let onIntersection: (entries: { isIntersecting: boolean }[]) => void;

beforeEach(() => {
  vi.useFakeTimers();
  eligible = false;
  vi.clearAllMocks();
  Object.defineProperty(document, "hidden", { configurable: true, value: false });
  vi.stubGlobal("matchMedia", () => ({
    get matches() { return eligible; },
    addEventListener: (_: string, callback: () => void) => { onMediaChange = callback; },
    removeEventListener: vi.fn(),
  }));
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: typeof onIntersection) { onIntersection = callback; }
    observe() {}
    disconnect() {}
  });
  vi.stubGlobal("requestIdleCallback", (callback: () => void) => setTimeout(callback, 0));
  vi.stubGlobal("cancelIdleCallback", (id: ReturnType<typeof setTimeout>) => clearTimeout(id));
  createScene.mockImplementation((host: HTMLElement) => {
    const canvas = document.createElement("canvas");
    host.appendChild(canvas);
    return () => {
      disposeScene();
      canvas.remove();
    };
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "hidden");
});

async function enterViewport() {
  await act(async () => {
    onIntersection([{ isIntersecting: true }]);
    await vi.runAllTimersAsync();
  });
}

describe("landing emblem GPU lifecycle", () => {
  it("keeps the SVG and does not initialize WebGL when motion/device preferences exclude it", async () => {
    const { container } = render(<NovaEmblem />);
    await enterViewport();
    expect(container.querySelector("svg")).not.toBeNull();
    expect(container.querySelector("canvas")).toBeNull();
    expect(createScene).not.toHaveBeenCalled();
  });

  it("removes the canvas and releases the scene immediately when motion preferences change", async () => {
    eligible = true;
    const { container } = render(<NovaEmblem />);
    await enterViewport();
    expect(container.querySelector("canvas")).not.toBeNull();
    act(() => { eligible = false; onMediaChange(); });
    expect(container.querySelector("canvas")).toBeNull();
    expect(container.querySelector("[data-ready]")).toBeNull();
    expect(disposeScene).toHaveBeenCalledOnce();
  });

  it("releases the scene offscreen and when unmounted", async () => {
    eligible = true;
    const { container, unmount } = render(<NovaEmblem />);
    await enterViewport();
    act(() => onIntersection([{ isIntersecting: false }]));
    expect(container.querySelector("canvas")).toBeNull();
    expect(disposeScene).toHaveBeenCalledTimes(1);
    await enterViewport();
    expect(container.querySelector("canvas")).not.toBeNull();
    unmount();
    expect(disposeScene).toHaveBeenCalledTimes(2);
  });

  it("releases the scene while the tab is hidden", async () => {
    eligible = true;
    const { container } = render(<NovaEmblem />);
    await enterViewport();
    act(() => {
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(container.querySelector("canvas")).toBeNull();
    expect(disposeScene).toHaveBeenCalledOnce();
  });

  it("cancels a pending idle load when the route unmounts", async () => {
    eligible = true;
    const { unmount } = render(<NovaEmblem />);
    act(() => onIntersection([{ isIntersecting: true }]));
    unmount();
    await act(() => vi.runAllTimersAsync());
    expect(createScene).not.toHaveBeenCalled();
  });
});
