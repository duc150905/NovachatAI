// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import ChatMessages from "@/components/chat/chat-messages";
import { ToastProvider } from "@/components/ui/toast";

/**
 * Nhãn "Đang đọc kết quả tìm kiếm trên web" đi theo tín hiệu của server, không đoán.
 *
 * Phần quyết định là hàm thuần (`shouldShowSearchingLabel`) và đã có test
 * riêng. Bài ở đây kiểm thứ hàm thuần không kiểm được: component có đọc đúng
 * chỗ trong metadata không, và chữ có thật sự hiện ra màn hình không.
 *
 * Bản trước của tệp này dùng hẹn giờ giả để đo ngưỡng chờ. Cả cơ chế đó đã bị
 * bỏ: nó hiện nhãn cho mọi câu trả lời chậm, kể cả câu không hề tra cứu.
 */

// jsdom không cài sẵn hai thứ này, mà cây component có phần đo chiều cao và
// phần tự kéo xuống đáy dùng tới.
class ResizeObserverGia {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverGia as never;
Element.prototype.scrollIntoView ??= function () {};

afterEach(() => {
  cleanup();
});

/**
 * Một lượt đang chờ: tin của người dùng, rồi tin assistant RỖNG mà AI SDK tạo
 * ngay khi luồng mở — đúng hình dạng lúc ba dấu chấm đang hiện.
 */
function dung(searching: boolean | undefined, reading?: boolean, text = "") {
  const messages = [
    { id: "u1", role: "user", parts: [{ type: "text", text: "giá vàng hôm nay?" }] },
    {
      id: "a1",
      role: "assistant",
      parts: text ? [{ type: "text", text }] : [],
      ...(searching === undefined ? {} : { metadata: { searching, reading } }),
    },
  ];

  return render(
    <ToastProvider>
      <ChatMessages
        messages={messages as never}
        isLoading
        chatInputComponent={null}
        onRegenerate={() => {}}
        onEdit={() => {}}
        feedback={{}}
        onFeedback={() => {}}
      />
    </ToastProvider>
  );
}

describe("nhãn đang tìm kiếm", () => {
  it("hiện khi server báo lượt này có tra cứu", () => {
    dung(true);

    expect(screen.getByText("Đang đọc kết quả tìm kiếm trên web")).toBeTruthy();
  });

  it("KHÔNG hiện khi server báo không tra cứu", () => {
    // Ca đã sai ở bản trước: câu hỏi lập trình, model nghĩ lâu, nhãn vẫn hiện.
    dung(false);

    expect(screen.queryByText("Đang đọc kết quả tìm kiếm trên web")).toBeNull();
  });

  it("KHÔNG hiện khi metadata chưa về", () => {
    dung(undefined);

    expect(screen.queryByText("Đang đọc kết quả tìm kiếm trên web")).toBeNull();
  });

  it("ba dấu chấm vẫn còn nguyên khi nhãn hiện", () => {
    // Dấu chấm nói "vẫn đang chạy", chữ nói "vì sao lâu".
    const { container } = dung(true);

    expect(container.querySelectorAll(".typing-dot")).toHaveLength(3);
  });
});

describe("nhãn đang đọc tệp", () => {
  it("hiện khi server báo lượt này có tệp, tắt khi đã có chữ", () => {
    dung(false, true);
    expect(screen.getByText("Đang đọc tệp…")).toBeTruthy();
    cleanup();
    dung(false, true, "Câu trả lời");
    expect(screen.queryByText("Đang đọc tệp…")).toBeNull();
  });

  it("không có tệp thì không hiện; vừa tìm web vừa có tệp cũ thì chỉ hiện một nhãn", () => {
    dung(false, false);
    expect(screen.queryByText("Đang đọc tệp…")).toBeNull();
    cleanup();
    dung(true, true);
    expect(screen.getByText("Đang đọc kết quả tìm kiếm trên web")).toBeTruthy();
    expect(screen.queryByText("Đang đọc tệp…")).toBeNull();
  });
});
