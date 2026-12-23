import { describe, expect, it } from "vitest";
import {
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
} from "docx";
import { extractDocxImages, extractDocxText } from "@/lib/docx-text";
import { prepareForModel } from "@/lib/attachment-bytes";
import { DOCX_MEDIA_TYPE } from "@/lib/docx-text";

/**
 * Bóc chữ khỏi tệp .docx do người dùng nạp lên.
 *
 * VÌ SAO PHẢI BÓC thay vì gửi thẳng: tài liệu Gemini ghi kiểu tài liệu được hỗ
 * trợ là `application/pdf` và `text/plain`. DOCX chỉ chạy như hành vi KHÔNG
 * được tài liệu hoá. Dự án này đã trả giá một lần cho việc tin vào thứ không
 * viết ra (xem models.ts, `gemini-2.5-flash-lite` có trong dashboard lẫn danh
 * sách API nhưng gọi thật thì 404).
 */

async function docxWith(children: (Paragraph | Table)[]): Promise<Buffer> {
  return Packer.toBuffer(new Document({ sections: [{ children }] }));
}

describe("extractDocxText", () => {
  it("giữ đúng thứ tự đoạn và gộp các run trong cùng một đoạn", async () => {
    const buffer = await docxWith([
      new Paragraph({ text: "Bao cao thang 9", heading: HeadingLevel.HEADING_1 }),
      new Paragraph({
        children: [
          new TextRun("Dong dau tien. "),
          new TextRun({ text: "Chu in dam", bold: true }),
          new TextRun(" va phan con lai."),
        ],
      }),
    ]);

    const text = await extractDocxText(buffer);

    expect(text).toBe("Bao cao thang 9\nDong dau tien. Chu in dam va phan con lai.");
  });

  /**
   * Tiếng Việt là bộ dò giả định ASCII đáng tin nhất của dự án này — cùng lý do
   * đã làm hỏng bộ tô màu code và font PDF trước đây.
   */
  it("giữ nguyên dấu tiếng Việt", async () => {
    const buffer = await docxWith([
      new Paragraph({ text: "Đức ở Đà Nẵng, nghiên cứu kỹ thuật." }),
    ]);

    expect(await extractDocxText(buffer)).toBe("Đức ở Đà Nẵng, nghiên cứu kỹ thuật.");
  });

  /**
   * Nội dung trong `<w:t>` được escape theo luật XML. Không giải mã thì người
   * đọc thấy `&amp;` thay vì `&`, và một tài liệu đầy công thức sẽ đầy rác.
   */
  it("giải mã thực thể XML", async () => {
    const buffer = await docxWith([
      new Paragraph({ text: 'a < b && c > d, "trích dẫn"' }),
    ]);

    expect(await extractDocxText(buffer)).toBe('a < b && c > d, "trích dẫn"');
  });

  it("đoạn trống vẫn là một dòng, không bị nuốt mất", async () => {
    const buffer = await docxWith([
      new Paragraph({ text: "Tren" }),
      new Paragraph({ text: "" }),
      new Paragraph({ text: "Duoi" }),
    ]);

    expect(await extractDocxText(buffer)).toBe("Tren\n\nDuoi");
  });

  /**
   * Tệp hỏng hoặc không phải docx thì trả null để chỗ gọi lui về nhánh
   * chỉ-ghi-tên — KHÔNG ném lỗi, vì một tệp lạ không được phép làm hỏng cả lượt
   * chat hay cả bản xuất.
   */
  it("không phải docx thì trả null, không ném lỗi", async () => {
    expect(await extractDocxText(Buffer.from("day khong phai zip"))).toBeNull();
  });

  it("zip hợp lệ nhưng không có word/document.xml thì trả null", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("hello.txt", "khong phai docx");
    const buffer = Buffer.from(await zip.generateAsync({ type: "nodebuffer" }));

    expect(await extractDocxText(buffer)).toBeNull();
  });

  it("tài liệu rỗng trả về chuỗi rỗng, không phải null", async () => {
    const buffer = await docxWith([new Paragraph({ text: "" })]);
    expect(await extractDocxText(buffer)).toBe("");
  });
});

