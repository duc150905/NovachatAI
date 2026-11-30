import { ArrowUp, Copy, Paperclip } from "lucide-react";
import NovaLogo from "@/components/nova-logo";
import styles from "@/components/ui/tech-surface.module.css";
import { tokenizeCode, type TokenKind } from "@/lib/markdown/highlight-code";

/**
 * Màu cú pháp của khối code — CHÉP từ bộ màu tối `--code-*` trong globals.css,
 * cùng bộ tách token `tokenizeCode` mà trang chat dùng, nên khối code ở đây tô
 * màu y hệt câu trả lời thật.
 *
 * Mã màu cố định chứ không dùng `var(--code-*)`: trang giới thiệu luôn tối, còn
 * các biến đó đổi theo lựa chọn sáng/tối đã lưu của người dùng — ai chọn giao
 * diện sáng ở trang chat sẽ thấy màu code của nền trắng đặt trên nền đen ở đây.
 * Đổi bộ màu tối trong globals.css thì đổi cả ở đây.
 */
const TOKEN_COLORS: Record<TokenKind, React.CSSProperties> = {
  comment: { color: "#8b949e", fontStyle: "italic" },
  string: { color: "#7ee787" },
  number: { color: "#ffab70" },
  keyword: { color: "#f47db5", fontWeight: "bold" },
  builtin: { color: "#66b2ff" },
  operator: { color: "#ff7b72" },
  function: { color: "#bc85ff" },
  variable: { color: "#9cdcfe" },
  plain: { color: "#ededed" },
};

const SAMPLE_CODE = `function taoBoDem() {
  let dem = 0;
  return () => ++dem;
}

const dem = taoBoDem();
dem(); // 1
dem(); // 2 — vẫn nhớ giá trị cũ`;

/**
 * Bản dựng tĩnh của một đoạn chat, chỉ để minh hoạ trên trang giới thiệu.
 *
 * KHÔNG dùng lại component thật của trang chat (`chat-message.tsx`...): chúng
 * kéo theo phản hồi, sửa tin nhắn, markdown và màu theo giao diện sáng/tối —
 * toàn thứ trang này không cần, và đổi trang chat thì trang giới thiệu không
 * được vỡ theo. Nội dung là ví dụ có thật về cách app trả lời, không phải số
 * liệu bịa.
 */
export default function ChatPreview() {
  return (
    <div className="overflow-hidden rounded-xl border border-white/10 bg-[#0a0a0a] text-left shadow-[0_0_0_1px_rgb(255_255_255/0.02),0_30px_80px_-20px_rgb(0_0_0/0.9)]">
      {/* Thanh tiêu đề kiểu cửa sổ */}
      <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
        <div className="flex gap-1.5" aria-hidden="true">
          {/* Ba nút đóng / thu nhỏ / phóng to kiểu cửa sổ macOS */}
          <span className="h-3 w-3 rounded-full bg-[#ff5f57]" />
          <span className="h-3 w-3 rounded-full bg-[#febc2e]" />
          <span className="h-3 w-3 rounded-full bg-[#28c840]" />
        </div>
        <span className="truncate font-mono text-[11px] uppercase tracking-[0.18em] text-neutral-500">
          novachat / closure-trong-javascript
        </span>
      </div>

      <div className="space-y-6 px-4 py-6 sm:px-8">
        {/* Tin nhắn người dùng */}
        <div className="flex justify-end">
          <p className="max-w-[85%] rounded-2xl rounded-br-md border border-white/10 bg-white/[0.06] px-4 py-2.5 text-sm text-neutral-100">
            Giải thích closure trong JavaScript bằng một ví dụ ngắn.
          </p>
        </div>

        {/* Câu trả lời */}
        <div className="flex gap-3">
          {/* Cùng logo 28px mà trang chat đặt cạnh mỗi câu trả lời */}
          <NovaLogo size={28} className="mt-0.5 flex-shrink-0 rounded-[25%]" />
          <div className="min-w-0 flex-1 space-y-3 text-sm leading-relaxed text-neutral-300">
            <p>
              <strong className="font-semibold text-white">Closure</strong>{" "}là hàm &quot;nhớ&quot; được biến
              của nơi nó được tạo ra, kể cả khi nơi đó đã chạy xong:
            </p>
            {/* Khối code dựng theo đúng khung của trang chat (markdown-content.tsx) */}
            <div className="overflow-hidden rounded-xl border border-white/[0.06] bg-[#111111]">
              <div className="flex items-center justify-between border-b border-white/[0.06] bg-[#1a1a1a] px-4 py-2 font-mono text-xs text-[#8f8f8f]">
                <span className="font-semibold uppercase tracking-wider text-[#c4c4c4]">javascript</span>
                <span className="flex items-center gap-1.5 px-2 py-1">
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy
                </span>
              </div>
              <pre className="overflow-x-auto p-4 font-mono text-[12.5px] leading-relaxed">
                <code>
                  {tokenizeCode(SAMPLE_CODE).map((token, i) => (
                    <span key={i} style={TOKEN_COLORS[token.kind]}>
                      {token.text}
                    </span>
                  ))}
                </code>
              </pre>
            </div>
            <p>
              Biến <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-[12px] text-neutral-100">dem</code>{" "}
              sống tiếp bên trong hàm trả về, nên mỗi lần gọi nó tăng lên
              <span className={styles.cursor} aria-hidden="true" />
            </p>
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-neutral-600">
              Gemini 3.5 Flash Lite
            </p>
          </div>
        </div>
      </div>

      {/* Ô nhập */}
      <div className="border-t border-white/10 p-3 sm:p-4">
        <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
          <Paperclip className="h-4 w-4 flex-shrink-0 text-neutral-500" strokeWidth={1.75} aria-hidden="true" />
          <span className="flex-1 truncate text-sm text-neutral-600">Hỏi NovaChat bất cứ điều gì…</span>
          <span className="hidden rounded-md border border-white/10 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-neutral-400 sm:inline">
            Nhanh
          </span>
          <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-white text-black">
            <ArrowUp className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          </span>
        </div>
      </div>
    </div>
  );
}
