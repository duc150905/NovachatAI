import { Document, Page, Text, View } from "@react-pdf/renderer";
import { pdfStyles } from "./styles";
import { renderMarkdown } from "./markdown-to-pdf";

export type PdfMessage = { id: string; role: string; content: string };

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("vi-VN", { dateStyle: "long" }).format(date);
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
  return (
    <Document title={title} creationDate={createdAt}>
      <Page size="A4" style={pdfStyles.page} wrap>
        <Text style={pdfStyles.docTitle}>{title}</Text>
        <Text style={pdfStyles.docDate}>{formatDate(createdAt)}</Text>

        {messages.map((message) => {
          const isUser = message.role === "user";
          return (
            <View key={message.id} style={pdfStyles.turn}>
              {/* Nhãn để chung, KHÔNG dùng tên hay email chủ tài khoản: file PDF
                  này là thứ đem gửi cho người khác. */}
              <Text style={pdfStyles.roleLabel}>{isUser ? "Người dùng:" : "NovaChat:"}</Text>
              {renderMarkdown(message.content, isUser)}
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
