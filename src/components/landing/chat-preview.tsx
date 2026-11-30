"use client";

import { useEffect, useRef, useState } from "react";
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
 * Một mảnh chữ của câu trả lời. `atomic` = hiện cả mảnh một lần chứ không
 * từng ký tự: chữ `dem` trong ô code nội dòng có nền và padding, gõ dở thì nền
 * bị cắt làm hai ô.
 */
type Run = { text: string; className?: string; style?: React.CSSProperties; atomic?: boolean };

const INTRO: Run[] = [
  { text: "Closure", className: "font-semibold text-white" },
  { text: ' là hàm "nhớ" được biến của nơi nó được tạo ra, kể cả khi nơi đó đã chạy xong:' },
];
const CODE: Run[] = tokenizeCode(SAMPLE_CODE).map((token) => ({
  text: token.text,
  style: TOKEN_COLORS[token.kind],
}));
const OUTRO: Run[] = [
  { text: "Biến " },
  {
    text: "dem",
    className: "rounded bg-white/10 px-1 py-0.5 font-mono text-[12px] text-neutral-100",
    atomic: true,
  },
  { text: " sống tiếp bên trong hàm trả về, nên mỗi lần gọi nó tăng lên" },
];

const lengthOf = (runs: Run[]) => runs.reduce((n, run) => n + run.text.length, 0);
const INTRO_END = lengthOf(INTRO);
const CODE_END = INTRO_END + lengthOf(CODE);
const TOTAL = CODE_END + lengthOf(OUTRO);

/** ~180 ký tự/giây ở 60 khung hình: cả câu trả lời gõ xong trong khoảng 2 giây. */
const CHARS_PER_FRAME = 3;

/**
 * Bao nhiêu ký tự của câu trả lời đang hiện, và ref gắn vào khung chat.
 *
 * MẶC ĐỊNH LÀ ĐẦY ĐỦ (`TOTAL`). HTML server gửi xuống có sẵn cả câu trả lời,
 * nên không có JavaScript, máy bật "giảm chuyển động" hay trình duyệt không có
 * IntersectionObserver đều thấy bản tĩnh hoàn chỉnh — chỉ có hiệu ứng là mất.
 *
 * Chỉ xoá chữ đi để gõ lại khi khung còn nằm HẲN dưới màn hình lúc đo lần đầu:
 * khi đó người xem chưa thấy gì nên không có gì "biến mất" trước mắt họ. Khung
 * đã lọt vào màn hình (tải lại trang giữa chừng, màn hình rất cao) thì giữ
 * nguyên — xoá chữ người ta đang đọc tệ hơn nhiều so với thiếu một hiệu ứng.
 *
 * Việc xoá nằm trong callback của observer chứ không trong thân effect: lần gọi
 * đầu của IntersectionObserver vốn là phép đo "đang ở đâu" mà ta cần.
 */
function useTypewriter() {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(TOTAL);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let frame = 0;
    let waiting = false;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!waiting) {
          const viewportHeight = entry.rootBounds?.height ?? window.innerHeight;
          if (entry.boundingClientRect.top <= viewportHeight) {
            observer.disconnect(); // đã thấy được rồi: để nguyên bản đầy đủ
            return;
          }
          waiting = true;
          setShown(0);
          return;
        }
        if (!entry.isIntersecting) return;
        observer.disconnect();
        let count = 0;
        const tick = () => {
          count = Math.min(TOTAL, count + CHARS_PER_FRAME);
          setShown(count);
          if (count < TOTAL) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
      },
      { threshold: 0.35 }
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  return { ref, shown };
}

/**
 * Vẽ các mảnh của một khối, `shown` tính từ đầu câu trả lời. Phần chưa gõ tới
 * VẪN được vẽ nhưng `invisible`: nó giữ chỗ, nên khung chat không giật cao dần
 * lên theo từng chữ và nội dung phía dưới trang không bị đẩy xuống.
 */
function TypedRuns({
  runs,
  start,
  shown,
  withCursor,
}: {
  runs: Run[];
  start: number;
  shown: number;
  withCursor: boolean;
}) {
  const nodes: React.ReactNode[] = [];
  let offset = start;
  let cursorPlaced = false;

  runs.forEach((run, i) => {
    const length = run.text.length;
    const reached = Math.min(Math.max(shown - offset, 0), length);
    const visible = run.atomic ? (reached > 0 ? length : 0) : reached;

    if (visible > 0) {
      nodes.push(
        <span key={`v${i}`} className={run.className} style={run.style}>
          {run.text.slice(0, visible)}
        </span>
      );
    }
    if (withCursor && !cursorPlaced && shown < offset + length) {
      nodes.push(<span key="cursor" className={styles.cursor} aria-hidden="true" />);
      cursorPlaced = true;
    }
    if (visible < length) {
      nodes.push(
        <span key={`h${i}`} className={`invisible ${run.className ?? ""}`} style={run.style}>
          {run.text.slice(visible)}
        </span>
      );
    }
    offset += length;
  });

  if (withCursor && !cursorPlaced) {
    nodes.push(<span key="cursor" className={styles.cursor} aria-hidden="true" />);
  }
  return <>{nodes}</>;
}

/**
 * Một đoạn chat minh hoạ trên trang giới thiệu. Cuộn tới thì câu trả lời tự gõ
 * ra như đang stream thật — đúng tính năng mà trang này đang giới thiệu.
 *
 * KHÔNG dùng lại component thật của trang chat (`chat-message.tsx`...): chúng
 * kéo theo phản hồi, sửa tin nhắn, markdown và màu theo giao diện sáng/tối —
 * toàn thứ trang này không cần, và đổi trang chat thì trang giới thiệu không
 * được vỡ theo. Nội dung là ví dụ có thật về cách app trả lời, không phải số
 * liệu bịa.
 */
export default function ChatPreview() {
  const { ref, shown } = useTypewriter();
  const done = shown >= TOTAL;
  // Con trỏ nằm ở khối đang được gõ; gõ xong thì đứng nhấp nháy ở cuối câu.
  const cursorIn = shown < INTRO_END ? "intro" : shown < CODE_END ? "code" : "outro";

  return (
    <div
      ref={ref}
      className="overflow-hidden rounded-xl border border-white/10 bg-[#0a0a0a] text-left shadow-[0_0_0_1px_rgb(255_255_255/0.02),0_30px_80px_-20px_rgb(0_0_0/0.9)]"
    >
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
          <div
            className="min-w-0 flex-1 space-y-3 text-sm leading-relaxed text-neutral-300"
            data-answer=""
            data-typing={done ? undefined : "true"}
          >
            <p>
              <TypedRuns runs={INTRO} start={0} shown={shown} withCursor={cursorIn === "intro"} />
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
                  <TypedRuns runs={CODE} start={INTRO_END} shown={shown} withCursor={cursorIn === "code"} />
                </code>
              </pre>
            </div>
            <p>
              <TypedRuns runs={OUTRO} start={CODE_END} shown={shown} withCursor={cursorIn === "outro"} />
            </p>
            {/* Nhãn mô hình chỉ hiện khi đã trả lời xong, như trang chat thật */}
            <p
              className={`font-mono text-[11px] uppercase tracking-[0.16em] text-neutral-600 transition-opacity duration-500 ${
                done ? "opacity-100" : "opacity-0"
              }`}
            >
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
