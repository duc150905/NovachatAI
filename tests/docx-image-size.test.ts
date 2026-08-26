import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { fitImage, readImageSize } from "@/lib/docx/image-size";

/**
 * `sharp` KHÔNG nằm trong package.json — nó đi kèm một dependency khác. Test này
 * chỉ dùng nó để dựng ảnh thật thay vì bịa vài byte header, vì cái đang được
 * kiểm chính là "đọc đúng tệp thật hay không".
 */
async function jpeg(width: number, height: number) {
  return new Uint8Array(
    await sharp({ create: { width, height, channels: 3, background: "#345" } }).jpeg().toBuffer()
  );
}
async function png(width: number, height: number) {
  return new Uint8Array(
    await sharp({ create: { width, height, channels: 3, background: "#345" } }).png().toBuffer()
  );
}

describe("readImageSize", () => {
  it("đọc đúng kích thước PNG", async () => {
    expect(readImageSize(await png(640, 480))).toEqual({ width: 640, height: 480 });
  });

  it("đọc đúng kích thước JPEG", async () => {
    expect(readImageSize(await jpeg(1024, 768))).toEqual({ width: 1024, height: 768 });
  });

  it("đọc đúng ảnh DỌC — đây mới là ảnh làm lộ ra lỗi", async () => {
    // Ảnh chụp màn hình điện thoại. Bản cũ ghi cứng 400x300 nên ép nó thành
    // nằm ngang, kéo bè ra và bẹp xuống.
    expect(readImageSize(await jpeg(858, 1908))).toEqual({ width: 858, height: 1908 });
  });

  it("trả null cho thứ không phải ảnh, thay vì đoán bừa", () => {
    expect(readImageSize(new Uint8Array([1, 2, 3, 4]))).toBeNull();
    expect(readImageSize(new Uint8Array(0))).toBeNull();
  });
});

describe("fitImage", () => {
  it("giữ nguyên tỉ lệ khi thu ảnh dọc", () => {
    const fitted = fitImage({ width: 858, height: 1908 }, 400, 520);
    expect(fitted.height).toBe(520);
    // Tỉ lệ lệch dưới 1% là do làm tròn về pixel nguyên.
    expect(Math.abs(fitted.width / fitted.height - 858 / 1908)).toBeLessThan(0.01);
  });

  it("ảnh ngang thì bề ngang là thứ chạm trần trước", () => {
    const fitted = fitImage({ width: 1600, height: 900 }, 400, 520);
    expect(fitted.width).toBe(400);
    expect(fitted.height).toBe(225);
  });

  it("ảnh nhỏ hơn khung thì KHÔNG phóng to — phóng lên chỉ làm nhoè", () => {
    expect(fitImage({ width: 120, height: 80 }, 400, 520)).toEqual({ width: 120, height: 80 });
  });

  it("kích thước rác thì trả về khung, không chia cho 0", () => {
    expect(fitImage({ width: 0, height: 0 }, 400, 520)).toEqual({ width: 400, height: 520 });
  });
});