describe("extractDocxText — bảng", () => {
  function cell(text: string) {
    return new TableCell({ children: [new Paragraph({ text })] });
  }

  /**
   * Ô bảng trong .docx cũng chứa `<w:p>` y như đoạn văn thường. Gom `<w:p>` một
   * cách mù quáng thì bảng biến thành một chuỗi dòng rời rạc: chữ còn nguyên
   * nhưng không còn biết đâu là ô, đâu là đoạn văn — với một bảng điểm hay bảng
   * số liệu thì đó là mất sạch ý nghĩa.
   */
  it("giữ được hàng và cột, không trộn lẫn với đoạn văn", async () => {
    const buffer = await docxWith([
      new Paragraph({ text: "Bang diem:" }),
      new Table({
        rows: [
          new TableRow({ children: [cell("ho ten"), cell("mon"), cell("diem")] }),
          new TableRow({ children: [cell("Duc"), cell("Web"), cell("9.0")] }),
        ],
      }),
      new Paragraph({ text: "Het bang." }),
    ]);

    const text = await extractDocxText(buffer);

    expect(text).toBe(
      ["Bang diem:", "| ho ten | mon | diem |", "| Duc | Web | 9.0 |", "Het bang."].join("\n")
    );
  });

  it("ô rỗng vẫn giữ chỗ để cột không lệch", async () => {
    const buffer = await docxWith([
      new Table({
        rows: [new TableRow({ children: [cell("a"), cell(""), cell("c")] })],
      }),
    ]);

    expect(await extractDocxText(buffer)).toBe("| a |  | c |");
  });
});

describe("extractDocxText — danh sách", () => {
  /**
   * Gạch đầu dòng nằm ở `numbering.xml`, không nằm trong chữ. Không đánh dấu
   * thì một danh sách năm mục trông y hệt năm đoạn văn rời.
   */
  it("đánh dấu mục danh sách bằng gạch đầu dòng", async () => {
    const buffer = await Packer.toBuffer(
      new Document({
        numbering: {
          config: [
            {
              reference: "ds",
              levels: [{ level: 0, format: "bullet", text: "•", alignment: "left" }],
            },
          ],
        },
        sections: [
          {
            children: [
              new Paragraph({ text: "Muc mot", numbering: { reference: "ds", level: 0 } }),
              new Paragraph({ text: "Muc hai", numbering: { reference: "ds", level: 0 } }),
              new Paragraph({ text: "Doan thuong" }),
            ],
          },
        ],
      })
    );

    expect(await extractDocxText(buffer)).toBe("- Muc mot\n- Muc hai\nDoan thuong");
  });
});

describe("extractDocxText — phần nằm ngoài thân tài liệu", () => {
  /**
   * Đầu trang, chân trang và chú thích KHÔNG nằm trong `word/document.xml` —
   * chúng là những tệp riêng trong gói zip. Chỉ đọc thân tài liệu là bỏ sót
   * đúng những chỗ người ta hay đặt tên đề tài, tên cơ quan, số hiệu văn bản.
   */
  it("lấy cả đầu trang và chân trang", async () => {
    const buffer = await Packer.toBuffer(
      new Document({
        sections: [
          {
            headers: { default: new Header({ children: [new Paragraph("Truong DH ABC")] }) },
            footers: { default: new Footer({ children: [new Paragraph("Trang 1")] }) },
            children: [new Paragraph("Noi dung chinh")],
          },
        ],
      })
    );

    const text = (await extractDocxText(buffer))!;

    expect(text).toContain("Noi dung chinh");
    expect(text).toContain("Truong DH ABC");
    expect(text).toContain("Trang 1");
    // Phải có nhãn, nếu không model không biết dòng đó là đầu trang hay là câu
    // đầu của tài liệu.
    expect(text).toContain("[Đầu trang]");
    expect(text).toContain("[Chân trang]");
  });

  it("lấy cả chú thích cuối trang", async () => {
    const buffer = await Packer.toBuffer(
      new Document({
        footnotes: { 1: { children: [new Paragraph("Nguon: bao cao noi bo")] } },
        sections: [
          {
            children: [
              new Paragraph({ children: [new TextRun("Cau co chu thich")] }),
            ],
          },
        ],
      })
    );

    const text = (await extractDocxText(buffer))!;

    expect(text).toContain("Nguon: bao cao noi bo");
    expect(text).toContain("[Chú thích]");
  });

  /**
   * `footnotes.xml` luôn chứa hai mục kỹ thuật (`separator` và
   * `continuationSeparator`) — chúng là đường kẻ ngăn cách, không phải chú
   * thích. Đưa chúng vào là rải dòng rỗng vô nghĩa vào tài liệu.
   */
  it("bỏ qua mục ngăn cách kỹ thuật trong footnotes", async () => {
    const buffer = await Packer.toBuffer(
      new Document({ sections: [{ children: [new Paragraph("Chi co than bai")] }] })
    );

    const text = (await extractDocxText(buffer))!;

    // Tài liệu không có chú thích thật nào thì KHÔNG được mọc ra mục "[Chú thích]".
    expect(text).not.toContain("[Chú thích]");
    expect(text.trim()).toBe("Chi co than bai");
  });
});

