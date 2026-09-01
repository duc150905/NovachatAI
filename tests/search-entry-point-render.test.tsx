// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import SearchEntryPoint from "@/components/chat/search-entry-point";

/**
 * Khối gợi ý tìm kiếm phải được dựng TRONG shadow DOM.
 *
 * Vì sao đáng một bài test riêng: HTML của Google đi kèm thẻ `<style>` của chính
 * họ, và CSS chèn thẳng vào trang là TOÀN CỤC. Hôm nay app chưa dùng tên class
 * chung chung như `container` hay `chip` nên chưa đụng — nhưng đó là may, không
 * phải thiết kế. Google đổi đoạn HTML đó lúc nào không ai báo, và khi đụng thì
 * triệu chứng hiện ra ở một chỗ hoàn toàn không liên quan.
 *
 * Không có bài này thì ai đó "dọn dẹp" shadow DOM đi cho gọn cũng không có gì
 * đỏ, và cái bảo vệ duy nhất biến mất trong im lặng.
 */

const HTML = '<style>.container{display:flex}</style><div class="container">giá vàng hôm nay</div>';

function host(container: HTMLElement) {
  return container.querySelector("[data-google-search-suggestions]");
}

afterEach(() => {
  cleanup();
});

describe("khối gợi ý tìm kiếm", () => {
  it("đặt HTML vào shadow root", () => {
    const { container } = render(<SearchEntryPoint html={HTML} />);

    const shadow = host(container)?.shadowRoot;
    expect(shadow).not.toBeNull();
    expect(shadow?.innerHTML).toContain("giá vàng hôm nay");
    expect(shadow?.innerHTML).toContain("<style>");
  });

  it("KHÔNG rò nội dung ra document — style của Google phải bị nhốt lại", () => {
    const { container } = render(<SearchEntryPoint html={HTML} />);

    // Cả hai phép kiểm đều cần: innerHTML của host bắt việc chèn thẳng vào chỗ
    // đúng, còn textContent của document bắt việc chèn ra bất kỳ chỗ nào khác.
    expect(host(container)?.innerHTML).toBe("");
    expect(document.body.textContent).not.toContain("giá vàng hôm nay");
  });

  it("không có gì để hiện thì không dựng phần tử nào", () => {
    const { container } = render(<SearchEntryPoint html={null} />);

    expect(host(container)).toBeNull();
    expect(container.innerHTML).toBe("");
  });

  it("đổi html thì shadow root cập nhật theo", () => {
    const { container, rerender } = render(<SearchEntryPoint html={HTML} />);
    rerender(<SearchEntryPoint html="<div>vàng SJC</div>" />);

    const shadow = host(container)?.shadowRoot;
    expect(shadow?.innerHTML).toContain("vàng SJC");
    expect(shadow?.innerHTML).not.toContain("giá vàng hôm nay");
  });
});
