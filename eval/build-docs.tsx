/**
 * Dựng hai tài liệu mẫu: `npx tsx eval/build-docs.tsx`.
 *
 * ĐỪNG chạy lại sau khi đã có điểm. `so-tay-novachat.docx` ghép từ `docs/*.md`,
 * mà các tệp đó đổi theo thời gian: tài liệu khác thì điểm cũ và mới không còn
 * so được với nhau.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Document as PdfDocument, Image, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow } from "docx";
import sharp from "sharp";
import { PDF_FONT_FAMILY, registerPdfFonts } from "@/lib/pdf/fonts";
import { hotelSlides } from "./hotel";

const DOCS = path.join(import.meta.dirname, "docs");

const styles = StyleSheet.create({
  page: { fontFamily: PDF_FONT_FAMILY },
  background: { position: "absolute", top: 0, left: 0, width: "100%", height: "100%" },
  body: { padding: 48 },
  title: { fontSize: 28, fontWeight: "bold", marginBottom: 24 },
  line: { fontSize: 16, marginBottom: 9 },
});

/** Mỗi trang phủ kín bởi ảnh nền, như slide thật xuất ra PDF (xem `BACKGROUND_SHARE`). */
async function buildSlides() {
  registerPdfFonts();
  const background = await sharp({ create: { width: 480, height: 270, channels: 3, background: "#e8f1ee" } })
    .png()
    .toBuffer();
  const pdf = await renderToBuffer(
    <PdfDocument>
      {hotelSlides().map((slide, index) => (
        <Page key={index} size={[960, 540]} style={styles.page}>
          {/* eslint-disable-next-line jsx-a11y/alt-text -- Image của react-pdf không có alt */}
          <Image src={{ data: background, format: "png" }} style={styles.background} />
          <View style={styles.body}>
            <Text style={styles.title}>{slide.title}</Text>
            {slide.lines.map((line) => (
              <Text key={line} style={styles.line}>{line}</Text>
            ))}
          </View>
        </Page>
      ))}
    </PdfDocument>
  );
  writeFileSync(path.join(DOCS, "so-tay-khach-san.pdf"), pdf);
}

/** Bỏ ký hiệu markdown, giữ chữ. */
function plain(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\(<?[^)]*>?\)/g, "$1")
    .replace(/[*`]/g, "")
    .trim();
}

async function buildWord() {
  const children: (Paragraph | Table)[] = [];
  for (const file of ["docs/chuc-nang.md", "docs/duong-di.md", "docs/deploy-lan-dau.md", "README.md"]) {
    let rows: string[][] = [];
    const flush = () => {
      if (rows.length === 0) return;
      children.push(
        new Table({
          rows: rows.map(
            (cells) => new TableRow({ children: cells.map((cell) => new TableCell({ children: [new Paragraph(cell)] })) })
          ),
        })
      );
      rows = [];
    };
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      if (line.startsWith("|")) {
        if (!/^\|[\s:|-]+\|$/.test(line)) rows.push(line.split("|").slice(1, -1).map(plain));
        continue;
      }
      flush();
      if (plain(line) === "" || line.startsWith("```")) continue;
      const level = line.match(/^(#{1,3}) /)?.[1].length;
      const heading = [undefined, HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3][level ?? 0];
      children.push(new Paragraph({ text: plain(line.replace(/^#+ /, "")), heading }));
    }
    flush();
  }
  writeFileSync(path.join(DOCS, "so-tay-novachat.docx"), await Packer.toBuffer(new Document({ sections: [{ children }] })));
}

async function main() {
  await buildSlides();
  await buildWord();
}

void main();
