import { describe, it, expect } from "vitest";
import {
  isPendingAssistantMessage,
  shouldShowTypingDots,
  type IndicatorMessage,
} from "@/lib/typing-indicator";

const user = (text: string): IndicatorMessage => ({
  role: "user",
  parts: [{ type: "text", text }],
});

const assistant = (text: string): IndicatorMessage => ({
  role: "assistant",
  parts: [{ type: "text", text }],
});

describe("shouldShowTypingDots", () => {
  it("không hiện gì khi không có lượt nào đang chạy", () => {
    expect(shouldShowTypingDots([user("chào"), assistant("chào bạn")], false)).toBe(false);
  });

  it("hiện ngay sau khi người dùng gửi, khi chưa có tin nhắn assistant nào", () => {
    expect(shouldShowTypingDots([user("chào")], true)).toBe(true);
  });

  it("hiện cả khi danh sách còn rỗng", () => {
    expect(shouldShowTypingDots([], true)).toBe(true);
  });

  /**
   * ĐÂY LÀ CA ĐÃ HỎNG TRÊN MÁY THẬT.
   *
   * AI SDK tạo tin nhắn assistant rỗng ngay khi luồng HTTP mở, trước khi model
   * sinh chữ nào. Điều kiện cũ nhìn vào `status`/`role` nên tắt dấu chấm ở đúng
   * khoảnh khắc này — màn hình không còn dấu chấm mà cũng chưa có chữ. Với dòng
   * Flash, khoảng chết đó dài gần 5 giây.
   */
  it("VẪN hiện khi tin nhắn assistant đã tồn tại nhưng còn rỗng", () => {
    expect(shouldShowTypingDots([user("chào"), assistant("")], true)).toBe(true);
  });

  it("tắt ngay khi có ký tự đầu tiên — không sớm hơn, không muộn hơn", () => {
    expect(shouldShowTypingDots([user("chào"), assistant("X")], true)).toBe(false);
  });

  // Tin nhắn assistant chỉ có phần không phải chữ (tệp đính kèm chẳng hạn) cũng
  // là "đã có gì để nhìn" — không giữ dấu chấm quay mãi trong ca đó.
  it("tắt khi tin nhắn assistant có nội dung không phải chữ", () => {
    const withFile: IndicatorMessage = {
      role: "assistant",
      parts: [{ type: "file" }],
    };
    expect(shouldShowTypingDots([user("chào"), withFile], true)).toBe(false);
  });

  // Chỉ tin nhắn CUỐI mới quyết định. Câu trả lời cũ đã có chữ không được làm
  // tắt dấu chấm của lượt mới đang chờ.
  it("chỉ nhìn tin nhắn cuối, không nhìn lịch sử", () => {
    const history = [user("câu 1"), assistant("trả lời 1"), user("câu 2")];
    expect(shouldShowTypingDots(history, true)).toBe(true);
  });

  it("một tin nhắn assistant rỗng ở giữa lịch sử không ảnh hưởng gì", () => {
    const history = [user("câu 1"), assistant(""), user("câu 2"), assistant("đang trả lời")];
    expect(shouldShowTypingDots(history, false)).toBe(false);
  });
});

describe("isPendingAssistantMessage", () => {
  // Ca đã hỏng trên máy thật: tin nhắn rỗng này VẪN được vẽ ra, nên màn hình có
  // một avatar trống ở trên và ba dấu chấm ở hàng dưới — hai khối cho cùng một
  // câu trả lời chưa tồn tại.
  it("tin nhắn assistant rỗng là chỗ trống, không được vẽ", () => {
    expect(isPendingAssistantMessage(assistant(""))).toBe(true);
  });

  it("có chữ rồi thì không còn là chỗ trống", () => {
    expect(isPendingAssistantMessage(assistant("X"))).toBe(false);
  });

  // Tin nhắn người dùng KHÔNG bao giờ bị bỏ qua, kể cả khi rỗng. Bỏ nhầm nó là
  // câu vừa gõ biến mất khỏi màn hình ngay lúc bấm gửi.
  it("tin nhắn người dùng không bao giờ là chỗ trống", () => {
    expect(isPendingAssistantMessage(user(""))).toBe(false);
    expect(isPendingAssistantMessage(user("chào"))).toBe(false);
  });

  it("tin nhắn assistant chỉ có tệp đính kèm cũng đã là nội dung", () => {
    expect(
      isPendingAssistantMessage({ role: "assistant", parts: [{ type: "file" }] })
    ).toBe(false);
  });
});
