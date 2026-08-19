import { Document, Image, Page, Text, View } from "@react-pdf/renderer";
import type { MessageAttachment } from "@/db/schema";
import { pdfStyles } from "./styles";
import { renderMarkdown } from "./markdown-to-pdf";
import { stripEmoji } from "./strip-emoji";

export type PdfMessage = {
  id: string;
  role: string;
  content: string;
  attachments?: MessageAttachment[] | null;
};

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("vi-VN", { dateStyle: "long" }).format(date);
}

/**
 * Trần tổng dung lượng ảnh nhúng trong MỘT file PDF.
 *
 * `attachments.ts` giới hạn 15MB mỗi tin nhắn, nhưng không có gì chặn tổng của cả
 * một đoạn chat dài. `renderToBuffer` giữ toàn bộ file trong bộ nhớ, nên không có
 * trần thì một cuộc trò chuyện nhiều ảnh sẽ giết request mà không ai hiểu vì sao.
 * Thà ra PDF thiếu ảnh còn hơn.
 */
const MAX_EMBEDDED_IMAGE_BYTES = 10 * 1024 * 1024;

// react-pdf chỉ render được hai định dạng này. ACCEPTED_FILE_TYPES cho phép bảy
// loại, nên năm loại còn lại (webp, pdf, txt, markdown, csv) phải có chỗ đứng
// bằng chữ — không được để một tệp lạ làm hỏng cả file PDF.
const RENDERABLE_MEDIA_TYPES = ["image/jpeg", "image/png"];

function dataUrlBytes(url: string) {
  const base64 = url.slice(url.indexOf(",") + 1);
  return Math.floor((base64.length * 3) / 4);
}

type AttachmentDecision =
  | { kind: "unsupported"; name: string }
  | { kind: "over-cap"; name: string }
  | { kind: "image"; url: string };

// Tính trước toàn bộ quyết định (nhúng ảnh / thay bằng chữ) cho MỌI tin nhắn,
// trước khi JSX được dựng. eslint-plugin-react-hooks coi việc gán lại một biến
// từ bên trong callback được JSX tham chiếu là vi phạm tính thuần của render,
// dù ở đây các callback luôn chạy đồng bộ. Gom việc cộng dồn `embeddedBytes`
// vào một hàm thuần, chạy trước và tách khỏi cây JSX, tránh cảnh báo đó mà
// không đổi thứ tự hay kết quả tính trần dung lượng.
function decideAttachments(messages: PdfMessage[]): AttachmentDecision[][] {
  let embeddedBytes = 0;

  return messages.map((message) =>
    (message.attachments ?? []).map((attachment): AttachmentDecision => {
      const name = attachment.filename ?? "tệp đính kèm";

      if (!RENDERABLE_MEDIA_TYPES.includes(attachment.mediaType)) {
        return { kind: "unsupported", name };
      }

      const bytes = dataUrlBytes(attachment.url);
      if (embeddedBytes + bytes > MAX_EMBEDDED_IMAGE_BYTES) {
        return { kind: "over-cap", name };
      }

      embeddedBytes += bytes;
      return { kind: "image", url: attachment.url };
    })
  );
}

export function ChatDocument({
  title,
  createdAt,
  messages,
}: {
  title: string;
  createdAt: Date;
  messages: PdfMessage[];
}) {
  const attachmentDecisions = decideAttachments(messages);

  return (
    <Document title={title} creationDate={createdAt}>
      <Page size="A4" style={pdfStyles.page} wrap>
        <Text style={pdfStyles.docTitle}>{title}</Text>
        <Text style={pdfStyles.docDate}>{formatDate(createdAt)}</Text>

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
              {attachmentDecisions[messageIndex].map((decision, attachmentIndex) => {
                const key = `${message.id}-att-${attachmentIndex}`;

                if (decision.kind === "unsupported") {
                  return (
                    <Text key={key} style={pdfStyles.placeholder}>
                      [Tệp đính kèm không hiển thị được trong PDF: {decision.name}]
                    </Text>
                  );
                }

                if (decision.kind === "over-cap") {
                  return (
                    <Text key={key} style={pdfStyles.placeholder}>
                      [Ảnh bị bỏ qua vì PDF đã đạt giới hạn dung lượng: {decision.name}]
                    </Text>
                  );
                }

                // eslint-disable-next-line jsx-a11y/alt-text -- Image là component PDF của @react-pdf/renderer, không phải thẻ <img> HTML — không có prop alt.
                return <Image key={key} src={decision.url} style={pdfStyles.image} />;
              })}
              {!isUser && <View style={pdfStyles.rule} />}
            </View>
          );
        })}

        <Text
          style={pdfStyles.pageNumber}
          render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`}
          fixed
        />
      </Page>
    </Document>
  );
}
