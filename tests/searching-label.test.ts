import { describe, expect, it } from "vitest";
import { shouldShowSearchingLabel } from "@/lib/typing-indicator";

/**
 * Nhãn "Đang tìm kiếm trên web".
 *
 * BẢN ĐẦU ĐOÁN THEO THỜI GIAN và nó sai trong thực tế: chủ dự án hỏi "viết
 * quicksort bằng C++" và thấy nhãn hiện, dù database chứng minh lượt đó KHÔNG
 * hề tra cứu (cột sources rỗng). Lý do: model nghĩ lâu trước khi viết, mà thời
 * gian nghĩ và thời gian tìm thì trộn vào nhau — đo được quicksort 1785ms
 * không tìm, closure JS 3257ms có tìm. Một con số không tách nổi hai thứ đó.
 *
 * Nay server QUYẾT ĐỊNH có tra cứu hay không TRƯỚC khi gọi model, rồi báo
 * xuống trong metadata của phần mở đầu luồng. Nhãn dựa trên điều đã biết,
 * không còn đoán.
 */
describe("shouldShowSearchingLabel", () => {
  it("hiện khi server báo lượt này có tra cứu", () => {
    expect(shouldShowSearchingLabel({ showingDots: true, serverSaysSearching: true })).toBe(true);
  });

  it("KHÔNG hiện khi server báo không tra cứu", () => {
    // Đây là ca đã sai ở bản đầu: câu hỏi lập trình, model nghĩ lâu, nhãn hiện.
    expect(shouldShowSearchingLabel({ showingDots: true, serverSaysSearching: false })).toBe(false);
  });

  it("KHÔNG hiện khi chữ đã bắt đầu chạy", () => {
    expect(shouldShowSearchingLabel({ showingDots: false, serverSaysSearching: true })).toBe(false);
  });

  it("KHÔNG hiện khi chưa có tin gì từ server", () => {
    // Metadata chưa về thì chưa biết gì — im lặng, đừng đoán.
    expect(shouldShowSearchingLabel({ showingDots: true, serverSaysSearching: undefined })).toBe(
      false
    );
  });
});
