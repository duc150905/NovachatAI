import { describe, expect, it } from "vitest";
import { needsWebSearch } from "@/lib/needs-web-search";

/**
 * Câu hỏi này có cần thông tin thay đổi theo thời gian không.
 *
 * Đây là một PHÉP ĐOÁN THEO TỪ NGỮ, và nó đứng ở chỗ quan trọng: kết quả quyết
 * định dùng model nào. Đoán "cần" thì lượt đó ăn vào hạn mức 20 lượt/ngày của
 * gemini-2.5-flash; đoán "không cần" thì câu hỏi đi tới model mới hơn nhưng
 * KHÔNG tra cứu được, và người dùng nhận một câu trả lời cũ mà không biết.
 *
 * Vì cái giá lệch nhau như vậy nên hàm này CỐ Ý rộng tay: nghi ngờ thì trả
 * true. Mất một lượt trong hạn mức nhẹ hơn nhiều so với trả lời sai về giá
 * vàng hôm nay.
 */
describe("needsWebSearch", () => {
  const can = [
    "Giá vàng SJC hôm nay bao nhiêu?",
    "Tin tức mới nhất về Việt Nam",
    "Thời tiết Hà Nội ngày mai thế nào",
    "Tỉ giá USD hiện tại",
    "Phiên bản Next.js mới nhất là gì",
    "Kết quả trận Việt Nam tối qua",
    "Bây giờ là mấy giờ ở Nhật",
    "Ai đang là tổng thống Mỹ",
    "What is the latest version of React?",
    "Cổ phiếu VNM hôm nay tăng hay giảm",
  ];

  const khongCan = [
    "Viết thuật toán quicksort bằng C++",
    "Closure trong JavaScript là gì?",
    "Giải thích con trỏ trong C",
    "Dịch câu này sang tiếng Anh: con mèo",
    "Viết hàm đảo ngược chuỗi trong Python",
    "Định lý Pythagore phát biểu thế nào",
    "Tóm tắt đoạn văn tôi vừa dán",
    "Sửa lỗi ngữ pháp câu này giúp tôi",
  ];

  for (const cau of can) {
    it(`CẦN tra cứu: "${cau}"`, () => {
      expect(needsWebSearch(cau)).toBe(true);
    });
  }

  for (const cau of khongCan) {
    it(`KHÔNG cần: "${cau}"`, () => {
      expect(needsWebSearch(cau)).toBe(false);
    });
  }

  it('không dính bẫy "giá trị" — từ đó không phải hỏi về giá cả', () => {
    // Khớp chuỗi con thô sẽ thấy "giá" trong "giá trị", "đánh giá", "giá sử".
    expect(needsWebSearch("Giá trị trả về của hàm map là gì?")).toBe(false);
    expect(needsWebSearch("Đánh giá độ phức tạp của thuật toán này")).toBe(false);
  });

  it("chuỗi rỗng thì không cần", () => {
    expect(needsWebSearch("")).toBe(false);
    expect(needsWebSearch("   ")).toBe(false);
  });

  it("không phân biệt hoa thường và dấu câu", () => {
    expect(needsWebSearch("GIÁ VÀNG HÔM NAY?!")).toBe(true);
  });
});
