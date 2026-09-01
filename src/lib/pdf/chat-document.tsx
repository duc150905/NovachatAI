import { Document, Image, Page, Text, View } from "@react-pdf/renderer";
import type { MessageAttachment, MessageSource } from "@/db/schema";
import {
  attachmentBuffer,
  decodeTextAttachment,
  INLINABLE_TEXT_TYPES,
  MAX_EMBEDDED_IMAGE_BYTES,
  type PreparedAttachment,
} from "@/lib/attachment-bytes";
import { pdfStyles } from "./styles";
import { renderMarkdown } from "./markdown-to-pdf";
import { stripEmoji } from "./strip-emoji";

export type PdfMessage = {
  id: string;
  role: string;
  content: string;
  attachments?: MessageAttachment[] | null;
  /** Nguồn tra cứu web. Thiếu hoặc rỗng thì không in dòng Nguồn nào. */
  sources?: MessageSource[] | null;
};

/**
 * Dùng CHUNG một timezone cho ngày trong thân tài liệu (formatDate bên dưới)
 * và ngày trong tên tệp (route.tsx contentDisposition). Trước đây thân dùng
 * giờ địa phương của SERVER (Intl không truyền timeZone) còn tên tệp dùng UTC
 * (toISOString) — hai bên có thể lệch nhau một ngày quanh nửa đêm UTC (ví dụ
 * 23:30 UTC 19/08 đã là 20/08 giờ Việt Nam). Chốt cứng giờ Việt Nam cho cả
 * hai vì đây là ứng dụng tiếng Việt.
 */
export const PDF_TIMEZONE = "Asia/Ho_Chi_Minh";

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("vi-VN", { dateStyle: "long", timeZone: PDF_TIMEZONE }).format(date);
}

/**
 * Trần tổng dung lượng ảnh NHÚNG VÀO PDF — đây là trần cho ĐẦU RA, không phải
 * đầu vào. Toàn bộ `attachments` của các tin nhắn đọc được đã nằm sẵn trong bộ
 * nhớ TRƯỚC KHI hàm này chạy (route.tsx `db.select()` đọc cả cột đó về), nên
 * trần 10MB ở đây không hề chặn được lượng RAM cần để ĐỌC dữ liệu từ DB — nó
 * chỉ chặn việc sinh ra một file PDF quá nặng từ dữ liệu đã đọc xong. Trần cho
 * bước ĐỌC nằm ở `MAX_EXPORTED_MESSAGES` trong route.tsx. Comment cũ ở đây
 * từng nói trần này "chặn request nhiều ảnh giết request" — sai, và chính vì
 * sai nên việc route.tsx đọc không giới hạn số dòng đã lọt qua review trước.
 */
// Trần dung lượng ảnh nhúng nay khai ở @/lib/attachment-bytes, dùng chung với
// bản Word và với ngân sách tải về — xem lý do ở đó.

// Những kiểu CÓ THỂ đưa vào tài liệu — không phải những kiểu nhúng thẳng được.
//
// react-pdf và docx đều chỉ đọc PNG với JPEG. webp có mặt ở đây vì bước chuẩn
// bị bytes đã đổi nó sang PNG trước khi tới đây (xem lib/attachment-bytes.ts),
// và hàng trong database vẫn ghi "image/webp" nên phép lọc này phải nhận nó.
//
// Thiếu webp ở danh sách thì tấm ảnh bị loại NGAY TẠI ĐÂY, trước khi phần đổi
// định dạng kịp chạy — và cả bản sửa nhìn như đã xong trong khi không làm gì cả.
//
// Ba kiểu còn lại của ACCEPTED_FILE_TYPES (pdf, txt, markdown, csv) vẫn chỉ còn
// lại cái tên: chúng không phải ảnh, và không được để một tệp lạ làm hỏng cả
// tài liệu.
const RENDERABLE_MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp"];

export type AttachmentDecision =
  | { kind: "unsupported"; name: string }
  | { kind: "over-cap"; name: string }
  // Tệp văn bản: nội dung vốn đã là chữ, đưa thẳng vào tài liệu.
  | { kind: "text"; name: string; text: string; truncated: boolean }
  // Bytes THẬT, không phải URL. react-pdf nhận `{ data, format }` nên bỏ hẳn
  // được một vòng mã hoá base64 — và quan trọng hơn, ảnh trên Storage vốn
  // không có URL nào dùng được ở đây.
  | { kind: "image"; data: Buffer; format: "png" | "jpg" };

