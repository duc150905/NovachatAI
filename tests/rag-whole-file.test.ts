import { describe, expect, it } from "vitest";
import { asksAboutWholeFile, demandsWholeFile } from "@/lib/rag/whole-file";

describe("asksAboutWholeFile", () => {
  it.each([
    "Tóm tắt file này giúp tui",
    "tom tat giup minh",
    "Nội dung chính của tài liệu là gì?",
    "File này nói về cái gì",
    "tài liệu này viết về gì vậy",
    "Cho mình các ý chính",
    "đọc toàn bộ tài liệu rồi nhận xét",
    "Summarize this document",
    "give me an overview",
    "",
  ])("cả tệp: %s", (question) => expect(asksAboutWholeFile(question)).toBe(true));

  it.each([
    "Nghỉ kết hôn được mấy ngày?",
    "Điều 139 nói gì",
    // Tóm tắt MỘT PHẦN: phần đó thường nằm sau chỗ bị cắt, nên phải đi tìm.
    "Tóm tắt chương 5",
    "tóm tắt Điều 115 giúp mình",
    "nội dung chính của trang 120",
    "Tóm tắt Chương XII",
    "Quy định tổng số giờ làm thêm",
  ])("một chỗ trong tệp: %s", (question) => expect(asksAboutWholeFile(question)).toBe(false));
});

describe("demandsWholeFile", () => {
  it.each([
    "đọc cả tệp",
    "Đọc lại cả tệp rồi cho biết Điều 115 nói gì",
    "bạn đọc hết file đi",
    "đọc toàn bộ tài liệu giúp mình, chương 5 có gì",
    "doc ca file di",
  ])("đòi đọc cả tệp: %s", (question) => expect(demandsWholeFile(question)).toBe(true));

  it.each(["Tóm tắt file này", "Điều 115 nói gì", "Ai được đọc tài liệu mật?"])(
    "không đòi: %s",
    (question) => expect(demandsWholeFile(question)).toBe(false)
  );
});
