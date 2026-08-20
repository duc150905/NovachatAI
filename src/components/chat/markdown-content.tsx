"use client";

import { useMemo, useState, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy } from "lucide-react";

// Định nghĩa ở phạm vi module, không phải object literal trong JSX: react-markdown
// dùng các hàm này làm KIỂU element (element type). Nếu khai inline thì mỗi lần
// ChatMessage render (tức mỗi khung hình animation lúc đang stream) lại tạo ra
// identity mới, khiến React coi toàn bộ cây con là loại phần tử khác và unmount/
// remount lại hết — mất cả lựa chọn văn bản (text selection) của người dùng.
const REMARK_PLUGINS = [remarkGfm];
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
  ul: ({ children }) => <ul className="list-disc pl-5 mb-3 space-y-1">{children}</ul>,
  ol: ({ children }) => <ol className="list-decimal pl-5 mb-3 space-y-1">{children}</ol>,
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="text-purple-500 hover:text-purple-400 underline font-medium"
    >
      {children}
    </a>
  ),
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
// Keywords list for JS/TS/Python/Go/C++ etc.
const KEYWORDS = new Set([
  "async", "await", "break", "case", "catch", "class", "const", "continue",
  "default", "do", "else", "export", "extends", "finally", "for", "from",
  "function", "if", "import", "in", "instanceof", "interface", "let", "new",
  "private", "protected", "public", "return", "static", "switch", "this",
  "throw", "try", "type", "var", "void", "while", "int", "long", "float",
  "double", "char", "bool", "boolean"
]);

const BUILTINS = new Set([
  "string", "number", "true", "false", "null", "undefined"
]);

// Token pattern for syntax highlighting including comments, strings, keywords, numbers, function calls, and operators/punctuation
const CODE_TOKEN_PATTERN =
  /(\/\/.*|\/\*[\s\S]*?\*\/|#.*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b[a-zA-Z_]\w*\b|\b\d+(?:\.\d+)?\b|[+\-*/%&|^!=<>:~;.,[\]{}()])/g;

// Map token type to CSS variable color via inline style
function getTokenStyle(token: string, isFunctionCall: boolean): React.CSSProperties {
  // Comments
  if (token.startsWith("//") || token.startsWith("/*") || token.startsWith("#")) {
    return { color: "var(--code-comment)", fontStyle: "italic" };
  }
  // Strings
  if (token.startsWith('"') || token.startsWith("'") || token.startsWith("`")) {
    return { color: "var(--code-string)" };
  }
  // Numbers
  if (/^\d/.test(token)) {
    return { color: "var(--code-number)" };
  }
  // Keywords
  if (KEYWORDS.has(token)) {
    return { color: "var(--code-keyword)", fontWeight: "bold" };
  }
  // Builtins
  if (BUILTINS.has(token)) {
    return { color: "var(--code-builtin)" };
  }
  // Operators & Punctuation
  if (/^[+\-*/%&|^!=<>:~;.,[\]{}()]$/.test(token)) {
    return { color: "var(--code-operator)" };
  }
  // Function calls
  if (isFunctionCall) {
    return { color: "var(--code-function)" };
  }
  // Variables/Identifiers (any other word token)
  if (/^[A-Za-z_]\w*$/.test(token)) {
    return { color: "var(--code-variable)" };
  }
  // Default text
  return { color: "var(--nc-msg-text)" };
}

function highlightCode(value: string) {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  CODE_TOKEN_PATTERN.lastIndex = 0;
  
  // We need to check if the identifier is followed by an open parenthesis to classify it as a function call
  for (const match of value.matchAll(CODE_TOKEN_PATTERN)) {
    const token = match[0];
    const index = match.index ?? 0;
    
    // Determine if it is a function call: it must be a valid identifier and followed by '(' optionally with spaces
    let isFunctionCall = false;
    if (/^[A-Za-z_]\w*$/.test(token) && !KEYWORDS.has(token) && !BUILTINS.has(token)) {
      const remainingText = value.slice(index + token.length);
      const matchParenthesis = /^\s*\(/.test(remainingText);
      if (matchParenthesis) {
        isFunctionCall = true;
      }
    }

    if (index > lastIndex) {
      nodes.push(value.slice(lastIndex, index));
    }
    
    nodes.push(
      <span key={`${index}-${token}`} style={getTokenStyle(token, isFunctionCall)}>
        {token}
      </span>
    );
    lastIndex = index + token.length;
  }
  
  if (lastIndex < value.length) {
    nodes.push(value.slice(lastIndex));
  }
  return nodes;
}

function CodeBlock({ language, value }: { language: string; value: string }) {
  const [copied, setCopied] = useState(false);
  // Component cha remount khối này mỗi khung hình lúc đang stream (xem comment
  // ở MARKDOWN_COMPONENTS) — memo hoá để không tô cú pháp lại từ đầu mỗi lần,
  // chỉ tính lại khi nội dung code thật sự đổi.
  const nodes = useMemo(() => highlightCode(value), [value]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { }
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
        <span className="uppercase font-semibold tracking-wider text-purple-400">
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
    <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={MARKDOWN_COMPONENTS}>
      {children}
    </ReactMarkdown>
  );
}