// Tính trước toàn bộ quyết định (nhúng ảnh / thay bằng chữ) cho MỌI tin nhắn,
// trước khi JSX được dựng. eslint-plugin-react-hooks coi việc gán lại một biến
// từ bên trong callback được JSX tham chiếu là vi phạm tính thuần của render,
// dù ở đây các callback luôn chạy đồng bộ. Gom việc cộng dồn `embeddedBytes`
// vào một hàm thuần, chạy trước và tách khỏi cây JSX, tránh cảnh báo đó mà
// không đổi thứ tự hay kết quả tính trần dung lượng.
export function decideAttachments(
  messages: PdfMessage[],
  storedBytes: Map<string, PreparedAttachment>
): AttachmentDecision[][] {
  let embeddedBytes = 0;

  return messages.map((message) =>
    (message.attachments ?? []).map((attachment): AttachmentDecision => {
      const name = attachment.filename ?? "tệp đính kèm";

      // TỆP VĂN BẢN trước ảnh: nội dung ở đây vốn đã là chữ, nên chỉ ghi mỗi
      // cái tên là tự tạo một lỗ thủng ở đúng chỗ người dùng từng đính kèm gì
      // đó. Khác PDF đính kèm — thứ không có cách nào nhét vào một PDF khác.
      // QUYẾT ĐỊNH ĐI THEO BYTES ĐÃ CHUẨN BỊ — xem ghi chú cùng nội dung trong
      // lib/docx/chat-document.ts.
      const prepared = attachmentBuffer(attachment, storedBytes);
      if (!prepared) {
        return { kind: "unsupported", name };
      }

      if (INLINABLE_TEXT_TYPES.includes(prepared.mediaType)) {
        const decoded = decodeTextAttachment(prepared.data);
        if (!decoded) return { kind: "unsupported", name };
        return { kind: "text", name, text: decoded.text, truncated: decoded.truncated };
      }

      if (!RENDERABLE_MEDIA_TYPES.includes(prepared.mediaType)) {
        return { kind: "unsupported", name };
      }

      // Bytes đã được tải sẵn trước khi dựng tài liệu (route gọi
      // downloadStoredAttachments): hàm này thuần và đồng bộ, không có chỗ nào
      // để await vào giữa lúc render.
      //
      // null = data URL hỏng, hoặc tệp Storage tải không về (lỗi mạng, hoặc đã
      // chạm trần lúc tải). Cả hai đều rơi vào đúng nhánh chữ đã có sẵn.
      // Đo bằng chính độ dài Buffer, không tin `attachment.bytes` — trường đó
      // do lượt ghi trước điền vào và thiếu ở mọi hàng dữ liệu cũ.
      if (embeddedBytes + prepared.data.length > MAX_EMBEDDED_IMAGE_BYTES) {
        return { kind: "over-cap", name };
      }

      embeddedBytes += prepared.data.length;
      return {
        kind: "image",
        data: prepared.data,
        // Kiểu của BYTES, không phải kiểu ghi trong hàng: webp đã được đổi sang
        // PNG ở bước chuẩn bị, khai sai thì react-pdf dựng ra một ảnh vỡ.
        format: prepared.mediaType === "image/png" ? "png" : "jpg",
      };
    })
  );
}

