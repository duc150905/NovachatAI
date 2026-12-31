"use client";

import { createContext, type ReactNode, useContext, useMemo, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { Check, Copy } from "lucide-react";
import { tokenizeCode, type TokenKind } from "@/lib/markdown/highlight-code";
import { copyText } from "@/lib/copy-text";

const InsideLink = createContext(false);

function ExternalLink({ href, children }: { href?: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="underline decoration-current/40 underline-offset-2 font-medium hover:decoration-current"
      style={{ color: "var(--nc-msg-text)" }}
    >
      {children}
    </a>
  );
}

/**
 * Ảnh trong markdown hiện thành link, KHÔNG BAO GIỜ thành `<img>`.
 *
 * Trình duyệt tự tải `<img>` mà không hỏi ai, nên địa chỉ ảnh do model viết ra
 * có thể mang nội dung trò chuyện tới một trang lạ. Link thì người dùng phải bấm.
 * Ảnh người dùng đính kèm không đi qua đây (xem AttachmentPreview).
 */
function ImageLink({ src, alt }: { src: string; alt: string }) {
  const isInsideLink = useContext(InsideLink);
  const label = alt ? `Ảnh: ${alt}` : "Ảnh";
  if (!src || isInsideLink) return label;
  const host = URL.canParse(src) ? new URL(src).host : src;
  return <ExternalLink href={src}>{`${label} (${host})`}</ExternalLink>;
}

// Định nghĩa ở phạm vi module, không phải object literal trong JSX: react-markdown
// dùng các hàm này làm KIỂU element (element type). Nếu khai inline thì mỗi lần
// ChatMessage render (tức mỗi khung hình animation lúc đang stream) lại tạo ra
// identity mới, khiến React coi toàn bộ cây con là loại phần tử khác và unmount/
// remount lại hết — mất cả lựa chọn văn bản (text selection) của người dùng.
const REMARK_PLUGINS = [remarkGfm, remarkMath];

/**
 * KaTeX vẽ công thức ra HTML — đây là đầu ra DUY NHẤT của app hiển thị được
 * toán thật. PDF và Word đổi công thức sang chữ đọc được (xem tex-to-text.ts).
 *
 * `throwOnError: false` là bắt buộc chứ không phải cho chắc: model viết sai cú
 * pháp LaTeX là chuyện sẽ xảy ra, và mặc định KaTeX NÉM lỗi — giữa lúc đang
 * stream thì lỗi đó làm hỏng cả câu trả lời đang hiện. Đặt false thì chỗ sai
 * hiện màu đỏ tại chỗ, phần còn lại vẫn đọc được.
 */
const REHYPE_PLUGINS = [[rehypeKatex, { throwOnError: false }]];
const MARKDOWN_COMPONENTS: Components = {
  code({ className, children, ...props }) {
    const match = /language-(\w+)/.exec(className || "");
    const codeValue = String(children).replace(/\n$/, "");
    const isInline = !className;
    return isInline ? (
      <code
        {...props}
        className="inline-code px-1.5 py-0.5 rounded font-mono text-[13px]"
        style={{
          backgroundColor: "var(--nc-code-bg)",
          color: "var(--nc-msg-text)",
          border: "1px solid var(--nc-divider)",
        }}
      >
        {children}
      </code>
    ) : (
      <CodeBlock language={match ? match[1] : "code"} value={codeValue} />
    );
  },
  p: ({ children }) => <p className="mb-3 last:mb-0">{children}</p>,
  // Tiêu đề, trích dẫn và đường kẻ PHẢI khai ở đây, không được để mặc định.
  //
  // Preflight của Tailwind v4 đặt `font-size: inherit; font-weight: inherit` cho
  // h1–h6 (node_modules/tailwindcss/preflight.css), nên một thẻ <h2> không khai
  // gì sẽ hiện y hệt một đoạn văn thường. Mà system prompt lại dặn model dùng
  // Markdown có cấu trúc — nên model viết tiêu đề đều đặn, và người dùng thấy
  // một khối chữ phẳng lì không phân cấp gì cả.
  //
  // Cỡ chữ giữ vừa phải: đây là tiêu đề bên trong một tin nhắn chat, không phải
  // tiêu đề trang. To quá thì mỗi câu trả lời trông như một trang tài liệu.
  //
  // `first:mt-0` để tiêu đề mở đầu câu trả lời không bị đẩy xuống một khoảng
  // thừa ngay dưới avatar.
  h1: ({ children }) => (
    <h1 className="text-xl font-semibold mt-5 mb-2 first:mt-0">{children}</h1>
  ),
  h2: ({ children }) => (
    <h2 className="text-lg font-semibold mt-5 mb-2 first:mt-0">{children}</h2>
  ),
  h3: ({ children }) => (
    <h3 className="text-base font-semibold mt-4 mb-2 first:mt-0">{children}</h3>
  ),
  h4: ({ children }) => (
    <h4 className="text-[15px] font-semibold mt-4 mb-1.5 first:mt-0">{children}</h4>
  ),
  h5: ({ children }) => (
    <h5 className="text-sm font-semibold mt-3 mb-1.5 first:mt-0">{children}</h5>
  ),
  h6: ({ children }) => (
    <h6
      className="text-sm font-semibold mt-3 mb-1.5 first:mt-0"
      style={{ color: "var(--nc-msg-subtext)" }}
    >
      {children}
    </h6>
  ),
  blockquote: ({ children }) => (
    <blockquote
      className="my-3 pl-4 py-1 border-l-2"
      style={{
        borderColor: "var(--nc-divider)",
        color: "var(--nc-msg-subtext)",
      }}
    >
      {children}
    </blockquote>
  ),
  hr: () => (
    <hr className="my-5 border-0 border-t" style={{ borderColor: "var(--nc-divider)" }} />
  ),
  ul: ({ children }) => <ul className="list-disc pl-5 mb-3 space-y-1">{children}</ul>,
  // pl-8 chứ không phải pl-5: marker của list-decimal được vẽ TRONG vùng padding
  // trái, và khung nội dung của tin nhắn có `overflow-hidden` (chat-message.tsx).
  // 20px vừa đủ cho "9." nhưng không đủ cho "10." — chữ số đầu tràn ra ngoài và
  // bị cắt, người dùng thấy "l0." "l1." "l2.". 32px chứa thoải mái tới "99.".
  ol: ({ children }) => <ol className="list-decimal pl-8 mb-3 space-y-1">{children}</ol>,
  a: ({ href, children }) => (
    <InsideLink value={true}>
      <ExternalLink href={href}>{children}</ExternalLink>
    </InsideLink>
  ),
  img: ({ src, alt }) => <ImageLink src={typeof src === "string" ? src : ""} alt={alt ?? ""} />,
  table: ({ children }) => (
    <div
      className="overflow-x-auto my-4 rounded-xl"
      style={{ border: "1px solid var(--nc-divider)" }}
    >
      <table className="min-w-full divide-y text-sm">{children}</table>
    </div>
  ),
  thead: ({ children }) => (
    <thead style={{ backgroundColor: "var(--nc-user-msg-bg)" }}>{children}</thead>
  ),
  th: ({ children }) => (
    <th
      className="px-4 py-3 font-semibold text-left"
      style={{ color: "var(--nc-msg-text)" }}
    >
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td
      className="px-4 py-2"
      style={{
        borderTop: "1px solid var(--nc-divider)",
        color: "var(--nc-msg-subtext)",
      }}
    >
      {children}
    </td>
  ),
};

/* ── Code block component ── */

/**
 * Mỗi loại mảnh ứng với một biến màu. `plain` KHÔNG phải "bỏ trống": nó vẫn
 * được bọc span và vẫn có màu chữ rõ ràng — đó chính là chỗ bản cũ để lọt, khiến
 * chữ tiếng Việt có dấu hiện trắng. Xem src/lib/markdown/highlight-code.ts.
 */
const TOKEN_STYLES: Record<TokenKind, React.CSSProperties> = {
  comment: { color: "var(--code-comment)", fontStyle: "italic" },
  string: { color: "var(--code-string)" },
  number: { color: "var(--code-number)" },
  keyword: { color: "var(--code-keyword)", fontWeight: "bold" },
  builtin: { color: "var(--code-builtin)" },
  operator: { color: "var(--code-operator)" },
  function: { color: "var(--code-function)" },
  variable: { color: "var(--code-variable)" },
  plain: { color: "var(--nc-msg-text)" },
};

function highlightCode(value: string) {
  return tokenizeCode(value).map((token, index) => (
    <span key={index} style={TOKEN_STYLES[token.kind]}>
      {token.text}
    </span>
  ));
}

function CodeBlock({ language, value }: { language: string; value: string }) {
  const [copied, setCopied] = useState(false);
  // Component cha remount khối này mỗi khung hình lúc đang stream (xem comment
  // ở MARKDOWN_COMPONENTS) — memo hoá để không tô cú pháp lại từ đầu mỗi lần,
  // chỉ tính lại khi nội dung code thật sự đổi.
  const nodes = useMemo(() => highlightCode(value), [value]);

  const handleCopy = async () => {
    // Xem @/lib/copy-text: navigator.clipboard không tồn tại khi mở app bằng
    // địa chỉ LAN, và nút chép trong khối code là thứ đầu tiên người ta thử.
    if (await copyText(value)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div
      className="my-4 rounded-xl overflow-hidden shadow-lg"
      style={{
        border: "1px solid var(--nc-divider)",
        backgroundColor: "var(--nc-code-bg)",
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-4 py-2 border-b text-xs font-mono"
        style={{
          backgroundColor: "var(--nc-code-header)",
          borderColor: "var(--nc-divider)",
          color: "var(--nc-sidebar-muted)",
        }}
      >
        <span className="uppercase font-semibold tracking-wider" style={{ color: "var(--nc-msg-subtext)" }}>
          {language}
        </span>
        <button
          onClick={handleCopy}
          className="flex items-center gap-1.5 hover:bg-nc-sidebar-hover px-2 py-1 rounded cursor-pointer transition"
          style={{ color: "var(--nc-sidebar-muted)" }}
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-500" />
              <span className="text-emerald-500 font-medium">Đã sao chép!</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>

      {/* Code body */}
      <div
        className="p-4 overflow-x-auto font-mono text-sm leading-relaxed"
        style={{ color: "var(--nc-msg-text)" }}
      >
        <pre>
          <code>{nodes}</code>
        </pre>
      </div>
    </div>
  );
}

/**
 * Render markdown của một tin nhắn.
 *
 * Tách khỏi chat-message.tsx để trang chia sẻ công khai dùng lại ĐÚNG bộ render
 * này. Không viết bộ thứ hai: repo đã có bài học từ tính năng PDF, nơi hai
 * đường render cùng một markdown trôi khỏi nhau và lỗi chỉ lộ khi có người dùng
 * thật. Một nội dung, một bộ render.
 *
 * MARKDOWN_COMPONENTS phải ở phạm vi module, không phải object literal trong
 * JSX — xem comment tại chỗ khai báo nó phía trên.
 */
export default function MarkdownContent({ children }: { children: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={REMARK_PLUGINS}
      rehypePlugins={REHYPE_PLUGINS as never}
      components={MARKDOWN_COMPONENTS}
    >
      {children}
    </ReactMarkdown>
  );
}
