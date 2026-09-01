// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import ChatMessages from "@/components/chat/chat-messages";
import { ToastProvider } from "@/components/ui/toast";
import { SEARCH_LABEL_DELAY_MS } from "@/lib/typing-indicator";

/**
 * Nhãn "Đang tìm kiếm trên web" chỉ hiện sau khi đã chờ quá ngưỡng.
 *
 * Phần quyết định nằm ở hàm thuần (`shouldShowSearchingLabel`) và đã có test
 * riêng. Bài ở đây kiểm thứ hàm thuần không kiểm được: cái hẹn giờ trong
 * component có thật sự chạy không, và chữ có thật sự hiện ra màn hình không.
 */
// jsdom không cài sẵn ResizeObserver, mà cây component này có phần đo chiều
// cao dùng tới nó. Bản giả rỗng là đủ: bài test không kiểm gì về kích thước.
class ResizeObserverGia {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverGia as never;

// jsdom cũng không cài `scrollIntoView`. Danh sách tin nhắn gọi nó để tự kéo
// xuống đáy; ở đây không có gì để cuộn nên một hàm rỗng là đủ.
Element.prototype.scrollIntoView ??= function () {};

const tinNguoiDung = [
  { id: "u1", role: "user" as const, parts: [{ type: "text" as const, text: "giá vàng?" }] },
];

function dung(canSearch: boolean) {
  return render(
    <ToastProvider>
      <ChatMessages
        messages={tinNguoiDung as never}
        isLoading
        chatInputComponent={null}
        onRegenerate={() => {}}
        onEdit={() => {}}
        feedback={{}}
        onFeedback={() => {}}
        canSearch={canSearch}
      />
    </ToastProvider>
  );
}

beforeEach(() => {
  // Chỉ giả setTimeout và Date, không giả những thứ khác: React cần phần còn
  // lại của môi trường chạy thật.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe("nhãn đang tìm kiếm", () => {
  it("chưa hiện khi mới chờ 1,5 giây", () => {
    // 1486ms là số đo thật của một câu KHÔNG cần tra cứu. Bài test phải nhích
    // đồng hồ tới đó rồi mới hỏi — bản đầu hỏi ngay khi vừa dựng, nên nó xanh
    // kể cả khi ngưỡng bị đặt về 0. Phép phá lộ ra điều đó.
    dung(true);

    act(() => {
      vi.advanceTimersByTime(1486);
    });

    expect(screen.queryByText("Đang tìm kiếm trên web")).toBeNull();
  });

  it("hiện sau khi quá ngưỡng chờ", () => {
    dung(true);

    act(() => {
      vi.advanceTimersByTime(SEARCH_LABEL_DELAY_MS + 100);
    });

    expect(screen.getByText("Đang tìm kiếm trên web")).toBeTruthy();
  });

  it("KHÔNG hiện với bậc không tra cứu được, dù chờ bao lâu", () => {
    dung(false);

    act(() => {
      vi.advanceTimersByTime(SEARCH_LABEL_DELAY_MS * 4);
    });

    expect(screen.queryByText("Đang tìm kiếm trên web")).toBeNull();
  });

  it("ba dấu chấm vẫn còn nguyên khi nhãn hiện", () => {
    // Dấu chấm nói "vẫn đang chạy", chữ nói "vì sao lâu". Bỏ dấu chấm đi thì
    // một dòng chữ đứng im lại giống app treo hơn.
    const { container } = dung(true);

    act(() => {
      vi.advanceTimersByTime(SEARCH_LABEL_DELAY_MS + 100);
    });

    expect(container.querySelectorAll(".typing-dot")).toHaveLength(3);
  });
});
