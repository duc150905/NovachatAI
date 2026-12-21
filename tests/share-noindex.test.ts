import { describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));

import robots from "@/app/robots";
import { metadata } from "@/app/share/[shareId]/page";

/**
 * Hai nửa của cùng một lời hứa: đoạn chat được chia sẻ không lên kết quả tìm kiếm.
 * Bot chỉ đọc được `noindex` khi nó được phép tải trang, nên chặn `/share` trong
 * robots.txt làm thẻ đó mất tác dụng.
 */
describe("trang chia sẻ không bị lập chỉ mục", () => {
  it("khai noindex", () => {
    expect(metadata.robots).toMatchObject({ index: false });
  });

  it("robots.txt để bot tải được trang mà đọc thẻ noindex", () => {
    const rules = [robots().rules].flat();
    const blocked = rules.flatMap((rule) => [rule.disallow ?? []].flat());

    expect(blocked.filter((path) => "/share/abc".startsWith(path))).toEqual([]);
    // Bỏ chặn nhầm cả danh sách thì cũng phải đỏ.
    expect(blocked).toContain("/chat");
  });
});