export function ChatDocument({
  title,
  createdAt,
  messages,
  truncated = false,
  storedBytes = new Map(),
}: {
  title: string;
  createdAt: Date;
  messages: PdfMessage[];
  /** true khi route.tsx đã cắt bớt tin nhắn vì vượt MAX_EXPORTED_MESSAGES. */
  truncated?: boolean;
  /** Bytes của ảnh trên Storage, tải sẵn bởi route. Rỗng là hợp lệ. */
  storedBytes?: Map<string, PreparedAttachment>;
}) {
  const attachmentDecisions = decideAttachments(messages, storedBytes);

  return (
    <Document title={title} creationDate={createdAt}>
      <Page size="A4" style={pdfStyles.page} wrap>
        <Text style={pdfStyles.docTitle}>{title}</Text>
        <Text style={pdfStyles.docDate}>{formatDate(createdAt)}</Text>

        {/* Cắt cụt phải LỘ RA, không được âm thầm — người nhận file này đọc
            xong tưởng cuộc trò chuyện chỉ có bấy nhiêu là sai lệch thông tin,
            còn hơn cả việc thiếu vài trăm tin nhắn. Đặt ngay đầu trang để chắc
            chắn được thấy, không đợi cuộn tới cuối một file có thể rất dài. */}
        {truncated && (
          <Text style={pdfStyles.placeholder}>
            [Cuộc trò chuyện có nhiều tin nhắn hơn mức PDF này hỗ trợ — chỉ {messages.length} tin
            nhắn đầu tiên được đưa vào file.]
          </Text>
        )}

        {messages.map((message, messageIndex) => {
          const isUser = message.role === "user";
          return (
            <View key={message.id} style={pdfStyles.turn}>
              {/* Nhãn để chung, KHÔNG dùng tên hay email chủ tài khoản: file PDF
                  này là thứ đem gửi cho người khác. */}
              <Text style={pdfStyles.roleLabel}>{isUser ? "Người dùng:" : "NovaChat:"}</Text>
              {/* Trên màn hình (chat-message.tsx) tin nhắn người dùng KHÔNG qua
                  ReactMarkdown, chỉ một <div whitespace-pre-wrap> — chỉ tin nhắn
                  AI mới parse markdown. Parse markdown cho cả hai phía từng khiến
                  "chi phí 5*3*2 = 30" người dùng gõ ra thành "chi phí 32 = 30"
                  trong PDF (5*3*2 bị hiểu thành in nghiêng lồng nhau), và
                  "<Button onClick={x} />" mất trắng vì bị coi là thẻ HTML. Giữ
                  đúng nguyên văn: chỉ in nghiêng, \n là ngắt dòng bắt buộc trong
                  react-pdf nên không cần xử lý thêm. */}
              {isUser ? (
                <Text style={{ ...pdfStyles.paragraph, fontStyle: "italic" }}>
                  {stripEmoji(message.content)}
                </Text>
              ) : (
                renderMarkdown(message.content)
              )}
              {/* Nguồn tra cứu web, cuối câu trả lời — cùng chỗ với trên màn
                  hình và với bản Word. Chỉ TÊN MIỀN: địa chỉ Google trả về là
                  link chuyển tiếp dài loằng ngoằng, giống hệt nhau ở mọi nguồn,
                  in ra giấy thì vừa chiếm chỗ vừa không bấm được. */}
              {message.sources?.length ? (
                <Text style={pdfStyles.placeholder}>
                  Nguồn: {message.sources.map((nguon) => nguon.title).join(", ")}
                </Text>
              ) : null}
              {attachmentDecisions[messageIndex].map((decision, attachmentIndex) => {
                const key = `${message.id}-att-${attachmentIndex}`;

                if (decision.kind === "unsupported") {
                  return (
                    <Text key={key} style={pdfStyles.placeholder}>
                      [Tệp đính kèm không hiển thị được trong PDF: {decision.name}]
                    </Text>
                  );
                }

                if (decision.kind === "text") {
                  return (
                    <View key={key}>
                      <Text style={pdfStyles.placeholder}>[nội dung {decision.name}]</Text>
                      <Text style={pdfStyles.codeBlock}>{decision.text}</Text>
                      {decision.truncated && (
                        <Text style={pdfStyles.placeholder}>
                          [nội dung đã bị cắt bớt: {decision.name}]
                        </Text>
                      )}
                    </View>
                  );
                }

                if (decision.kind === "over-cap") {
                  return (
                    <Text key={key} style={pdfStyles.placeholder}>
                      [Ảnh bị bỏ qua vì PDF đã đạt giới hạn dung lượng: {decision.name}]
                    </Text>
                  );
                }

                return (
                  // Dòng disable phải nằm NGAY TRƯỚC thẻ <Image>, không phải
                  // trước `return`: tách JSX ra nhiều dòng ở bước nhúng bytes đã
                  // đẩy nó lệch một dòng, và eslint vừa báo "disable thừa" vừa
                  // báo lỗi thiếu alt — hai cảnh báo cùng lúc cho cùng một chỗ.
                  // eslint-disable-next-line jsx-a11y/alt-text -- Image là component PDF của @react-pdf/renderer, không phải thẻ <img> HTML, nó không có prop alt.
                  <Image
                    key={key}
                    src={{ data: decision.data, format: decision.format }}
                    style={pdfStyles.image}
                  />
                );
              })}
              {!isUser && <View style={pdfStyles.rule} />}
            </View>
          );
        })}

        {/*
          KHÔNG có số trang ở chân trang, và đây là chủ ý sau khi đo, không phải
          bỏ sót. Muốn đánh số trang thì phải dùng ĐỒNG THỜI `fixed` (để lặp lại
          trên mọi trang) và `render` (để biết số trang hiện tại) trên cùng một
          <Text> — mà đúng cặp đó làm bộ dàn trang của react-pdf 4.6.1 tính ra
          toạ độ vô nghĩa rồi pdfkit ném "unsupported number: -1.8e+21", làm
          HỎNG CẢ FILE PDF chứ không riêng chân trang.

          Đã đo trên 4 đoạn chat thật: `fixed` + `render` hỏng 3/4; `fixed` với
          chữ tĩnh, `render` không `fixed`, và không footer đều 4/4 chạy được.
          Lỗi chỉ hiện khi tài liệu đủ dài để tràn trang, nên đoạn chat ngắn tải
          bình thường còn đoạn dài thì hỏng — người dùng báo đúng hiện tượng đó:
          chat vài lượt tải được, chat thêm thì lỗi.

          Nếu sau này muốn thêm lại: PHẢI thử trên một đoạn chat dài có khối code
          trước khi tin là được, và nhớ rằng chân trang tĩnh (không `render`) thì
          an toàn.
        */}
      </Page>
    </Document>
  );
}
