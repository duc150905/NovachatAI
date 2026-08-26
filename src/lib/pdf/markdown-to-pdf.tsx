import type { ReactElement, ReactNode } from "react";
import { Text, View } from "@react-pdf/renderer";
import type { RootContent, PhrasingContent } from "mdast";
import {
  collectDefinitions,
  emptyDefinitions,
  parseMarkdown,
  type Definitions,
} from "@/lib/markdown/parse-markdown";
import { pdfStyles } from "./styles";
import { PDF_MONO_FONT_FAMILY } from "./fonts";
import { texToText } from "@/lib/markdown/tex-to-text";
import { stripEmoji } from "./strip-emoji";

/**
 * Ngân sách ký tự/dòng cho khối code — tự bẻ dòng THEO TRỤC NGANG trước khi
 * đưa chữ cho <Text>, thay vì để react-pdf tự lo (xem wrapCodeText bên dưới
 * để biết lý do không dựa được vào bộ dàn trang mặc định). Tính từ hình học
 * thật, không phải đoán:
 *
 *   - A4 rộng 595.28pt (PAGE_SIZES.A4 trong @react-pdf/pdfkit).
 *   - pdfStyles.page.paddingHorizontal = 48 (styles.ts), hai bên → còn
 *     595.28 - 48*2 = 499.28pt bề ngang cho nội dung trang.
 *   - pdfStyles.codeBlock.padding = 8 (styles.ts), bốn phía → còn
 *     499.28 - 8*2 = 483.28pt bề ngang thật cho chữ trong khối code.
 *   - Noto Sans Mono là font đơn cách: đo bằng fontTools trên chính file
 *     public/fonts/NotoSansMono-Regular.ttf cho thấy MỌI glyph thử (chữ, số,
 *     dấu ngoặc, ký tự tiếng Việt có dấu) đều rộng đúng 600/1000 em. Vì đơn
 *     cách, con số 0.6 ĐÚNG cho mọi ký tự, không phải trung bình ước lượng như
 *     sẽ phải làm với một font tỷ lệ. (Courier cũng là 0.6 nên khi đổi từ
 *     Courier sang font này, ngân sách ký tự không đổi — nhưng Courier đã bị
 *     loại vì không có ký tự tiếng Việt, xem fonts.ts.)
 *   - pdfStyles.codeBlock.fontSize = 9.5 (styles.ts) → mỗi ký tự rộng
 *     9.5 * 0.6 = 5.7pt.
 *   - Ngân sách = floor(483.28 / 5.7) = 84 ký tự/dòng.
 *
 * Ba con số 48 / 8 / 9.5 được chép lại từ styles.ts thay vì đọc trực tiếp
 * `pdfStyles.page.paddingHorizontal` v.v. vì kiểu của chúng trong react-pdf
 * là `number | string | undefined` (giá trị CSS-like) — ép kiểu về number ở
 * đây chỉ để nhân chia sẽ cần bỏ qua an toàn kiểu, rối hơn là lợi. Đổi giá
 * trị nào trong ba style đó ở styles.ts thì phải sửa lại các hằng số dưới
 * đây theo, không có kiểm tra tự động nào bắt lỗi lệch pha này.
 *
 * CHỈ đúng cho khối code Ở CẤP NGOÀI CÙNG. Lồng trong blockquote (thêm
 * paddingLeft 10 + borderLeftWidth 3) hay list (cột listBullet rộng 16) thì
 * bề ngang thật còn hẹp hơn ngân sách này giả định — code lồng trong hai chỗ
 * đó hiếm gặp và không phải trường hợp finding này yêu cầu xử lý, nhưng nó là
 * một giới hạn còn sót lại, không phải đã được chứng minh an toàn.
 */
const A4_WIDTH_PT = 595.28;
const PAGE_HORIZONTAL_PADDING_PT = 48; // pdfStyles.page.paddingHorizontal
const CODE_BLOCK_PADDING_PT = 8; // pdfStyles.codeBlock.padding
const CODE_FONT_SIZE_PT = 9.5; // pdfStyles.codeBlock.fontSize
const MONO_ADVANCE_PER_EM = 0.6; // đo từ NotoSansMono-Regular.ttf, xem comment trên
const CODE_CONTENT_WIDTH_PT =
  A4_WIDTH_PT - PAGE_HORIZONTAL_PADDING_PT * 2 - CODE_BLOCK_PADDING_PT * 2;
const CODE_CHAR_WIDTH_PT = CODE_FONT_SIZE_PT * MONO_ADVANCE_PER_EM;
const CODE_LINE_CHAR_BUDGET = Math.floor(CODE_CONTENT_WIDTH_PT / CODE_CHAR_WIDTH_PT);

