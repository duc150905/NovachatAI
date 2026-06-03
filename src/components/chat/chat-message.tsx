"use client";

import { useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { User, Sparkles, Copy, Check } from "lucide-react";

interface Message {
  id?: string;
  role: "system" | "user" | "assistant" | "tool";
  content: string;
}

interface ChatMessageProps {
  message: Message;
}

export default function ChatMessage({ message }: ChatMessageProps) {
  const isUser = message.role === "user";

  return (
    <div
      className={`flex w-full px-4 py-5 transition-colors duration-200 ${
        isUser ? "justify-end" : "justify-start bg-white/2"
      }`}
    >
      <div
        className={`flex w-full max-w-4xl gap-3 ${
          isUser ? "flex-row-reverse justify-start" : "justify-start"
        }`}
      >
        <div className="flex-shrink-0 pt-1">
          {isUser ? (
            <div className="h-9 w-9 bg-slate-800 border border-slate-700 text-slate-300 rounded-lg flex items-center justify-center shadow-md">
              <User className="h-5 w-5" />
            </div>
          ) : (
            <div className="h-9 w-9 bg-gradient-to-tr from-purple-500 to-blue-500 text-white rounded-lg flex items-center justify-center shadow-lg shadow-purple-500/10">
              <Sparkles className="h-5 w-5" />
            </div>
          )}
        </div>

        <div
          className={`min-w-0 space-y-1.5 overflow-hidden ${
            isUser ? "max-w-[78%] text-right" : "flex-1"
          }`}
        >
          <div
            className={`text-xs font-bold uppercase tracking-wider ${
              isUser ? "text-slate-300" : "text-slate-400"
            }`}
          >
            {isUser ? "Bạn" : "NovaChat AI"}
          </div>

          <div
            className={`prose prose-invert max-w-none text-[15px] leading-relaxed break-words ${
              isUser
                ? "rounded-2xl rounded-tr-md border border-purple-400/20 bg-purple-600/25 px-4 py-3 text-left text-slate-50 shadow-lg shadow-purple-950/10"
                : "text-slate-200"
            }`}
          >
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                code({ className, children, ...props }) {
                  const match = /language-(\w+)/.exec(className || "");
                  const codeValue = String(children).replace(/\n$/, "");
                  const isInline = !className;

                  return isInline ? (
                    <code
                      className="bg-slate-800/80 text-purple-300 px-1.5 py-0.5 rounded font-mono text-[13px] border border-slate-700/50"
                      {...props}
                    >
                      {children}
                    </code>
                  ) : (
                    <CodeBlock language={match ? match[1] : "code"} value={codeValue} />
                  );
                },
                p: ({ children }) => <p className="mb-3 last:mb-0">{children}</p>,
                ul: ({ children }) => (
                  <ul className="list-disc pl-5 mb-3 space-y-1">{children}</ul>
                ),
                ol: ({ children }) => (
                  <ol className="list-decimal pl-5 mb-3 space-y-1">{children}</ol>
                ),
                a: ({ href, children }) => (
                  <a
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    className="text-purple-400 hover:text-purple-300 underline font-medium"
                  >
                    {children}
                  </a>
                ),
                table: ({ children }) => (
                  <div className="overflow-x-auto my-4 rounded-xl border border-white/10">
                    <table className="min-w-full divide-y divide-white/10 text-sm bg-white/2">
                      {children}
                    </table>
                  </div>
                ),
                thead: ({ children }) => <thead className="bg-white/5">{children}</thead>,
                th: ({ children }) => (
                  <th className="px-4 py-3 font-semibold text-slate-300 text-left">
                    {children}
                  </th>
                ),
                td: ({ children }) => (
                  <td className="px-4 py-2 border-t border-white/5 text-slate-400">
                    {children}
                  </td>
                ),
              }}
            >
              {message.content}
            </ReactMarkdown>
          </div>
        </div>
      </div>
    </div>
  );
}

const CODE_TOKEN_PATTERN =
  /(\/\/.*|\/\*[\s\S]*?\*\/|#.*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b(?:async|await|break|case|catch|class|const|continue|default|do|else|export|extends|false|finally|for|from|function|if|import|in|instanceof|interface|let|new|null|private|protected|public|return|static|string|switch|this|throw|true|try|type|undefined|var|void|while|int|long|float|double|char|bool|boolean|number)\b|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*(?=\s*\())/g;

function getTokenClass(token: string) {
  CODE_TOKEN_PATTERN.lastIndex = 0;

  if (token.startsWith("//") || token.startsWith("/*") || token.startsWith("#")) {
    return "text-slate-500 italic";
  }

  if (token.startsWith('"') || token.startsWith("'") || token.startsWith("`")) {
    return "text-emerald-300";
  }

  if (/^\d/.test(token)) {
    return "text-amber-300";
  }

  if (/^(true|false|null|undefined)$/.test(token)) {
    return "text-pink-300";
  }

  if (/^[A-Za-z_]\w*$/.test(token) && !CODE_TOKEN_PATTERN.test(token)) {
    return "text-cyan-300";
  }

  return "text-violet-300";
}

function highlightCode(value: string) {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;

  CODE_TOKEN_PATTERN.lastIndex = 0;

  for (const match of value.matchAll(CODE_TOKEN_PATTERN)) {
    const token = match[0];
    const index = match.index ?? 0;

    if (index > lastIndex) {
      nodes.push(value.slice(lastIndex, index));
    }

    nodes.push(
      <span key={`${index}-${token}`} className={getTokenClass(token)}>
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

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error("Lỗi khi copy code:", err);
    }
  };

  return (
    <div className="my-4 rounded-xl overflow-hidden border border-white/10 bg-slate-950/80 shadow-lg">
      <div className="flex items-center justify-between px-4 py-2 bg-slate-900 border-b border-white/5 text-xs text-slate-400 font-mono">
        <span className="uppercase font-semibold tracking-wider text-purple-400/80">
          {language}
        </span>
        <button
          onClick={handleCopy}
          className="flex items-center gap-1.5 hover:text-white transition duration-200 hover:bg-white/5 px-2 py-1 rounded cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              <span className="text-emerald-400 font-medium">Đã sao chép!</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>Copy code</span>
            </>
          )}
        </button>
      </div>

      <div className="p-4 overflow-x-auto font-mono text-sm leading-relaxed text-slate-300">
        <pre>
          <code>{highlightCode(value)}</code>
        </pre>
      </div>
    </div>
  );
}
