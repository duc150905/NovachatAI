import { describe, expect, it } from "vitest";
import { DOCX_MEDIA_TYPE } from "@/lib/attachment-bytes";
import { readDocumentText } from "@/lib/rag/pages";
import { handmadeDocx } from "./helpers/docx";
import { pdfWithPages } from "./helpers/pdf";

describe("readDocumentText", () => {
  it("PDF ra chữ của từng trang, trang trống vẫn giữ chỗ", async () => {
    const pdf = await pdfWithPages(["Lương trả ngày 8.", "", "Nghỉ phép 12 ngày."]);
    const doc = await readDocumentText(pdf, "application/pdf");
    expect(doc?.paged).toBe(true);
    expect(doc?.pages).toEqual(["Lương trả ngày 8.", "", "Nghỉ phép 12 ngày."]);
  });

  it("Word và tệp chữ là một khối, không có số trang", async () => {
    const docx = await readDocumentText(await handmadeDocx(["Nội quy lao động"], {}), DOCX_MEDIA_TYPE);
    expect(docx?.paged).toBe(false);
    expect(docx?.pages.join()).toContain("Nội quy lao động");
    expect(await readDocumentText(Buffer.from("a,b\r\n1,2"), "text/csv")).toEqual({ pages: ["a,b\n1,2"], paged: false });
  });

  it("tệp hỏng, tệp nhị phân đội lốt chữ, và ảnh thì trả null", async () => {
    expect(await readDocumentText(Buffer.from("không phải pdf"), "application/pdf")).toBeNull();
    expect(await readDocumentText(Buffer.from([65, 0, 66]), "text/plain")).toBeNull();
    expect(await readDocumentText(Buffer.from("x"), "image/png")).toBeNull();
  });
});
