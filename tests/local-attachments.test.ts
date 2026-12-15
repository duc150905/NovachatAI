import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { prepareDocxForLocalModel, shrinkForLocalModel } from "@/lib/local-attachments";
import { MAX_LOCAL_DOC_CHARS, MAX_LOCAL_IMAGE_SIDE } from "@/lib/local-context";
import { handmadeDocx } from "./helpers/docx";

/** PNG rộng `width` px — chiều rộng là "dấu vân tay" để kiểm thứ tự ảnh. */
function png(width: number) {
  return sharp({ create: { width, height: 10, channels: 3, background: "#888" } }).png().toBuffer();
}

describe("prepareDocxForLocalModel", () => {
  // Mười một ảnh: sắp theo TÊN tệp thì image10, image11 đứng trước image2.
  it("đánh số ảnh theo thứ tự trong tài liệu, không theo tên tệp", async () => {
    const media: Record<string, Buffer> = {};
    const body: (string | { media: string })[] = [];
    for (let n = 1; n <= 11; n++) {
      media[`image${n}.png`] = await png(20 + n);
      body.push(`Mục ${n}`, { media: `image${n}.png` });
    }
    const doc = await prepareDocxForLocalModel(await handmadeDocx(body, media), "bc.docx");

    expect(doc?.text).toContain("Mục 2\n[ảnh 2]");
    expect(doc?.text).toContain("Mục 11\n[ảnh 11]");
    expect(doc?.images.map((image) => image.label)).toEqual(
      Array.from({ length: 11 }, (_, i) => `Ảnh ${i + 1} trong tệp "bc.docx":`)
    );
    const widths = await Promise.all(doc!.images.map(async (image) => (await sharp(image.data).metadata()).width));
    expect(widths).toEqual(Array.from({ length: 11 }, (_, i) => 21 + i));
  });

  // EMF vẫn để lại dấu [ảnh] trong chữ. Bỏ nó khỏi danh sách mà không giữ chỗ
  // thì mọi ảnh phía sau lệch số.
  it("ảnh EMF được nêu tên, và không làm lệch số của ảnh phía sau", async () => {
    const docx = await handmadeDocx(
      ["Đầu", { media: "image1.png" }, { media: "image2.emf" }, { media: "image3.png" }],
      { "image1.png": await png(31), "image2.emf": Buffer.from("emf"), "image3.png": await png(33) }
    );
    const doc = await prepareDocxForLocalModel(docx, "bc.docx");

    expect(doc?.images.map((image) => image.label)).toEqual([
      'Ảnh 1 trong tệp "bc.docx":',
      'Ảnh 3 trong tệp "bc.docx":',
    ]);
    expect(doc?.text).toContain("ảnh 2 (.emf)");
  });

  it("Word toàn ảnh vẫn có dòng mở đầu, không mất tệp", async () => {
    const docx = await handmadeDocx([{ media: "image1.png" }], { "image1.png": await png(40) });
    const doc = await prepareDocxForLocalModel(docx, "anh.docx");
    expect(doc?.images).toHaveLength(1);
    expect(doc?.text).toMatch(/^\[Nội dung trích từ tệp "anh.docx" \(Word\)\./);
  });

  it("chữ dài bị cắt ở trần chung với PDF, kèm ghi chú", async () => {
    const docx = await handmadeDocx(["Đoạn văn dài. ".repeat(Math.ceil(MAX_LOCAL_DOC_CHARS / 10))], {});
    const doc = await prepareDocxForLocalModel(docx, "dai.docx");
    expect(doc?.text).toContain("CẮT BỚT");
    expect(doc!.text!.length).toBeLessThan(MAX_LOCAL_DOC_CHARS + 400);
  });
});

describe("shrinkForLocalModel", () => {
  it("thu nhỏ ảnh lớn về cạnh dài tối đa, giữ JPEG là JPEG", async () => {
    const big = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: "#123" } })
      .jpeg()
      .toBuffer();
    const result = await shrinkForLocalModel(big, "image/jpeg");
    const meta = await sharp(result!.data).metadata();
    expect(Math.max(meta.width!, meta.height!)).toBe(MAX_LOCAL_IMAGE_SIDE);
    expect(result?.mediaType).toBe("image/jpeg");
  });

  it("ảnh nhỏ đi qua nguyên vẹn", async () => {
    const small = await png(200);
    expect((await shrinkForLocalModel(small, "image/png"))?.data).toBe(small);
  });

  it("bytes không phải ảnh trả null", async () => {
    expect(await shrinkForLocalModel(Buffer.from("không phải ảnh"), "image/png")).toBeNull();
  });
});
