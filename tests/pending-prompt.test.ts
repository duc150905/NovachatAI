import { beforeEach, expect, it } from "vitest";
import { setPendingPrompt, takePendingPrompt } from "@/lib/pending-prompt";

// Test chạy ở môi trường node, không có sessionStorage của trình duyệt.
const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  });
});

it("đưa nguyên chữ sang đúng đoạn chat, và chỉ một lần", () => {
  const text = "ế".repeat(20_000);
  setPendingPrompt("chat-1", text);
  expect(takePendingPrompt("chat-2")).toBe("");
  expect(takePendingPrompt("chat-1")).toBe(text);
  expect(takePendingPrompt("chat-1")).toBe("");
});