describe("docx đi tới model và tới bản xuất", () => {
  async function sample() {
    return docxWith([
      new Paragraph({ text: "Bao cao ky thuat" }),
      new Table({
        rows: [
          new TableRow({
            children: [
              new TableCell({ children: [new Paragraph({ text: "muc" })] }),
              new TableCell({ children: [new Paragraph({ text: "gia tri" })] }),
            ],
          }),
        ],
      }),
    ]);
  }

  /**
   * Điểm cốt lõi: model KHÔNG nhận tệp .docx, nó nhận CHỮ đã bóc ra, khai là
   * `text/plain`. Đó là kiểu tài liệu Gemini có cam kết hỗ trợ; khả năng đọc
   * DOCX chỉ tồn tại như hành vi không được ghi trong tài liệu nào.
   */
  it("model nhận chữ đã bóc, khai là text/plain", async () => {
    const prepared = await prepareForModel(await sample(), DOCX_MEDIA_TYPE);

    expect(prepared).not.toBeNull();
    expect(prepared!.mediaType).toBe("text/plain");
    const text = prepared!.data.toString("utf8");
    expect(text).toContain("Bao cao ky thuat");
    // Bảng vẫn giữ được hình dạng hàng/cột.
    expect(text).toContain("| muc | gia tri |");
  });

  it("mọi kiểu khác đi qua nguyên vẹn, không đụng vào", async () => {
    const pdf = Buffer.from("%PDF-1.4");
    const prepared = await prepareForModel(pdf, "application/pdf");

    expect(prepared!.mediaType).toBe("application/pdf");
    expect(prepared!.data.equals(pdf)).toBe(true);
  });

  it("docx hỏng thì trả null để file part bị bỏ hẳn", async () => {
    expect(await prepareForModel(Buffer.from("khong phai docx"), DOCX_MEDIA_TYPE)).toBeNull();
  });
});

describe("extractDocxImages", () => {
  /**
   * MỘT TÀI LIỆU WORD CÓ THỂ KHÔNG CÓ CHỮ NÀO.
   *
   * Người dùng thật gửi lên một tệp 843 KB: `document.xml` chỉ 7.996 byte, một
   * đoạn văn, KHÔNG có `<w:t>` nào, và năm `<w:drawing>`. Toàn bộ nội dung là
   * năm tấm JPEG dán vào — ảnh chụp hoặc bản scan.
   *
   * Bóc chữ ra đúng 25 ký tự "[ảnh][ảnh][ảnh][ảnh][ảnh]", model nhận một chuỗi
   * vô nghĩa và trả lời "bạn chưa đính kèm tệp Word nào". Muốn model đọc được
   * TOÀN BỘ tài liệu thì ảnh bên trong cũng phải đi lên — Gemini đọc ảnh được.
   */
  it("lấy được ảnh nhúng trong tài liệu", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", "<w:document><w:body><w:p/></w:body></w:document>");
    zip.folder("word/media")!.file("image1.jpeg", Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
    zip.folder("word/media")!.file("image2.png", Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const buffer = Buffer.from(await zip.generateAsync({ type: "nodebuffer" }));

    const images = await extractDocxImages(buffer);

    expect(images).toHaveLength(2);
    expect(images.map((i) => i.mediaType).sort()).toEqual(["image/jpeg", "image/png"]);
  });

  /**
   * Word nhúng cả EMF/WMF — định dạng metafile của Windows mà không model nào
   * đọc được. Gửi lên chỉ tốn băng thông và hạn mức.
   */
  it("bỏ qua định dạng model không đọc được", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", "<w:document><w:body><w:p/></w:body></w:document>");
    zip.folder("word/media")!.file("image1.emf", Buffer.from([1, 2, 3]));
    zip.folder("word/media")!.file("image2.wmf", Buffer.from([1, 2, 3]));
    const buffer = Buffer.from(await zip.generateAsync({ type: "nodebuffer" }));

    expect(await extractDocxImages(buffer)).toHaveLength(0);
  });

  it("tài liệu không có ảnh thì trả mảng rỗng", async () => {
    const buffer = await docxWith([new Paragraph({ text: "chi co chu" })]);
    expect(await extractDocxImages(buffer)).toHaveLength(0);
  });

  it("tệp hỏng thì trả mảng rỗng, không ném lỗi", async () => {
    expect(await extractDocxImages(Buffer.from("khong phai zip"))).toHaveLength(0);
  });
});
