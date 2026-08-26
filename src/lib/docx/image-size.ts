/**
 * Đọc kích thước thật của ảnh từ vài byte đầu tệp, không giải mã ảnh.
 *
 * Trước đây bản xuất Word nhúng mọi ảnh với kích thước cứng 400x300, kèm ghi
 * chú rằng đo kích thước thật thì phải giải mã ảnh và tốn CPU. Ghi chú đó sai:
 * cả PNG lẫn JPEG đều ghi sẵn chiều rộng và chiều cao trong phần đầu tệp, đọc
 * ra chỉ mất vài chục byte và không giải mã gì cả.
 *
 * Cái giá của kích thước cứng thì rất thật: một ảnh chụp màn hình điện thoại
 * (dọc, tỉ lệ khoảng 0.46) bị ép vào khung 4:3 nằm ngang — kéo bè ra và bẹp
 * xuống. Đo trên tệp .docx thật do app xuất ra: `4.17in x 3.13in`, tỉ lệ đúng
 * 1.333 cho mọi ảnh, bất kể ảnh gốc hình gì.
 */

export interface ImageSize {
  width: number;
  height: number;
}

/** PNG: chữ ký 8 byte, rồi IHDR — rộng ở byte 16, cao ở byte 20, big-endian. */
function pngSize(bytes: Uint8Array): ImageSize | null {
  if (bytes.length < 24) return null;
  const isPng =
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (!isPng) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/**
 * JPEG: duyệt các đoạn (segment) tới khi gặp marker SOF, kích thước nằm trong đó.
 *
 * Bỏ qua 0xC4 (bảng Huffman), 0xC8 và 0xCC — ba marker này nằm lọt giữa dải
 * SOF nhưng KHÔNG phải SOF. Nhận nhầm một trong ba là đọc ra kích thước rác.
 */
function jpegSize(bytes: Uint8Array): ImageSize | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  let offset = 2;
  while (offset + 3 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1; // byte đệm, trôi tiếp
      continue;
    }
    const marker = bytes[offset + 1];
    // 0xD0-0xD9 và 0x01 không có phần thân, không có độ dài để nhảy qua.
    if ((marker >= 0xd0 && marker <= 0xd9) || marker === 0x01) {
      offset += 2;
      continue;
    }
    const length = view.getUint16(offset + 2);
    const isSof =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) {
      if (offset + 9 >= bytes.length) return null;
      // +2 marker, +2 độ dài, +1 độ chính xác, rồi cao (2 byte) tới rộng (2 byte).
      return { height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) };
    }
    if (length < 2) return null; // độ dài hỏng, dừng lại thay vì lặp vô tận
    offset += 2 + length;
  }
  return null;
}

export function readImageSize(bytes: Uint8Array): ImageSize | null {
  return pngSize(bytes) ?? jpegSize(bytes);
}

/**
 * Thu ảnh vào trong khung cho phép mà GIỮ NGUYÊN tỉ lệ.
 *
 * Có trần chiều cao chứ không chỉ chiều rộng: ảnh chụp màn hình điện thoại rất
 * dọc, chỉ giới hạn bề ngang thì nó cao gần một mét giấy và đẩy mọi thứ sang
 * trang sau. Ảnh nhỏ hơn khung thì để nguyên, KHÔNG phóng to — phóng lên chỉ
 * làm nó nhoè.
 */
export function fitImage(
  size: ImageSize,
  maxWidth: number,
  maxHeight: number
): ImageSize {
  if (size.width <= 0 || size.height <= 0) return { width: maxWidth, height: maxHeight };
  const scale = Math.min(maxWidth / size.width, maxHeight / size.height, 1);
  return {
    width: Math.max(1, Math.round(size.width * scale)),
    height: Math.max(1, Math.round(size.height * scale)),
  };
}
