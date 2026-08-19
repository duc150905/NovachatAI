import type { ReactElement, ReactNode } from "react";
import { Text, View } from "@react-pdf/renderer";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import type { Root, RootContent, PhrasingContent } from "mdast";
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
 * Dựng phần chữ nội dòng. Trả về ReactNode chứ không phải phần tử khối, vì
 * react-pdf chỉ cho lồng Text trong Text — bọc bằng View ở đây sẽ cắt đứt dòng
 * chảy của câu và làm ngắt dòng sai chỗ.
 */
function inline(nodes: PhrasingContent[], key: string): ReactNode[] {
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
            {inline(node.children, k)}
          </Text>
        );
      case "emphasis":
        return (
          <Text key={k} style={{ fontStyle: "italic" }}>
            {inline(node.children, k)}
          </Text>
        );
      case "delete":
        return (
          <Text key={k} style={{ textDecoration: "line-through" }}>
            {inline(node.children, k)}
          </Text>
        );
      case "inlineCode":
        return (
          <Text key={k} style={{ backgroundColor: "#f4f4f5", fontSize: 9.5 }}>
            {node.value}
          </Text>
        );
      case "link":
        // In kèm URL trong ngoặc: PDF không bấm được như trang web, nên giấu địa
        // chỉ đi là làm mất hẳn thông tin.
        return (
          <Text key={k}>
            {inline(node.children, k)}
            <Text style={{ color: "#555555" }}> ({node.url})</Text>
          </Text>
        );
      case "break":
        return "\n";
      default:
        return null;
    }
  });
}

function blocks(nodes: RootContent[], key: string): ReactElement[] {
  const out: ReactElement[] = [];

  nodes.forEach((node, index) => {
    const k = `${key}-${index}`;
    switch (node.type) {
      case "paragraph":
        out.push(
          <Text key={k} style={pdfStyles.paragraph}>
            {inline(node.children, k)}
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
            {inline(node.children, k)}
          </Text>
        );
        break;
      }
      case "code":
        // Khối ngắn thì cấm ngắt trang để nó không bị xé đôi; khối dài hơn một
        // trang thì BẮT BUỘC phải cho ngắt, nếu không react-pdf sẽ đẩy phần thừa
        // ra ngoài mép giấy và mất luôn.
        out.push(
          <View key={k} style={pdfStyles.codeBlock} wrap={node.value.split("\n").length > 30}>
            <Text>{node.value}</Text>
          </View>
        );
        break;
      case "blockquote":
        out.push(
          <View key={k} style={pdfStyles.blockquote}>
            {blocks(node.children, k)}
          </View>
        );
        break;
      case "list":
        node.children.forEach((item, itemIndex) => {
          const marker = node.ordered ? `${(node.start ?? 1) + itemIndex}.` : "•";
          out.push(
            <View key={`${k}-${itemIndex}`} style={pdfStyles.listItem}>
              <Text style={pdfStyles.listBullet}>{marker}</Text>
              <View style={pdfStyles.listContent}>
                {blocks(item.children, `${k}-${itemIndex}`)}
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
                    {inline(cell.children, `${k}-r${rowIndex}-c${cellIndex}`)}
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
      default:
        break;
    }
  });

  return out;
}

export function renderMarkdown(markdown: string, italic = false): ReactElement[] {
  const rendered = blocks(parse(markdown).children, "md");
  if (!italic) return rendered;
  return [
    <View key="md-italic" style={{ fontStyle: "italic" }}>
      {rendered}
    </View>,
  ];
}
