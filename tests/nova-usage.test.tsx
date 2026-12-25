// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";

/** Thanh mức sử dụng Nova, và chỗ nó nằm trong bảng chọn model. */

const getNovaUsage = vi.hoisted(() => vi.fn());
vi.mock("@/app/chat/nova-usage-actions", () => ({ getNovaUsage }));

import ModelPicker from "@/components/chat/model-picker";
import NovaUsageBar from "@/components/nova-usage-bar";

const reopensAt = new Date(2026, 11, 25, 15, 0).getTime();

beforeEach(() => {
  getNovaUsage.mockReset().mockResolvedValue({ remainingPercent: 72, reopensAt });
});
afterEach(cleanup);

describe("NovaUsageBar", () => {
  it("nói còn bao nhiêu và mấy giờ đầy lại", () => {
    render(<NovaUsageBar usage={{ remainingPercent: 72, reopensAt }} />);
    expect(screen.getByText(/còn 72%/)).toBeTruthy();
    expect(screen.getByText("Đầy lại 15:00")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("72");
  });

  // Máy chủ và trình duyệt khác múi giờ, vẽ giờ ở cả hai nơi là lỗi hydration.
  it("bản dựng ở máy chủ không có giờ", () => {
    const html = renderToString(<NovaUsageBar usage={{ remainingPercent: 72, reopensAt }} />);
    expect(html).toContain("72");
    expect(html).not.toMatch(/\d\d:\d\d/);
  });
});

describe("bảng chọn model", () => {
  const onChange = vi.fn();
  const open = () => {
    render(<ModelPicker value="fast" onChange={onChange} />);
    fireEvent.click(screen.getByTitle("Chọn mức chất lượng"));
  };

  it("chỉ hỏi khi mở ra, và hỏi lại mỗi lần mở", async () => {
    render(<ModelPicker value="fast" onChange={onChange} />);
    const button = screen.getByTitle("Chọn mức chất lượng");
    expect(getNovaUsage).not.toHaveBeenCalled();

    fireEvent.click(button);
    await screen.findByText(/còn 72%/);
    fireEvent.click(button);
    expect(getNovaUsage).toHaveBeenCalledTimes(1);

    getNovaUsage.mockResolvedValue({ remainingPercent: 40, reopensAt });
    fireEvent.click(button);
    await screen.findByText(/còn 40%/);
  });

  // Thanh nằm cuối bảng, dưới cả bốn mức, thì trông như tính chung cho cả Gemini.
  it("thanh hạn mức đứng đầu nhóm Nova, sau nhóm Gemini", async () => {
    open();
    await screen.findByText(/còn 72%/);
    const order = [
      screen.getByText("Gemini: miễn phí, giới hạn theo lượt"),
      screen.getByText("Thông minh"),
      screen.getByRole("progressbar"),
      screen.getByText("Nova"),
      screen.getByText("Nova Code"),
    ];
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  // Ô nhập nằm giữa màn hình ở trang chào: điện thoại nhỏ không đủ chỗ phía trên.
  it.each([
    ["đủ chỗ phía trên thì mở lên", 700, "bottom-full"],
    ["không đủ thì mở xuống", 270, "top-full"],
  ])("%s", (_, top, side) => {
    window.innerHeight = 740;
    render(<ModelPicker value="fast" onChange={onChange} />);
    const button = screen.getByTitle("Chọn mức chất lượng");
    button.getBoundingClientRect = () => ({ top, bottom: top + 28 }) as DOMRect;
    fireEvent.click(button);
    expect(screen.getByRole("progressbar").closest(".absolute")?.className).toContain(side);
  });

  it("đọc hỏng thì ẩn thanh đi, vẫn chọn được model", async () => {
    getNovaUsage.mockRejectedValue(new Error("mất mạng"));
    open();
    await waitFor(() => expect(screen.queryByRole("progressbar")).toBeNull());
    fireEvent.click(screen.getByText("Nova"));
    expect(onChange).toHaveBeenCalledWith("local");
  });
});
