import { type getDocumentProxy, getResolvedPDFJS } from "unpdf";

/**
 * Tìm những trang có biểu đồ hoặc sơ đồ VẼ BẰNG NÉT, như biểu đồ Excel lưu thành
 * PDF. Trong tệp chúng không phải là ảnh mà là hàng loạt lệnh "kẻ từ đây tới kia",
 * nên đếm ảnh thì trang đó trông như chỉ có chữ.
 *
 * Bảng, khung và đường gạch chân cũng vẽ bằng nét. Có hai dấu hiệu tách được chúng
 * khỏi biểu đồ:
 *   - Nét chéo hoặc cong: đường biểu diễn, miếng bánh, mũi tên. Bảng chỉ có nét
 *     ngang và dọc.
 *   - Các cột cùng bề rộng, đứng chung một vạch đáy mà cao khác nhau. Ô của bảng
 *     trong cùng một hàng thì cao bằng nhau.
 */

type PdfDocument = Awaited<ReturnType<typeof getDocumentProxy>>;
type Matrix = number[];
type Point = { x: number; y: number };
type Box = { x0: number; y0: number; x1: number; y1: number };
/** Một nét liền. `slanted` là tổng độ dài các đoạn chéo và cong của nó. */
type Stroke = { points: Point[]; length: number; slanted: number };

/** Hình phải phủ chừng này phần trang. Nhỏ hơn thường là logo hay biểu tượng. */
const MIN_COVERAGE = 0.03;
/** Nét phải chéo hoặc cong ít nhất chừng này. Khung bo góc chỉ cong ở bốn góc. */
const MIN_SLANTED_SHARE = 0.3;
/** Đơn vị của PDF (1/72 inch). Mỏng hơn thì là đường kẻ, không phải một cột. */
const MIN_BAR_THICKNESS = 4;
const MIN_BARS = 3;
/**
 * Nét chéo phải dài hoặc cao hơn chừng này: nhiều PDF vẽ chữ bằng nét, và chữ nào
 * cũng cong. Cái giá là biểu đồ chỉ có các chấm rời thì không nhận ra.
 */
const MIN_MARK_SIZE = 24;
/** Thanh ngang phải cách nhau. Chữ được tô nền cũng là các thanh bằng lề trái, nhưng sát nhau. */
const MIN_BAR_PITCH = 1.2;

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/** Mã từng lệnh trong dãy số của pdf.js (`DrawOPS`), kèm số toạ độ theo sau. */
const MOVE_TO = 0;
const LINE_TO = 1;
const CURVE_TO = 2;
const QUADRATIC_TO = 3;

function readStrokes(data: ArrayLike<number>, matrix: Matrix): Stroke[] {
  const strokes: Stroke[] = [];
  const pointAt = (i: number): Point => ({
    x: matrix[0] * data[i] + matrix[2] * data[i + 1] + matrix[4],
    y: matrix[1] * data[i] + matrix[3] * data[i + 1] + matrix[5],
  });
  const extend = (to: Point, curved: boolean) => {
    const stroke = strokes.at(-1);
    if (!stroke) return;
    const from = stroke.points.at(-1)!;
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    stroke.points.push(to);
    stroke.length += length;
    if (curved || (Math.abs(to.x - from.x) > 1 && Math.abs(to.y - from.y) > 1)) stroke.slanted += length;
  };

  for (let i = 0; i < data.length; ) {
    const command = data[i++];
    if (command === MOVE_TO) {
      strokes.push({ points: [pointAt(i)], length: 0, slanted: 0 });
      i += 2;
    } else if (command === LINE_TO) {
      extend(pointAt(i), false);
      i += 2;
    } else if (command === CURVE_TO) {
      extend(pointAt(i + 4), true);
      i += 6;
    } else if (command === QUADRATIC_TO) {
      extend(pointAt(i + 2), true);
      i += 4;
    } else {
      // Khép nét: về lại điểm đầu.
      const first = strokes.at(-1)?.points[0];
      if (first) extend(first, false);
    }
  }
  return strokes;
}

