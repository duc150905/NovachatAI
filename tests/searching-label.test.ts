import { describe, expect, it } from "vitest";
import {
  SEARCH_LABEL_DELAY_MS,
  shouldShowSearchingLabel,
} from "@/lib/typing-indicator";
import { MODEL_TIERS, tierCanSearch } from "@/lib/models";

/**
 * Nhãn "Đang tìm kiếm trên web".
 *
 * Luồng KHÔNG có phần nào báo "model bắt đầu tìm" — đo ngày 01/09/2026, các
 * loại phần phát ra chỉ gồm start, start-step, text-*, source, finish. Cái duy
 * nhất phân biệt được là ĐỘ DÀI khoảng im lặng trước chữ đầu tiên:
 *
 *     có tool, câu CẦN tra cứu        4245ms
 *     có tool, câu không cần tra cứu  1486ms
 *     không tool                       976ms
 *
 * Nên đây là một phép SUY ĐOÁN, không phải một tín hiệu. Ngưỡng đặt giữa hai
 * con số đó. Nhược điểm phải chấp nhận: một câu trả lời chậm bất thường mà
 * không tra cứu vẫn hiện nhãn này.
 */
describe("shouldShowSearchingLabel", () => {
  const co = (o: Partial<Parameters<typeof shouldShowSearchingLabel>[0]> = {}) =>
    shouldShowSearchingLabel({
      showingDots: true,
      canSearch: true,
      msWaited: SEARCH_LABEL_DELAY_MS,
      ...o,
    });

  it("hiện khi bậc tra cứu được và đã chờ quá ngưỡng", () => {
    expect(co()).toBe(true);
  });

  it("KHÔNG hiện khi chưa chờ đủ lâu", () => {
    // 1486ms là câu không cần tra cứu — dưới ngưỡng, không được hiện nhãn.
    expect(co({ msWaited: 1486 })).toBe(false);
  });

  it("KHÔNG hiện với bậc không có model tra cứu được", () => {
    // Bậc Nhanh toàn Flash-Lite họ Gemini 3, 0 hạn mức tìm kiếm. Hiện nhãn ở
    // đó là nói dối trắng trợn: không có lượt tìm nào xảy ra cả.
    expect(co({ canSearch: false })).toBe(false);
  });

  it("KHÔNG hiện khi chữ đã bắt đầu chạy", () => {
    // Hết dấu chấm nghĩa là đã có gì để đọc; lúc đó việc tìm kiếm (nếu có) đã
    // xong từ trước.
    expect(co({ showingDots: false })).toBe(false);
  });

  it("ngưỡng nằm giữa hai số đo thật", () => {
    expect(SEARCH_LABEL_DELAY_MS).toBeGreaterThan(1486);
    expect(SEARCH_LABEL_DELAY_MS).toBeLessThan(4245);
  });
});

describe("tierCanSearch", () => {
  it("bậc Thông minh tra cứu được", () => {
    expect(tierCanSearch("smart")).toBe(true);
  });

  it("bậc Nhanh thì không", () => {
    expect(tierCanSearch("fast")).toBe(false);
  });

  it("đọc từ chính MODEL_TIERS chứ không gõ tay tên bậc", () => {
    // Thêm cờ cho một model bậc Nhanh mà quên sửa hàm này thì nhãn sẽ im lặng
    // sai. Bài test này neo hàm vào dữ liệu thật.
    const nhanhCoCo = MODEL_TIERS.fast.chain.some((link) => link.supportsSearch);
    expect(tierCanSearch("fast")).toBe(nhanhCoCo);
  });
});
