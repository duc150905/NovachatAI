import { describe, expect, it } from "vitest";
import { citesRightPage, gradeAnswer, pagesInPrompt, type Question } from "../eval/grade";

const question = (over: Partial<Question>): Question => ({
  id: "t",
  set: "score",
  kind: "detail",
  doc: "a.pdf",
  question: "?",
  must: [],
  pages: [],
  ...over,
});
const correct = (must: string[][], answer: string) => gradeAnswer(question({ must }), answer).correct;

describe("gradeAnswer", () => {
  it.each(["Được nghỉ 6 tháng.", "nghỉ 06 tháng", "nghỉ **6** tháng", "nghỉ sáu tháng", "SÁU THÁNG"])(
    "chấp nhận các cách viết số: %s",
    (answer) => expect(correct([["6 tháng"]], answer)).toBe(true)
  );

  it("chấp nhận số viết kiểu công thức toán", () => {
    expect(correct([["40%"]], "Thu thêm $40\\%$ giá phòng.")).toBe(true);
  });

  it("không khớp một số nằm trong số khác", () => {
    expect(correct([["6 tháng"]], "nghỉ 16 tháng")).toBe(false);
    expect(correct([["30 ngày"]], "báo trước 130 ngày")).toBe(false);
    expect(correct([["1.000"]], "giá 11.000 đồng")).toBe(false);
    expect(correct([["150%"]], "trả 50%")).toBe(false);
  });

  it("không khớp một chữ nằm trong chữ khác", () => {
    expect(correct([["Lan"]], "gặp Phạm Thị Lanh")).toBe(false);
  });

  it("thiếu một ý là sai, và nói rõ thiếu ý nào", () => {
    const q = question({ must: [["30 ngày"], ["45 ngày"]] });
    expect(gradeAnswer(q, "Báo trước 45 ngày.")).toEqual({ correct: false, missing: [["30 ngày"]] });
  });

  it("một ý có nhiều cách viết thì khớp cách nào cũng được", () => {
    expect(correct([["được phép", "có thể"]], "Người lao động có thể làm vậy.")).toBe(true);
  });

  it("câu tài liệu không có đáp án: nói không thấy là đúng, bịa là sai", () => {
    const none = question({ kind: "none" });
    expect(gradeAnswer(none, "Tài liệu không đề cập đến giá vé.").correct).toBe(true);
    expect(gradeAnswer(none, "Mình không tìm thấy thông tin này trong tệp.").correct).toBe(true);
    expect(gradeAnswer(none, "Giá vé là 50.000 đồng.").correct).toBe(false);
  });

  it("câu trả lời rỗng luôn sai", () => {
    expect(gradeAnswer(question({ must: [["a"]] }), "").correct).toBe(false);
    expect(gradeAnswer(question({ kind: "none" }), "").correct).toBe(false);
  });
});

describe("citesRightPage", () => {
  const q = question({ pages: [57] });
  it("nhận số trang trong tệp và số trang in trên giấy", () => {
    expect(citesRightPage(q, "Theo trang 57 …", 2)).toBe(true);
    expect(citesRightPage(q, "(Trang 59)", 2)).toBe(true);
    // Model hay in đậm con số.
    expect(citesRightPage(q, "Theo trang **57**, …", 2)).toBe(true);
    expect(citesRightPage(q, "tại **trang số 57**", 2)).toBe(true);
    expect(citesRightPage(q, "ở các trang 12, 57", 2)).toBe(true);
  });
  it("trang khác hoặc không nêu trang là sai", () => {
    expect(citesRightPage(q, "Theo trang 5", 2)).toBe(false);
    expect(citesRightPage(q, "Được nghỉ 57 ngày", 2)).toBe(false);
  });
  it("tài liệu không có trang thì không chấm", () => {
    expect(citesRightPage(question({}), "trang 1", 0)).toBeNull();
  });
});

it("pagesInPrompt đọc các dấu trang trong prompt", () => {
  expect(pagesInPrompt("--- Trang 3 ---\nabc\n\n--- Trang 5 ---\nxyz")).toEqual([3, 5]);
  // Đoạn trích của RAG đánh dấu kiểu khác, xem `pageBlock` trong rag/turn.ts.
  expect(pagesInPrompt("<trang 3>\nabc\n</trang 3>\n\n<trang 5>\nxyz\n</trang 5>")).toEqual([3, 5]);
});
