import { describe, expect, it } from "vitest";
import { buildFeedbackMap, type FeedbackSourceMessage } from "@/lib/feedback-map";

const row = (over: Partial<FeedbackSourceMessage>): FeedbackSourceMessage => ({
  id: "m1",
  chatId: "c1",
  role: "assistant",
  content: "nội dung",
  createdAt: new Date(),
  ...over,
});

describe("buildFeedbackMap", () => {
  it("bỏ qua tin nhắn chưa được bấm", () => {
    const map = buildFeedbackMap([row({ id: "a", feedback: null }), row({ id: "b" })]);
    expect(map).toEqual({});
  });

  it("giữ thích và không thích, kèm lý do", () => {
    const map = buildFeedbackMap([
      row({ id: "a", feedback: "up" }),
      row({ id: "b", feedback: "down", feedbackReason: "Không đúng sự thật" }),
    ]);
    expect(map).toEqual({
      a: { value: "up", reason: null },
      b: { value: "down", reason: "Không đúng sự thật" },
    });
  });

  it("chuẩn hoá reason undefined thành null", () => {
    const map = buildFeedbackMap([row({ id: "a", feedback: "up", feedbackReason: undefined })]);
    expect(map.a.reason).toBeNull();
  });

  // Đây là lý do hàm này đáng test. Cột `feedback` trong DB là `text`; kiểu
  // TypeScript không phải ràng buộc lúc chạy, và một hàng cũ hoặc một lần ghi
  // vòng qua server action đều có thể để lại giá trị lạ. Bộ lọc này là thứ duy
  // nhất chặn nó chạm tới giao diện.
  it("loại giá trị lạ nằm sẵn trong DB thay vì đưa lên giao diện", () => {
    const map = buildFeedbackMap([
      row({ id: "a", feedback: "wat" as never }),
      row({ id: "b", feedback: "UP" as never }),
      row({ id: "c", feedback: "" as never }),
      row({ id: "d", feedback: "up" }),
    ]);
    expect(Object.keys(map)).toEqual(["d"]);
  });
});