/**
 * Bẻ dòng THẬT (chèn "\n") cho text của khối code trước khi đưa cho <Text>.
 *
 * Vòng sửa trước đã chặn việc mất nội dung THEO CHIỀU DỌC (`wrap` cho phép
 * View ngắt sang trang mới). Nhưng bộ dàn trang mặc định của react-pdf chỉ
 * bẻ dòng ở khoảng trắng hoặc điểm hyphenation trong TỪNG "từ" nó tự nhận
 * diện — một dòng nguồn dài không hề có khoảng trắng (JSON minify, base64,
 * URL dài) là MỘT "từ" duy nhất theo mắt nó, nên không có chỗ nào để tự bẻ
 * và toàn bộ dòng đó tràn thẳng ra ngoài mép phải trang, bị cắt — mất nội
 * dung THEO CHIỀU NGANG, một trục khác nhưng cùng bản chất với lỗi trước.
 *
 * Tự bẻ trước, đơn giản là chia đều theo CODE_LINE_CHAR_BUDGET ký tự — kể cả
 * giữa một token không có khoảng trắng, đúng kiểu một terminal làm khi dòng
 * dài hơn bề rộng cửa sổ. Không chèn ký tự nào (không hyphen, không dấu nối)
 * — chỉ chèn "\n" thật, nên ghép các dòng lại (`split("\n").join("")`) luôn
 * cho ra đúng nguyên văn gốc.
 */
function wrapCodeText(value: string): string {
  return value
    .split("\n")
    .map((line) => {
      if (line.length <= CODE_LINE_CHAR_BUDGET) return line;
      const chunks: string[] = [];
      for (let i = 0; i < line.length; i += CODE_LINE_CHAR_BUDGET) {
        chunks.push(line.slice(i, i + CODE_LINE_CHAR_BUDGET));
      }
      return chunks.join("\n");
    })
    .join("\n");
}

/**
 * `linkReference`/`imageReference` (`[trang chủ][hp]`) chỉ có `identifier`,
 * URL thật nằm ở một node `definition` riêng — thường ở cuối tài liệu, có thể
 * lồng trong blockquote/list. Phải gom hết `definition`/`footnoteDefinition`
 * trong TOÀN cây trước khi dựng, vì thứ tự xuất hiện trong markdown không đảm
 * bảo definition đứng trước chỗ dùng nó.
 */
/**
 * Dựng phần chữ nội dòng. Trả về ReactNode chứ không phải phần tử khối, vì
 * react-pdf chỉ cho lồng Text trong Text — bọc bằng View ở đây sẽ cắt đứt dòng
 * chảy của câu và làm ngắt dòng sai chỗ.
 */
