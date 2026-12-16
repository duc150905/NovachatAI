// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import ChatInput from "@/components/chat/chat-input";
import { ToastProvider } from "@/components/ui/toast";

/**
 * Bài test dựng component THẬT — tệp đầu tiên của dự án làm việc này.
 *
 * Lý do nó tồn tại: hai lỗi của vụ "đính kèm tệp rồi gõ Enter không gửi được"
 * đều lọt qua toàn bộ 508 bài test cũ, và không phải vì ai lười. Lỗi thứ nhất
 * nằm ở chỗ MỘT trong hai nơi không dùng biểu thức chung — một bài test cho
 * hàm thuần sẽ xanh cả trước lẫn sau khi sửa. Lỗi thứ hai là chuyện con trỏ
 * nằm ở đâu sau khi chọn tệp. Cả hai chỉ hiện ra khi có ai đó bấm phím thật.
 *
 * GIỚI HẠN phải nói rõ: jsdom KHÔNG dựng lại được hộp chọn tệp của hệ điều
 * hành, nên nó không tái hiện được nguyên nhân gốc (trình duyệt trả con trỏ về
 * nút kẹp giấy sau khi hộp thoại đóng). Thứ nó canh được là HỢP ĐỒNG của bản
 * sửa: thêm tệp xong thì con trỏ phải nằm trong ô nhập. Ai gỡ lệnh `focus()`
 * đi là test đỏ ngay — và đó đúng là thứ cần canh.
 */

const anh = () => new File(["x"], "anh.png", { type: "image/png" });

function dung(props: Partial<React.ComponentProps<typeof ChatInput>> = {}) {
  const handleSubmit = vi.fn((e: React.FormEvent<HTMLFormElement>) => e.preventDefault());
  const onFilesSelect = vi.fn();

  const view = render(
    <ToastProvider>
      <ChatInput
        input=""
        onInputChange={() => {}}
        handleSubmit={handleSubmit}
        isLoading={false}
        stop={() => {}}
        pendingFiles={[]}
        onFilesSelect={onFilesSelect}
        onRemoveFile={() => {}}
        tier="fast"
        onTierChange={() => {}}
        {...props}
      />
    </ToastProvider>
  );

  const oNhap = screen.getByRole("textbox") as HTMLTextAreaElement;
  const oChonTep = view.container.querySelector('input[type="file"]') as HTMLInputElement;
  return { handleSubmit, onFilesSelect, oNhap, oChonTep };
}

afterEach(() => {
  cleanup();
});

describe("phím Enter trong ô soạn tin", () => {
  it("gửi được khi CHỈ có tệp đính kèm, không gõ chữ nào", async () => {
    // Đây là lỗi người dùng báo: đính kèm ảnh/PDF/Word rồi gõ Enter thì không
    // có gì xảy ra, trong khi bấm nút gửi thì được.
    const { handleSubmit, oNhap } = dung({ pendingFiles: [anh()] });

    oNhap.focus();
    fireEvent.keyDown(oNhap, { key: "Enter" });

    expect(handleSubmit).toHaveBeenCalledTimes(1);
  });

  it("vẫn gửi được khi chỉ có chữ, không có tệp", async () => {
    const { handleSubmit, oNhap } = dung({ input: "xin chào" });

    fireEvent.keyDown(oNhap, { key: "Enter" });

    expect(handleSubmit).toHaveBeenCalledTimes(1);
  });

  it("KHÔNG gửi khi ô nhập trống và cũng không có tệp", async () => {
    const { handleSubmit, oNhap } = dung();

    fireEvent.keyDown(oNhap, { key: "Enter" });

    expect(handleSubmit).not.toHaveBeenCalled();
  });

  it("Shift+Enter xuống dòng chứ không gửi", async () => {
    const { handleSubmit, oNhap } = dung({ input: "dòng một" });

    fireEvent.keyDown(oNhap, { key: "Enter", shiftKey: true });

    expect(handleSubmit).not.toHaveBeenCalled();
  });

  it("KHÔNG gửi trong lúc tệp đang được nạp lên", async () => {
    // Gửi lúc này là gửi một tin nhắn trỏ tới tệp chưa tồn tại.
    const { handleSubmit, oNhap } = dung({ input: "gửi đi", isUploading: true });

    fireEvent.keyDown(oNhap, { key: "Enter" });

    expect(handleSubmit).not.toHaveBeenCalled();
  });
});

describe("con trỏ sau khi đính kèm tệp", () => {
  it("nằm trong ô nhập, để gõ Enter là gửi được ngay", async () => {
    // Trong trình duyệt thật, chọn xong tệp thì con trỏ nằm ở NÚT kẹp giấy,
    // nên Enter bấm lại chính nút đó thay vì gửi. jsdom không dựng lại được
    // hộp thoại hệ điều hành, nhưng nó canh được hợp đồng của bản sửa.
    const { oNhap, oChonTep, onFilesSelect } = dung();

    expect(document.activeElement).not.toBe(oNhap);
    fireEvent.change(oChonTep, { target: { files: [anh()] } });

    expect(onFilesSelect).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(oNhap);
  });
});

describe("tin nhắn quá dài", () => {
  it("không gửi, báo lý do; đúng mức tối đa thì vẫn gửi", () => {
    const dai = dung({ input: "a".repeat(20_001) });
    fireEvent.submit(dai.oNhap.closest("form")!);
    expect(dai.handleSubmit).not.toHaveBeenCalled();
    expect(screen.getByText(/tối đa 20\.000/)).toBeTruthy();
    cleanup();

    const vua = dung({ input: "a".repeat(20_000) });
    fireEvent.submit(vua.oNhap.closest("form")!);
    expect(vua.handleSubmit).toHaveBeenCalledTimes(1);
  });
});
