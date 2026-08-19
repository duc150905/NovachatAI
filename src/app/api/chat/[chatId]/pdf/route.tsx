import { Document, Page, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { PDF_FONT_FAMILY, registerPdfFonts } from "@/lib/pdf/fonts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  registerPdfFonts();

  const buffer = await renderToBuffer(
    <Document>
      <Page size="A4" style={{ fontFamily: PDF_FONT_FAMILY, padding: 48 }}>
        <View>
          <Text>Kiểm tra dấu tiếng Việt: ệ ỉ ữ ơ ă Đ đ ườ ạ</Text>
          <Text style={{ fontWeight: "bold" }}>Chữ đậm: Trò chuyện thông minh</Text>
          <Text style={{ fontStyle: "italic" }}>Chữ nghiêng: Người dùng hỏi gì đó</Text>
        </View>
      </Page>
    </Document>
  );

  return new Response(new Uint8Array(buffer), {
    headers: { "Content-Type": "application/pdf" },
  });
}
