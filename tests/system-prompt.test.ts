import { describe, it, expect } from "vitest";
import {
  BASE_SYSTEM_PROMPT,
  MAX_CUSTOM_INSTRUCTIONS_LENGTH,
  buildSystemPrompt,
  normalizeCustomInstructions,
} from "@/lib/system-prompt";

describe("normalizeCustomInstructions", () => {
  it("cắt khoảng trắng thừa", () => {
    expect(normalizeCustomInstructions("  trả lời ngắn gọn  ")).toBe("trả lời ngắn gọn");
  });

  /**
   * Chuỗi rỗng và "chưa đặt gì" phải là CÙNG một giá trị, không phải hai. Để
   * tồn tại một lời dặn rỗng nghĩa là mọi chỗ đọc nó đều phải nhớ kiểm hai
   * trường hợp thay vì một.
   */
  it("chuỗi rỗng hoặc toàn khoảng trắng đều thành null", () => {
    expect(normalizeCustomInstructions("")).toBeNull();
    expect(normalizeCustomInstructions("   \n\t  ")).toBeNull();
    expect(normalizeCustomInstructions(null)).toBeNull();
    expect(normalizeCustomInstructions(undefined)).toBeNull();
  });

  /**
   * Trần độ dài là chuyện bảo mật nhẹ chứ không phải thẩm mỹ: lời dặn này đi
   * vào system prompt ở MỌI lượt chat, nên một chuỗi vài trăm KB là một cách
   * đốt hạn mức token rất rẻ tiền.
   */
  it("cắt về đúng trần", () => {
    const long = "a".repeat(MAX_CUSTOM_INSTRUCTIONS_LENGTH + 500);
    expect(normalizeCustomInstructions(long)).toHaveLength(MAX_CUSTOM_INSTRUCTIONS_LENGTH);
  });
});

describe("buildSystemPrompt", () => {
  it("không có lời dặn riêng thì trả về đúng prompt gốc, không thêm gì", () => {
    expect(buildSystemPrompt(null)).toBe(BASE_SYSTEM_PROMPT);
    expect(buildSystemPrompt("")).toBe(BASE_SYSTEM_PROMPT);
    expect(buildSystemPrompt("   ")).toBe(BASE_SYSTEM_PROMPT);
  });

  it("giữ nguyên prompt gốc khi có thêm lời dặn riêng", () => {
    const prompt = buildSystemPrompt("Luôn trả lời bằng tiếng Anh.");
    expect(prompt).toContain(BASE_SYSTEM_PROMPT);
    expect(prompt).toContain("Luôn trả lời bằng tiếng Anh.");
  });

  /**
   * Lời dặn của người dùng phải nằm CUỐI CÙNG.
   *
   * Đây là cách chặn prompt injection rẻ và chắc nhất: không có gì đứng sau thì
   * không có gì để "thoát ra" mà chiếm. Nếu đặt nó ở giữa, một người gõ vào ô
   * đó vài dòng trông giống phần kết của system prompt có thể khiến model coi
   * phần thật phía sau là lời của người dùng.
   */
  it("đặt lời dặn riêng ở cuối cùng, không có gì đứng sau", () => {
    const marker = "ĐÂY-LÀ-DÒNG-CUỐI";
    const prompt = buildSystemPrompt(marker);
    expect(prompt.trimEnd().endsWith(marker)).toBe(true);
  });

  it("áp trần độ dài kể cả khi chuỗi chưa qua normalize", () => {
    const long = "b".repeat(MAX_CUSTOM_INSTRUCTIONS_LENGTH + 500);
    const prompt = buildSystemPrompt(long);
    expect(prompt).not.toContain("b".repeat(MAX_CUSTOM_INSTRUCTIONS_LENGTH + 1));
  });

  /**
   * Prompt gốc dạy model dùng LaTeX cho công thức. Mất dòng đó thì cả ba đầu ra
   * (màn hình, PDF, Word) đều hỏng cùng lúc theo cách rất khó truy ngược.
   */
  it("prompt gốc vẫn giữ phần hướng dẫn LaTeX", () => {
    expect(BASE_SYSTEM_PROMPT).toContain("LaTeX");
    expect(BASE_SYSTEM_PROMPT).toContain("$$");
  });

  /**
   * Hai bài dưới đây CHỈ canh việc xoá nhầm, không canh được hành vi của model
   * — không unit test nào làm được điều đó. Chúng tồn tại vì cả hai dòng này
   * đều ra đời từ việc dùng thật, và cả hai đều trông như chữ thừa với người
   * đọc code sau này.
   */
  it("prompt gốc cấm chào lại từ tin nhắn thứ hai", () => {
    expect(BASE_SYSTEM_PROMPT).toContain("ĐẦU TIÊN");
    expect(BASE_SYSTEM_PROMPT).toContain("Chào bạn");
  });

  /**
   * "Tôi là sinh viên năm 3 CNTT" và "hãy trả lời ngắn gọn" là HAI LOẠI khác
   * nhau. Bản ghép đầu tiên gộp chung, và model mở đầu mọi câu trả lời bằng
   * "với tư cách là sinh viên năm 3 ngành CNTT...".
   */
  it("phân biệt thông tin về người dùng với yêu cầu về cách trả lời", () => {
    const prompt = buildSystemPrompt("Tôi là sinh viên năm 3 CNTT.");
    expect(prompt).toContain("BỐI CẢNH NỀN");
    expect(prompt).toContain("với tư cách là");
    // Và lời dặn vẫn phải nằm cuối cùng — luật cũ không được phá.
    expect(prompt.trimEnd().endsWith("Tôi là sinh viên năm 3 CNTT.")).toBe(true);
  });

});

describe("lời dặn về tìm kiếm web", () => {
  it("KHÔNG nhắc gì tới tìm kiếm khi model không có tool", () => {
    // Bậc Nhanh không được gắn tool. Dặn nó về một công cụ nó không có là mời
    // model bịa ra rằng nó đã tra cứu.
    const prompt = buildSystemPrompt(null, { canSearch: false });

    expect(prompt).not.toMatch(/tìm kiếm|tra cứu/i);
  });

  it("dặn chỉ tra cứu khi câu hỏi cần thông tin thay đổi theo thời gian", () => {
    const prompt = buildSystemPrompt(null, { canSearch: true });

    expect(prompt).toMatch(/tra cứu/i);
    expect(prompt).toMatch(/giá|tin tức/i);
  });

  it("nêu rõ những thứ KHÔNG được tra cứu", () => {
    // Đo ngày 01/09/2026: hỏi "Closure trong JavaScript là gì" thì model chạy
    // tìm kiếm và lấy về 5 nguồn — kiến thức nó biết thừa, tra cứu chỉ làm
    // chậm câu trả lời và tốn hạn mức.
    const prompt = buildSystemPrompt(null, { canSearch: true });

    expect(prompt).toMatch(/lập trình|thuật toán/i);
  });

  it("vẫn ghép được lời dặn riêng của người dùng", () => {
    const prompt = buildSystemPrompt("Trả lời ngắn gọn.", { canSearch: true });

    expect(prompt).toContain("Trả lời ngắn gọn.");
    expect(prompt).toMatch(/tra cứu/i);
  });

  it("gọi không kèm tuỳ chọn thì giữ nguyên hành vi cũ", () => {
    // Có chỗ gọi khác trong dự án; đổi chữ ký mà làm hỏng chúng thì không đáng.
    expect(buildSystemPrompt(null)).toBe(BASE_SYSTEM_PROMPT);
  });
});
