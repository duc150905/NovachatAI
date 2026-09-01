import { describe, expect, it } from "vitest";
import type { ProviderMetadata } from "ai";
import { searchEntryPointFrom } from "@/lib/search-entry-point";

/**
 * Rút khối gợi ý tìm kiếm của Google ra khỏi providerMetadata.
 *
 * Tách thành hàm thuần thay vì viết thẳng trong route, cùng lý do với
 * `messageSources`: đây là chỗ quyết định người dùng CÓ THẤY khối đó hay không,
 * mà route thì không kiểm được bằng một bài test nhỏ.
 *
 * Phần lớn bài ở đây là các hình dạng THIẾU. Metadata đến từ mạng và từ một
 * provider bên ngoài, nên mọi tầng của nó đều có thể vắng mặt — mà một `TypeError`
 * ném ra ở đây sẽ nổ bên trong onFinish, tức là đúng chỗ đang lưu tin nhắn
 * xuống database.
 */

/** Dựng metadata có đủ đường dẫn tới renderedContent. */
function metaDu(html: string): ProviderMetadata {
  return {
    google: {
      groundingMetadata: {
        searchEntryPoint: { renderedContent: html },
      },
    },
  } as unknown as ProviderMetadata;
}

describe("searchEntryPointFrom", () => {
  it("lấy được chuỗi HTML khi có đủ", () => {
    const html = '<style>.container{}</style><div class="container">giá vàng</div>';
    expect(searchEntryPointFrom(metaDu(html))).toBe(html);
  });

  it("không có metadata thì trả null", () => {
    expect(searchEntryPointFrom(undefined)).toBeNull();
  });

  it("không có khoá google thì trả null", () => {
    expect(searchEntryPointFrom({} as ProviderMetadata)).toBeNull();
  });

  it("không có groundingMetadata thì trả null", () => {
    // Lượt không tra web vẫn có khoá `google` — chỉ là không có phần grounding.
    expect(searchEntryPointFrom({ google: {} } as unknown as ProviderMetadata)).toBeNull();
  });

  it("không có searchEntryPoint thì trả null", () => {
    const meta = {
      google: { groundingMetadata: { webSearchQueries: ["giá vàng"] } },
    } as unknown as ProviderMetadata;
    expect(searchEntryPointFrom(meta)).toBeNull();
  });

  it("chuỗi rỗng trả NULL, không phải chuỗi rỗng", () => {
    // Cùng luật với cột `sources`: cột chỉ mang một nghĩa, nên "có mà rỗng" phải
    // quy về cùng một giá trị với "không có".
    expect(searchEntryPointFrom(metaDu(""))).toBeNull();
    expect(searchEntryPointFrom(metaDu("   "))).toBeNull();
  });

  it("renderedContent không phải chuỗi thì trả null", () => {
    // Provider đổi hình dạng là chuyện đã xảy ra trong dự án này rồi; đừng tin
    // kiểu khai báo thay cho việc kiểm lúc chạy.
    const meta = {
      google: { groundingMetadata: { searchEntryPoint: { renderedContent: 42 } } },
    } as unknown as ProviderMetadata;
    expect(searchEntryPointFrom(meta)).toBeNull();
  });

  it("null ở giữa đường không làm ném lỗi", () => {
    const meta = {
      google: { groundingMetadata: null },
    } as unknown as ProviderMetadata;
    expect(searchEntryPointFrom(meta)).toBeNull();
  });
});
