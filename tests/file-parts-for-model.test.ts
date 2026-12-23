import { describe, expect, it } from "vitest";
import { filePartsForModel } from "@/lib/attachment-bytes";
import { DOCX_MEDIA_TYPE } from "@/lib/docx-text";

const file = (mediaType: string, filename: string) => ({
  type: "file" as const,
  mediaType,
  filename,
  url: "/api/attachments/x",
});
const forLocalModel = { question: "tệp nói gì" };

describe("filePartsForModel", () => {
  it("Gemini nhận CSV nguyên bytes", async () => {
    const data = Buffer.from("a,b\n1,2");
    const parts = await filePartsForModel(file("text/csv", "so.csv"), { data, mediaType: "text/csv" }, {});
    expect(parts).toEqual([
      { ...file("text/csv", "so.csv"), url: `data:text/csv;base64,${data.toString("base64")}` },
    ]);
  });

  // Giữ part PDF để `localModelMessages` đổi thành ghi chú "không đọc được".
  it("PDF hỏng gửi cho Nova thì vẫn còn part PDF", async () => {
    const raw = { data: Buffer.from("không phải pdf"), mediaType: "application/pdf" };
    const parts = await filePartsForModel(file("application/pdf", "hong.pdf"), raw, { forLocalModel });
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ type: "file", mediaType: "application/pdf" });
  });

  it.each([{}, { forLocalModel }])("Word hỏng thành một dòng nêu tên tệp", async (options) => {
    const raw = { data: Buffer.from("không phải zip"), mediaType: DOCX_MEDIA_TYPE };
    const parts = await filePartsForModel(file(DOCX_MEDIA_TYPE, "hong.docx"), raw, options);
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ type: "text", text: expect.stringContaining("hong.docx") });
  });
});
