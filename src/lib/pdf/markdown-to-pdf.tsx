import type { ReactElement, ReactNode } from "react";
import { Text, View } from "@react-pdf/renderer";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import type { Definition, Root, RootContent, PhrasingContent } from "mdast";
import { pdfStyles } from "./styles";
import { stripEmoji } from "./strip-emoji";

/**
 * Dùng ĐÚNG bộ parser mà react-markdown dùng trên màn hình (unified +
 * remark-parse + remark-gfm). Nếu bản PDF tự parse bằng cách khác, hai bản sẽ
 * hiểu cùng một đoạn markdown theo hai kiểu, và không có gì báo cho ta biết.
 */
function parse(markdown: string): Root {
  return unified().use(remarkParse).use(remarkGfm).parse(markdown) as Root;
}

/**
 * `linkReference`/`imageReference` (`[trang chủ][hp]`) chỉ có `identifier`,
 * URL thật nằm ở một node `definition` riêng — thường ở cuối tài liệu, có thể
 * lồng trong blockquote/list. Phải gom hết `definition`/`footnoteDefinition`
 * trong TOÀN cây trước khi dựng, vì thứ tự xuất hiện trong markdown không đảm
 * bảo definition đứng trước chỗ dùng nó.
 */
type Definitions = {
  links: Map<string, Definition>;
  footnotes: Map<string, RootContent[]>;
};

function collectDefinitions(nodes: RootContent[], defs: Definitions): void {
  for (const node of nodes) {
    switch (node.type) {
      case "definition":
        defs.links.set(node.identifier, node);
        break;
      case "footnoteDefinition":
        defs.footnotes.set(node.identifier, node.children);
        collectDefinitions(node.children, defs);
        break;
      case "blockquote":
        collectDefinitions(node.children, defs);
        break;
      case "list":
        node.children.forEach((item) => collectDefinitions(item.children, defs));
        break;
      default:
        break;
    }
  }
}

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
        // fontFamily: "Courier" cùng lý do với pdfStyles.codeBlock (styles.ts)
        // — không có nó thì code nội dòng ra chữ thường NotoSans thay vì đơn
        // cách, khác hẳn font-mono trên màn hình.
        return (
          <Text key={k} style={{ backgroundColor: "#f4f4f5", fontSize: 9.5, fontFamily: "Courier" }}>
            {node.value}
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
            <Text>{node.value}</Text>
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
  const root = parse(markdown);
  const defs: Definitions = { links: new Map(), footnotes: new Map() };
  collectDefinitions(root.children, defs);
  return blocks(root.children, "md", defs);
}