function boxOf(points: Point[]): Box {
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

const corners = ({ x0, y0, x1, y1 }: Box): Point[] => [{ x: x0, y: y0 }, { x: x1, y: y1 }];
const isBigEnough = ({ x0, y0, x1, y1 }: Box) => Math.max(x1 - x0, y1 - y0) >= MIN_MARK_SIZE;
const round = (value: number) => Math.round(value * 2) / 2;

/** Các cột (hoặc thanh ngang) của một biểu đồ cột. Rỗng khi không thấy nhóm nào. */
function barsIn(rectangles: Box[]): Box[] {
  const thick = rectangles.filter(
    ({ x0, y0, x1, y1 }) => Math.min(x1 - x0, y1 - y0) >= MIN_BAR_THICKNESS
  );
  const columns = Map.groupBy(thick, (box) => `${round(box.y0)} ${round(box.x1 - box.x0)}`);
  const rows = Map.groupBy(thick, (box) => `${round(box.x0)} ${round(box.y1 - box.y0)}`);
  return [
    ...[...columns.values()].filter(
      (bars) => countDistinct(bars, (bar) => bar.x0) >= MIN_BARS && countDistinct(bars, (bar) => bar.y1) >= 2
    ),
    ...[...rows.values()].filter((bars) => {
      const starts = [...new Set(bars.map((bar) => round(bar.y0)))].sort((a, b) => a - b);
      const pitch = Math.min(...starts.slice(1).map((start, i) => start - starts[i]));
      return (
        starts.length >= MIN_BARS &&
        countDistinct(bars, (bar) => bar.x1) >= 2 &&
        pitch >= (bars[0].y1 - bars[0].y0) * MIN_BAR_PITCH
      );
    }),
  ].flat();
}

const countDistinct = (boxes: Box[], read: (box: Box) => number) =>
  new Set(boxes.map((box) => round(read(box)))).size;

async function hasDrawing(pdf: PdfDocument, pageNumber: number): Promise<boolean> {
  const { OPS } = await getResolvedPDFJS();
  const page = await pdf.getPage(pageNumber);
  const { fnArray, argsArray } = await page.getOperatorList();
  const fills = new Set<number>([
    OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke,
  ]);

  let matrix: Matrix = [1, 0, 0, 1, 0, 0];
  const saved: Matrix[] = [];
  const marks: Box[] = [];
  const rectangles: Box[] = [];
  fnArray.forEach((fn: number, i: number) => {
    const args = argsArray[i];
    if (fn === OPS.save) saved.push(matrix);
    else if (fn === OPS.restore || fn === OPS.paintFormXObjectEnd) matrix = saved.pop() ?? matrix;
    else if (fn === OPS.transform) matrix = multiply(matrix, args);
    else if (fn === OPS.paintFormXObjectBegin) {
      saved.push(matrix);
      if (args[0]) matrix = multiply(matrix, Array.from(args[0] as ArrayLike<number>));
    } else if (fn === OPS.constructPath) {
      const [paint, [data]] = args as [number, [ArrayLike<number> | null]];
      // `endPath` là nét chỉ dùng để cắt khung, không vẽ ra gì.
      if (!data || paint === OPS.endPath) return;
      for (const stroke of readStrokes(data, matrix)) {
        const box = boxOf(stroke.points);
        const isSlanted = stroke.slanted > 0 && stroke.slanted >= stroke.length * MIN_SLANTED_SHARE;
        if (isSlanted && isBigEnough(box)) marks.push(box);
        else if (!isSlanted && fills.has(paint)) rectangles.push(box);
      }
    }
  });

  const figure = [...marks, ...barsIn(rectangles)];
  if (figure.length === 0) return false;
  const [x0, y0, x1, y1] = page.view;
  const { x0: left, y0: bottom, x1: right, y1: top } = boxOf(figure.flatMap(corners));
  const width = Math.min(right, x1) - Math.max(left, x0);
  const height = Math.min(top, y1) - Math.max(bottom, y0);
  return width > 0 && height > 0 && width * height >= (x1 - x0) * (y1 - y0) * MIN_COVERAGE;
}

/** Số thứ tự những trang có hình vẽ bằng nét. */
export async function findDrawingPages(pdf: PdfDocument): Promise<number[]> {
  const pages: number[] = [];
  for (let page = 1; page <= pdf.numPages; page++) if (await hasDrawing(pdf, page)) pages.push(page);
  return pages;
}
