import { describe, expect, it } from "vitest";
import type { UIMessage } from "ai";
import { truncateTarget } from "@/lib/truncate-target";

const list = (...ids: string[]) => ids.map((id) => ({ id, role: "user", parts: [] }) as UIMessage);

describe("truncateTarget", () => {
  it("gửi bình thường: không cắt gì", () => {
    expect(truncateTarget("submit-message", undefined, list("a", "b"))).toEqual({});
  });
  it("tạo lại: giữ tới tin cuối còn trong mảng", () => {
    expect(truncateTarget("regenerate-message", "c", list("a", "b"))).toEqual({ truncateAfterMessageId: "b" });
  });
  it("sửa tin ở giữa: giữ tới tin ngay trước", () => {
    expect(truncateTarget("submit-message", "c", list("a", "b", "c"))).toEqual({ truncateAfterMessageId: "b" });
  });
  it("sửa tin đầu tiên: bỏ từ chính tin đó", () => {
    expect(truncateTarget("submit-message", "a", list("a"))).toEqual({ truncateFromMessageId: "a" });
  });
  it("id không có trong mảng: không cắt gì", () => {
    expect(truncateTarget("submit-message", "x", list("a"))).toEqual({});
  });
});
