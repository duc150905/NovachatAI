import { createElement as h, type ReactElement } from "react";
import { Document, Page, renderToBuffer, Svg, Path, Rect, Text } from "@react-pdf/renderer";
import { describe, expect, it } from "vitest";
import { pdfHasFigures, preparePdfForLocalModel } from "@/lib/pdf-text";
import { PDF_FONT_FAMILY, registerPdfFonts } from "@/lib/pdf/fonts";

/** PDF thật, mỗi phần tử là một trang A4 có chữ và các nét vẽ cho trước (khung 400×200). */
async function pdfDrawing(...pages: ReactElement[][]): Promise<Buffer> {
  registerPdfFonts();
  return renderToBuffer(
    h(Document, null, ...pages.map((marks, i) =>
      h(Page, { key: i, size: "A4", style: { padding: 40, fontFamily: PDF_FONT_FAMILY } },
        h(Text, null, "Doanh thu theo quý của chi nhánh, tính bằng triệu đồng."),
        h(Svg, { width: 400, height: 200 }, ...marks))
    ))
  );
}
const rect = (x: number, y: number, width: number, height: number, more = {}) =>
  h(Rect, { key: `${x},${y},${width}`, x, y, width, height, fill: "#3366cc", ...more });
const path = (d: string, more = {}) => h(Path, { key: d, d, stroke: "#333333", fill: "none", ...more });

const LINE_CHART = [path("M0 200 H400"), path("M10 150 L120 60 L240 110 L380 20")];
const PIE = [path("M200 100 L200 10 A90 90 0 1 1 110 100 Z", { fill: "#cc3333" })];
const COLUMNS = [rect(20, 120, 50, 80), rect(120, 40, 50, 160), rect(220, 90, 50, 110)];
const BARS = [rect(0, 10, 300, 30), rect(0, 70, 120, 30), rect(0, 130, 210, 30)];

// Bốn cột bằng nhau: cùng bề rộng và chung vạch đáy như biểu đồ cột, chỉ khác là cao bằng nhau.
const TABLE = [0, 50, 100, 150].flatMap((y) => [
  ...[0, 100, 200, 300].map((x) => rect(x, y, 100, 50, { fill: y === 0 ? "#dddddd" : "#ffffff" })),
  path(`M0 ${y} H400`),
]);
// Chữ được tô nền: các dòng bằng lề trái, dài ngắn khác nhau, nhưng sát nhau.
const HIGHLIGHT = [rect(0, 0, 400, 16), rect(0, 18, 400, 16), rect(0, 36, 90, 16)];
const ROUNDED_BOX = [rect(0, 0, 400, 180, { rx: 12, ry: 12, fill: "#eeeeee" })];
// Chữ bị đổi thành nét vẽ: từng con chữ nhỏ và cong, nằm khắp trang.
const OUTLINED_TEXT = [0, 90, 180].flatMap((y) =>
  [0, 130, 260, 390].map((x) => path(`M${x} ${y} C${x + 8} ${y} ${x + 8} ${y + 10} ${x} ${y + 10} Z`))
);

describe("hình vẽ bằng nét trong PDF", () => {
  it.each([
    ["biểu đồ đường", LINE_CHART],
    ["biểu đồ tròn", PIE],
    ["biểu đồ cột", COLUMNS],
    ["biểu đồ thanh ngang", BARS],
  ])("nhận ra %s", async (_, marks) => {
    expect(await pdfHasFigures(await pdfDrawing(marks))).toBe(true);
  });

  it.each([
    ["bảng có kẻ và tô màu", TABLE],
    ["chữ được tô nền", HIGHLIGHT],
    ["khung bo góc", ROUNDED_BOX],
    ["chữ vẽ bằng nét", OUTLINED_TEXT],
  ])("không nhầm %s là hình", async (_, marks) => {
    expect(await pdfHasFigures(await pdfDrawing(marks))).toBe(false);
  });

  it("Nova được xem ảnh chụp đúng trang có biểu đồ", async () => {
    const doc = await preparePdfForLocalModel(await pdfDrawing(TABLE, LINE_CHART), "bao-cao.pdf", "tóm tắt");
    expect(doc?.images.map((image) => image.label)).toEqual(['Ảnh chụp trang 2 của tệp "bao-cao.pdf":']);
    expect(doc?.text).toContain("Trang có hình: 2.");
  });
});