function inline(nodes: PhrasingContent[], key: string, defs: Definitions): ReactNode[] {
  return nodes.map((node, index) => {
    const k = `${key}-${index}`;
    switch (node.type) {
      case "text":
        // Bỏ emoji ở ĐÚNG node "text" — không đụng vào node "code" (khối code
        // giữ nguyên để không phá thụt lề) và không đụng cấu trúc markdown
        // (link, danh sách...), chỉ chữ hiển thị mới bị lọc.
        return stripEmoji(node.value);
      case "strong":
        return (
          <Text key={k} style={{ fontWeight: "bold" }}>
            {inline(node.children, k, defs)}
          </Text>
        );
      case "emphasis":
        return (
          <Text key={k} style={{ fontStyle: "italic" }}>
            {inline(node.children, k, defs)}
          </Text>
        );
      case "delete":
        return (
          <Text key={k} style={{ textDecoration: "line-through" }}>
            {inline(node.children, k, defs)}
          </Text>
        );
      case "inlineCode":
        // Dùng font đơn cách cùng lý do với pdfStyles.codeBlock (styles.ts):
        // không đặt thì code nội dòng kế thừa font chữ thường, khác hẳn
        // font-mono trên màn hình.
        //
        // fontStyle "normal" là BẮT BUỘC, không phải cho đẹp: `code` nằm trong
        // một cụm *in nghiêng* sẽ kế thừa fontStyle italic từ thẻ Text bọc
        // ngoài (case "emphasis" ở trên), rồi xin họ font NotoSansMono bản
        // nghiêng — thứ không tồn tại. Noto Sans Mono không có bản nghiêng để
        // mà đăng ký, và react-pdf không rơi về bản thường: nó ném
        // "Could not resolve font for NotoSansMono, fontWeight 400, fontStyle
        // italic" và KHÔNG sinh ra file nào, tức cả bản xuất PDF hỏng vì đúng
        // một dấu sao trong một tin nhắn.
        //
        // Ghim thẳng ở đây thay vì tránh trong lúc dựng cây: nghiêng hay không
        // là chuyện của người viết markdown, còn code nội dòng thì chưa bao giờ
        // nên nghiêng — trên màn hình nó cũng đang không nghiêng.
        return (
          <Text
            key={k}
            style={{
              backgroundColor: "#f4f4f5",
              fontSize: 9.5,
              fontFamily: PDF_MONO_FONT_FAMILY,
              fontStyle: "normal",
            }}
          >
            {node.value}
          </Text>
        );
      // react-pdf không vẽ được toán, nên đổi công thức sang chữ đọc được và
      // dựng như code nội dòng. Thiếu nhánh này thì node math rơi xuống default
      // và biến mất khỏi bản PDF — mất hẳn thông tin, tệ hơn in ra thô.
      case "inlineMath":
        return (
          <Text
            key={k}
            style={{
              backgroundColor: "#f4f4f5",
              fontSize: 9.5,
              fontFamily: PDF_MONO_FONT_FAMILY,
              fontStyle: "normal",
            }}
          >
            {texToText(node.value)}
          </Text>
        );
      case "link":
        // In kèm URL trong ngoặc: PDF không bấm được như trang web, nên giấu địa
        // chỉ đi là làm mất hẳn thông tin.
        return (
          <Text key={k}>
            {inline(node.children, k, defs)}
            <Text style={{ color: "#555555" }}> ({node.url})</Text>
          </Text>
        );
      case "image":
        // Không tự tải ảnh từ xa vào PDF (spec loại bỏ việc này) — in tên
        // (alt) và địa chỉ, cùng dạng với "link" ở trên, để không mất thông tin.
        return (
          <Text key={k}>
            {stripEmoji(node.alt ?? "")}
            <Text style={{ color: "#555555" }}> ({node.url})</Text>
          </Text>
        );
      case "imageReference": {
        // `![alt][id]` — url thật nằm ở definition cùng identifier, có thể ở
        // bất cứ đâu trong tài liệu (xem collectDefinitions). Không có
        // definition khớp thì vẫn in chữ alt, không được bỏ trắng.
        const def = defs.links.get(node.identifier);
        const alt = stripEmoji(node.alt ?? "");
        if (!def) return <Text key={k}>{alt}</Text>;
        return (
          <Text key={k}>
            {alt}
            <Text style={{ color: "#555555" }}> ({def.url})</Text>
          </Text>
        );
      }
      case "linkReference": {
        // `[chữ][id]` — như trên nhưng có children (chữ hiển thị) thay vì alt.
        // Đây là trường hợp tệ nhất khi bị rơi vào default: mất luôn cả chữ
        // hiển thị lẫn url, ví dụ "Xem [trang chủ][hp] nhé." ra "Xem  nhé.".
        const def = defs.links.get(node.identifier);
        const content = inline(node.children, k, defs);
        if (!def) return <Text key={k}>{content}</Text>;
        return (
          <Text key={k}>
            {content}
            <Text style={{ color: "#555555" }}> ({def.url})</Text>
          </Text>
        );
      }
      case "footnoteReference":
        // Đánh dấu tại chỗ chú thích được nhắc tới; nội dung thật in ở cuối
        // khối chứa nó, tại node "footnoteDefinition" tương ứng (xem blocks()).
        return (
          <Text key={k} style={{ fontSize: 8 }}>
            [^{node.identifier}]
          </Text>
        );
      case "break":
        return "\n";
      default:
        // Chỉ còn "html" (thẻ HTML thô trong markdown) rơi tới đây — cố tình
        // bỏ qua: PDF không có DOM để mà chèn HTML vào, và in nguyên văn thẻ
        // ra sẽ trông như lỗi hơn là im lặng bỏ nó đi.
        return null;
    }
  });
}

