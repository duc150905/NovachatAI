import { createElement } from "react";
import { Document, Image, Page, Text, renderToBuffer } from "@react-pdf/renderer";
import sharp from "sharp";
import { registerPdfFonts, PDF_FONT_FAMILY } from "@/lib/pdf/fonts";

/**
 * PDF THẬT dựng bằng chính react-pdf và font Be Vietnam Pro của dự án — không
 * phải tệp mẫu chép từ đâu về. Font có dấu tiếng Việt là điều bắt buộc: Helvetica
 * dựng sẵn của PDF không có các ký tự đó, nên một tệp mẫu dùng nó sẽ không kiểm
 * được việc bóc chữ có giữ nguyên dấu hay không.
 */
export async function pdfWithPages(pages: string[]): Promise<Buffer> {
  registerPdfFonts();
  return renderToBuffer(
    createElement(
      Document,
      null,
      ...pages.map((body, index) =>
        createElement(
          Page,
          { key: index, size: "A4", style: { padding: 40, fontFamily: PDF_FONT_FAMILY } },
          createElement(Text, null, body)
        )
      )
    )
  );
}

/** PDF chỉ có một tấm ảnh và KHÔNG có chữ — giống một bản scan. */
export async function imageOnlyPdf(): Promise<Buffer> {
  const png = await sharp({
    create: { width: 200, height: 100, channels: 3, background: { r: 200, g: 50, b: 50 } },
  })
    .png()
    .toBuffer();
  return renderToBuffer(
    createElement(
      Document,
      null,
      createElement(Page, { size: "A4" }, createElement(Image, { src: { data: png, format: "png" } }))
    )
  );
}

/**
 * PDF nhiều trang, mỗi trang có chữ và/hoặc một tấm HÌNH LỚN (phủ hơn nửa
 * trang — đủ để được coi là "trang có hình", khác một logo nhỏ).
 */
export async function pdfMixed(pages: { text?: string; figure?: boolean }[]): Promise<Buffer> {
  registerPdfFonts();
  const png = await sharp({
    create: { width: 400, height: 300, channels: 3, background: { r: 30, g: 120, b: 200 } },
  })
    .png()
    .toBuffer();
  return renderToBuffer(
    createElement(
      Document,
      null,
      ...pages.map((page, index) =>
        createElement(
          Page,
          { key: index, size: "A4", style: { padding: 40, fontFamily: PDF_FONT_FAMILY } },
          ...(page.text ? [createElement(Text, { key: "t" }, page.text)] : []),
          ...(page.figure
            ? [createElement(Image, { key: "i", src: { data: png, format: "png" }, style: { width: 500, height: 375 } })]
            : [])
        )
      )
    )
  );
}
