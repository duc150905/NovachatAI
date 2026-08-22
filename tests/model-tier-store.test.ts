import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

/**
 * Test kho module-level của src/hooks/use-model-tier.ts, KHÔNG phải hook React
 * (useModelTier) — dự án chạy Vitest với environment: "node", không có jsdom
 * để render component. getModelTier/setModelTier/subscribeModelTier là các hàm
 * thường, gọi được thẳng trong Node.
 *
 * Kho là biến MODULE-LEVEL (currentTier, hydrated) nên phải reset module giữa
 * các test bằng vi.resetModules() + import động — nếu không, `hydrated = true`
 * còn sót từ test trước sẽ khiến getModelTier() bỏ qua localStorage giả của
 * test sau.
 */

function createFakeLocalStorage(): Storage {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? (store.get(key) as string) : null),
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
    key: () => null,
    get length() {
      return store.size;
    },
  } as Storage;
}

beforeEach(() => {
  vi.resetModules();
  (globalThis as { localStorage?: Storage }).localStorage = createFakeLocalStorage();
});

afterEach(() => {
  delete (globalThis as { localStorage?: Storage }).localStorage;
});

describe("getModelTier", () => {
  it("đọc đúng giá trị hợp lệ đã lưu trong localStorage", async () => {
    const { MODEL_TIER_STORAGE_KEY, getModelTier } = await import("@/hooks/use-model-tier");
    localStorage.setItem(MODEL_TIER_STORAGE_KEY, "smart");
    expect(getModelTier()).toBe("smart");
  });

  it("giá trị lạ trong localStorage rơi về DEFAULT_TIER, không được tin", async () => {
    const { MODEL_TIER_STORAGE_KEY, getModelTier } = await import("@/hooks/use-model-tier");
    localStorage.setItem(MODEL_TIER_STORAGE_KEY, "pro");
    expect(getModelTier()).toBe("fast");
  });

  it("chưa lưu gì cũng rơi về DEFAULT_TIER", async () => {
    const { getModelTier } = await import("@/hooks/use-model-tier");
    expect(getModelTier()).toBe("fast");
  });
});

describe("setModelTier", () => {
  it("ghi rồi đọc lại đúng giá trị mới, và lưu xuống localStorage", async () => {
    const { MODEL_TIER_STORAGE_KEY, getModelTier, setModelTier } = await import(
      "@/hooks/use-model-tier"
    );
    setModelTier("smart");
    expect(getModelTier()).toBe("smart");
    expect(localStorage.getItem(MODEL_TIER_STORAGE_KEY)).toBe("smart");
  });
});

describe("subscribeModelTier", () => {
  it("báo cho subscriber đúng một lần khi giá trị đổi", async () => {
    const { setModelTier, subscribeModelTier } = await import("@/hooks/use-model-tier");
    const listener = vi.fn();
    subscribeModelTier(listener);

    setModelTier("smart");

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("không báo gì khi đặt lại đúng giá trị đang có", async () => {
    const { setModelTier, subscribeModelTier } = await import("@/hooks/use-model-tier");
    const listener = vi.fn();
    subscribeModelTier(listener);

    // fast đã là DEFAULT_TIER, tức giá trị hiện có ngay từ đầu.
    setModelTier("fast");

    expect(listener).not.toHaveBeenCalled();
  });

  it("huỷ đăng ký xong thì không nhận thông báo nữa", async () => {
    const { setModelTier, subscribeModelTier } = await import("@/hooks/use-model-tier");
    const listener = vi.fn();
    const unsubscribe = subscribeModelTier(listener);

    unsubscribe();
    setModelTier("smart");

    expect(listener).not.toHaveBeenCalled();
  });
});