function blocks(nodes: RootContent[], key: string, defs: Definitions): ReactElement[] {
  const out: ReactElement[] = [];

  nodes.forEach((node, index) => {
    const k = `${key}-${index}`;
    switch (node.type) {
      case "paragraph":
        out.push(
          <Text key={k} style={pdfStyles.paragraph}>
            {inline(node.children, k, defs)}
          </Text>
        );
        break;
      case "heading": {
        const style =
          node.depth === 1
            ? pdfStyles.heading1
            : node.depth === 2
              ? pdfStyles.heading2
              : pdfStyles.heading3;
        out.push(
          <Text key={k} style={style}>
            {inline(node.children, k, defs)}
          </Text>
        );
        break;
      }
      // Công thức đứng riêng một khối: dựng như một khối code một dòng. Tách
      // khỏi văn xuôi để vẫn nhìn ra là công thức, dù không vẽ được toán thật.
      case "math":
        return (
          <View key={k} style={pdfStyles.codeBlock}>
            <Text>{texToText(node.value)}</Text>
          </View>
        );
      case "code":
        // Từng cấm ngắt trang khi khối có ≤30 dòng NGUỒN, để không bị xé đôi.
        // Nhưng số dòng nguồn không phải là chiều cao thật sau khi hiển thị:
        // một blob JSON minify nằm trên đúng MỘT dòng nguồn (0 ký tự xuống
        // dòng) vẫn có thể cao hơn cả trang sau khi react-pdf tự bẻ dòng theo
        // bề rộng — wrap={false} khi đó khiến nó vẽ đè lên trang hiện tại và
        // phần thừa bị cắt mất ở mép giấy, chỉ có một console.warn báo lại.
        // Mất nội dung không bao giờ chấp nhận được, kể cả để đổi lấy việc
        // không xé đôi một khối ngắn — nên luôn cho phép ngắt trang.
        out.push(
          <View key={k} style={pdfStyles.codeBlock} wrap>
            <Text>{wrapCodeText(node.value)}</Text>
          </View>
        );
        break;
      case "blockquote":
        out.push(
          <View key={k} style={pdfStyles.blockquote}>
            {blocks(node.children, k, defs)}
          </View>
        );
        break;
      case "list":
        node.children.forEach((item, itemIndex) => {
          // "•" cho danh sách thường; ordered thì đánh số. Với checklist
          // (`- [x]`/`- [ ]`), remark-gfm gán `checked` true/false (còn danh
          // sách thường thì `null`) — trước đây cả hai ra cùng một bullet "•"
          // nên việc đã xong và chưa xong nhìn giống hệt nhau. Dùng "[x]"/"[ ]"
          // (đúng cú pháp nguồn, không phải ký hiệu Unicode) để chắc chắn có
          // glyph trong Noto Sans, không lặp lại kiểu lỗi thiếu glyph ở emoji.
          const marker = node.ordered
            ? `${(node.start ?? 1) + itemIndex}.`
            : item.checked === true
              ? "[x]"
              : item.checked === false
                ? "[ ]"
                : "•";
          out.push(
            <View key={`${k}-${itemIndex}`} style={pdfStyles.listItem}>
              <Text style={pdfStyles.listBullet}>{marker}</Text>
              <View style={pdfStyles.listContent}>
                {blocks(item.children, `${k}-${itemIndex}`, defs)}
              </View>
            </View>
          );
        });
        break;
      case "table":
        // react-pdf không có thẻ bảng, nên bảng là flexbox dựng tay: mỗi hàng một
        // View ngang, mỗi ô chia đều. Không đo được nội dung như trình duyệt nên
        // cột luôn bằng nhau — chấp nhận được cho một tài liệu.
        out.push(
          <View key={k} style={pdfStyles.table}>
            {node.children.map((row, rowIndex) => (
              <View key={`${k}-r${rowIndex}`} style={pdfStyles.tableRow}>
                {row.children.map((cell, cellIndex) => (
                  <Text
                    key={`${k}-r${rowIndex}-c${cellIndex}`}
                    style={rowIndex === 0 ? pdfStyles.tableHeaderCell : pdfStyles.tableCell}
                  >
                    {inline(cell.children, `${k}-r${rowIndex}-c${cellIndex}`, defs)}
                  </Text>
                ))}
              </View>
            ))}
          </View>
        );
        break;
      case "thematicBreak":
        out.push(<View key={k} style={pdfStyles.rule} />);
        break;
      case "footnoteDefinition":
        // Nội dung thật của một chú thích — điểm neo ("[^id]") được in ở chỗ
        // dùng, xem case "footnoteReference" trong inline(). Dùng lại style
        // blockquote để phân biệt với đoạn văn thường, không cần style riêng.
        out.push(
          <View key={k} style={pdfStyles.blockquote}>
            <Text style={{ fontSize: 9, fontWeight: "bold", color: "#555555" }}>
              [^{node.identifier}]
            </Text>
            {blocks(node.children, k, defs)}
          </View>
        );
        break;
      case "definition":
        // Vô hình theo đúng thiết kế của markdown: đây chỉ là chỗ khai báo url
        // cho linkReference/imageReference dùng (đã gom ở collectDefinitions
        // trước khi dựng cây), bản thân nó không in ra gì. Khai rõ case rỗng
        // ở đây thay vì để rơi xuống default, để default không còn là nơi mọi
        // loại node lạ lặng lẽ biến mất.
        break;
      default:
        // Chỉ còn "html" (khối HTML thô) và "yaml"/"toml" (front matter,
        // remark-parse mặc định không tạo ra khi không có plugin front-matter)
        // rơi tới đây — cùng lý do bỏ qua "html" như trong inline(): PDF không
        // có DOM để chèn.
        break;
    }
  });

  return out;
}

export function renderMarkdown(markdown: string): ReactElement[] {
  const root = parseMarkdown(markdown);
  const defs = emptyDefinitions();
  collectDefinitions(root.children, defs);
  return blocks(root.children, "md", defs);
}
