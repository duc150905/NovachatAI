import { describe, expect, it } from "vitest";
import { fuseRanks, keywordRank, pickPassages } from "@/lib/rag/rank";

describe("keywordRank", () => {
  const texts = [
    "Khách để quên đồ thì giữ 45 ngày.",
    "Nhân viên mặc đồng phục xanh rêu.",
    "Biên bản mẫu TM-07 ghi khi khách kẹt thang máy. Khách được tặng bữa sáng.",
  ];

  it("đoạn có từ hiếm trong câu hỏi đứng đầu", () => {
    expect(keywordRank("mẫu TM-07 cho khách", texts)[0]).toBe(2);
  });

  it("đoạn không trùng từ nào thì không có mặt", () => {
    expect(keywordRank("khách", texts)).not.toContain(1);
    expect(keywordRank("zzz", texts)).toEqual([]);
    expect(keywordRank("", texts)).toEqual([]);
  });

  it("không phân biệt hoa thường và hai cách gõ dấu", () => {
    expect(keywordRank("ĐỒNG PHỤC".normalize("NFD"), texts)[0]).toBe(1);
  });
});

describe("fuseRanks", () => {
  it("đoạn được cả hai cách tìm xếp cao thì thắng đoạn chỉ một cách thấy", () => {
    expect(fuseRanks([[5, 1, 2], [9, 1, 3]])[0]).toBe(1);
  });

  it("một cách tìm không ra gì thì giữ thứ tự của cách còn lại", () => {
    expect(fuseRanks([[], [4, 2, 7]])).toEqual([4, 2, 7]);
  });
});

describe("pickPassages", () => {
  // Đoạn 0–4 thuộc tệp 0, đoạn 5–9 thuộc tệp 1.
  const documentOf = [0, 0, 0, 0, 0, 1, 1, 1, 1, 1];

  it("lấy những đoạn đứng đầu, trả theo thứ tự trong tài liệu", () => {
    expect(pickPassages([3, 0, 7, 1], documentOf, { limit: 2, minimum: [0, 0] })).toEqual([0, 3]);
  });

  it("tệp bị lép vế vẫn có phần tối thiểu", () => {
    expect(pickPassages([0, 1, 2, 3, 4, 9, 5, 6], documentOf, { limit: 4, minimum: [2, 2] })).toEqual([0, 1, 5, 9]);
  });

  it("nhiều tệp tới mức phần tối thiểu vượt trần thì ưu tiên phần tối thiểu", () => {
    expect(pickPassages([0, 1, 2, 5, 6], documentOf, { limit: 3, minimum: [2, 2] })).toEqual([0, 1, 5, 6]);
  });

  it("chỉ giữ phần tối thiểu cho tệp được chỉ định", () => {
    expect(pickPassages([0, 1, 2, 9], documentOf, { limit: 2, minimum: [0, 0] })).toEqual([0, 1]);
    expect(pickPassages([0, 1, 2, 9], documentOf, { limit: 2, minimum: [0, 1] })).toEqual([0, 9]);
  });
});
