// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import MarkdownContent from "@/components/chat/markdown-content";

/** Ảnh trong markdown phải là link bấm được, không phải thẻ `<img>` tự tải. */

const show = (markdown: string) => render(<MarkdownContent>{markdown}</MarkdownContent>).container;

afterEach(cleanup);

describe("ảnh trong markdown", () => {
  it("hiện thành link có tên ảnh và tên trang, không tải ảnh", () => {
    const container = show("Đây nè ![con mèo](https://vi-du.com/meo.png?a=1)");

    expect(container.querySelector("img")).toBeNull();
    const link = container.querySelector("a");
    expect(link?.getAttribute("href")).toBe("https://vi-du.com/meo.png?a=1");
    expect(link?.textContent).toBe("Ảnh: con mèo (vi-du.com)");
  });

  it("ảnh viết kiểu tham chiếu cũng không tải", () => {
    const container = show("![con mèo][m]\n\n[m]: https://vi-du.com/meo.png");

    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("a")?.getAttribute("href")).toBe("https://vi-du.com/meo.png");
  });

  it("ảnh không có tên vẫn có chữ để bấm", () => {
    expect(show("![](https://vi-du.com/meo.png)").querySelector("a")?.textContent).toBe("Ảnh (vi-du.com)");
  });

  it("ảnh nằm trong link thì chỉ còn chữ, không lồng hai link", () => {
    const container = show("[![con mèo](https://vi-du.com/meo.png)](https://trang.com)");

    expect(container.querySelector("img")).toBeNull();
    const links = container.querySelectorAll("a");
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe("https://trang.com");
    expect(links[0].textContent).toBe("Ảnh: con mèo");
  });

  it("địa chỉ không an toàn thì chỉ còn chữ", () => {
    const container = show("![con mèo](javascript:alert(1))");

    expect(container.querySelector("img, a")).toBeNull();
    expect(container.textContent).toBe("Ảnh: con mèo");
  });

  it("thẻ HTML và lệnh chèn ảnh của LaTeX cũng không tạo ra ảnh", () => {
    const container = show(
      '<img src="https://vi-du.com/a.png">\n\n$\\includegraphics{https://vi-du.com/b.png}$'
    );

    expect(container.querySelector("img")).toBeNull();
  });
});
