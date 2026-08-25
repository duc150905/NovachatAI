/**
 * Vẽ các icon PNG của app từ src/app/icon.svg.
 *
 * Chạy TAY, không nằm trong build: kết quả được commit vào repo, nên script này
 * chỉ cần chạy lại khi logo đổi.
 *
 *     node scripts/make-app-icons.mjs
 *
 * `sharp` KHÔNG nằm trong package.json — nó đi kèm theo một dependency khác nên
 * thường đã có sẵn trong node_modules. Nếu thiếu thì `npm i -D sharp`, chạy
 * script, rồi gỡ ra: không đáng thêm một thư viện có mã máy vào dự án chỉ để
 * dựng bốn tấm ảnh mấy năm mới đổi một lần.
 *
 * Vì sao có hai kiểu icon:
 *  - "any"      — giữ nguyên góc bo của logo, nền ngoài trong suốt. Trình duyệt
 *                 đặt nguyên tấm ảnh lên, không cắt gì.
 *  - "maskable" — Android tự cắt icon theo hình của máy (tròn, vuông bo, giọt
 *                 nước). Nó cắt tới 20% mỗi cạnh, nên tấm này phải TRÀN VIỀN
 *                 (bỏ góc bo) và tia sét thu về giữa, nằm gọn trong vùng an
 *                 toàn. Dùng tấm "any" cho maskable thì góc bo bị cắt thành
 *                 một hình méo. iOS cũng tự bo góc, nên apple-icon dùng chung
 *                 kiểu tràn viền này.
 */
import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";

const source = await readFile("src/app/icon.svg", "utf8");

/** Tỉ lệ tia sét trong bản tràn viền. 0.72 ≈ vùng an toàn 80% của maskable. */
const SAFE_SCALE = 0.72;

function svgAt(size, { fullBleed = false } = {}) {
  let svg = source.replace('width="32" height="32"', `width="${size}" height="${size}"`);
  if (fullBleed) {
    svg = svg
      .replace('rx="6"', 'rx="0"')
      .replace(
        /(<path[\s\S]*?\/>)/,
        `<g transform="translate(12,12) scale(${SAFE_SCALE}) translate(-12,-12)">$1</g>`
      );
  }
  return Buffer.from(svg);
}

const targets = [
  { file: "public/icon-192.png", size: 192, fullBleed: false },
  { file: "public/icon-512.png", size: 512, fullBleed: false },
  { file: "public/icon-maskable-512.png", size: 512, fullBleed: true },
  { file: "src/app/apple-icon.png", size: 180, fullBleed: true },
];

for (const { file, size, fullBleed } of targets) {
  const png = await sharp(svgAt(size, { fullBleed })).png().toBuffer();
  await writeFile(file, png);
  console.log(`${file}  ${size}x${size}  ${(png.length / 1024).toFixed(1)} KB`);
}
