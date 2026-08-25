import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { ChatDocument } from "@/lib/pdf/chat-document";
import { registerPdfFonts } from "@/lib/pdf/fonts";

/**
 * Một dấu sao trong một tin nhắn từng làm hỏng cả bản xuất PDF.
 *
 * `code` nội dòng nằm trong cụm *in nghiêng* kế thừa fontStyle italic, rồi xin
 * họ font NotoSansMono bản nghiêng — thứ không tồn tại và không có file nào để
 * đăng ký. react-pdf KHÔNG rơi về bản thường: nó ném "Could not resolve font"
 * và không sinh ra file, nên route trả 500 và người dùng chỉ thấy "không tải
 * được PDF" mà không có manh mối nào.
 *
 * Không có test này thì lỗi chỉ lộ ra khi ai đó xuất đúng một cuộc trò chuyện
 * có cặp ký tự đó — hiếm vừa đủ để không ai gặp trong lúc phát triển, thường
 * vừa đủ để người dùng thật gặp.
 */
describe("xuất PDF: code nội dòng nằm trong cụm in nghiêng", () => {
  it("dựng được tài liệu thay vì ném lỗi thiếu font", async () => {
    registerPdfFonts();

    const buffer = await renderToBuffer(
      createElement(ChatDocument, {
        title: "Kiểm tra font",
        createdAt: new Date("2026-01-01T00:00:00Z"),
        messages: [
          {
            id: "1",
            role: "assistant",
            content: "Xem *biến `arr[i]` ở đây* và **`buckets` in đậm**.",
            attachments: null,
          },
        ],
        truncated: false,
      }) as never
    );

    expect(buffer.length).toBeGreaterThan(1000);
  }, 30_000);
});
