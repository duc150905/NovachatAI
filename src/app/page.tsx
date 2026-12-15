import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  FileText,
  Globe,
  Layers,
  ListChecks,
  Plus,
  Share2,
  Zap,
  type LucideIcon,
} from "lucide-react";
import NovaLogo from "@/components/nova-logo";
import NovaEmblem from "@/components/landing/nova-emblem";
import ChatPreview from "@/components/landing/chat-preview";
import CornerMarks from "@/components/ui/corner-marks";
import ScrollReveal from "@/components/landing/scroll-reveal";
import styles from "@/components/ui/tech-surface.module.css";
import { MODEL_TIERS, tierCanSearch, type ModelTier } from "@/lib/models";
import { ACCEPTED_FILE_TYPES, MAX_FILE_BYTES, MAX_FILES } from "@/lib/attachments";

/*
 * Trang giới thiệu, tông trắng đen.
 *
 * Mọi con số trên trang (số mức model, tên model, số tệp...) đọc thẳng từ
 * `models.ts` và `attachments.ts` chứ không gõ tay: đổi chuỗi model hay giới
 * hạn tệp mà quên sửa trang này thì trang giới thiệu sẽ nói sai về app.
 */

const FEATURES: { icon: LucideIcon; title: string; body: string }[] = [
  {
    icon: Zap,
    title: "Trả lời hiện ra tức thì",
    body: "Chữ chạy dần ngay khi mô hình đang viết, không phải ngồi chờ cả câu trả lời.",
  },
  {
    icon: Layers,
    title: "Không gián đoạn khi hết lượt",
    body: "Mỗi mức là một chuỗi mô hình. Mô hình nào hết hạn mức hay quá tải thì tự chuyển sang mô hình kế tiếp.",
  },
  {
    icon: Globe,
    title: "Tra cứu web, có nguồn",
    body: "Ở mức Thông minh, câu hỏi về tin tức, giá cả, thời tiết được tra trên Google, kèm nguồn dưới câu trả lời.",
  },
  {
    icon: FileText,
    title: "Đọc ảnh, PDF và Word",
    body: `Đính kèm tới ${MAX_FILES} tệp mỗi tin nhắn: ảnh, PDF, Word, văn bản, Markdown, CSV.`,
  },
  {
    icon: Share2,
    title: "Chia sẻ và xuất tài liệu",
    body: "Gửi đoạn chat bằng link công khai, hoặc tải về PDF, Word với tiếng Việt và khối code giữ nguyên.",
  },
  {
    icon: ListChecks,
    title: "Quản lý gọn gàng",
    body: "Sửa tin nhắn, tạo lại câu trả lời, ghim, đổi tên, đặt lời dặn riêng và tìm nhanh bằng Ctrl + K.",
  },
];

const STEPS = [
  {
    title: "Tạo tài khoản",
    body: "Đăng ký bằng email hoặc tài khoản Google, chưa tới một phút.",
  },
  {
    title: "Chọn mức, đặt câu hỏi",
    body: "Nhanh cho việc hằng ngày, Thông minh cho câu khó, hoặc mô hình tự host. Kéo tệp vào nếu cần.",
  },
  {
    title: "Lưu và mang đi",
    body: "Lịch sử tự lưu theo tài khoản. Chia sẻ bằng link hoặc xuất ra PDF, Word.",
  },
];

const TIER_NOTES: Record<ModelTier, string> = {
  fast: "Mặc định. Nhanh, tiết kiệm, hợp với hỏi đáp hằng ngày.",
  smart: "Cho câu hỏi khó hơn. Tự tra cứu web khi câu hỏi cần thông tin mới.",
  local: "Chạy trên GPU riêng qua Ollama. Lượt đầu có thể chờ khoảng 30 giây để GPU khởi động.",
  "local-code": "Mô hình tự host chuyên viết và sửa code.",
};

const FAQ = [
  {
    q: "NovaChat có miễn phí không?",
    a: "Có. Để chia đều hạn mức của Google cho mọi người, mỗi tài khoản có giới hạn số lượt mỗi ngày. Hết lượt ở mức Thông minh thì thường vẫn dùng tiếp được mức Nhanh.",
  },
  {
    q: "Đoạn chat của tôi có ai xem được không?",
    a: "Chỉ bạn. Khi bạn chia sẻ, người nhận chỉ thấy bản sao của đoạn chat tại lúc tạo link, và bạn thu hồi link được bất cứ lúc nào.",
  },
  {
    q: "NovaChat đọc được những loại tệp nào?",
    a: `Ảnh JPG, PNG, WebP; PDF; Word (.docx); văn bản .txt, .md, .csv. Tối đa ${MAX_FILES} tệp mỗi tin nhắn, mỗi tệp ${MAX_FILE_BYTES / 1024 / 1024} MB.`,
  },
  {
    q: "NovaChat có tra cứu Internet không?",
    a: "Có, ở mức Thông minh. Câu hỏi cần thông tin thay đổi theo thời gian được tra trên Google và luôn kèm nguồn. Câu hỏi kiến thức thông thường thì trả lời thẳng, không tra.",
  },
  {
    q: "Xoá tài khoản thì dữ liệu đi đâu?",
    a: "Bị xoá hết: mọi đoạn chat, tin nhắn và tệp đính kèm của bạn.",
  },
];

const NAV = [
  { href: "#tinh-nang", label: "Tính năng" },
  { href: "#mo-hinh", label: "Mô hình" },
  { href: "#cach-dung", label: "Cách dùng" },
  { href: "#hoi-dap", label: "Hỏi đáp" },
];

/**
 * Trễ hiệu ứng hiện dần (`.reveal` trong tech-surface.module.css) theo thứ tự,
 * để các thẻ cùng hàng hiện lần lượt thay vì cùng lúc.
 */
function stagger(step: number): React.CSSProperties {
  return { "--reveal-delay": `${step * 90}ms` } as React.CSSProperties;
}

/** Như `stagger`, cho hiệu ứng lúc tải trang của phần đầu (`.enter`). */
function enterDelay(ms: number): React.CSSProperties {
  return { "--enter-delay": `${ms}ms` } as React.CSSProperties;
}

/** Nhãn mono viết hoa đứng đầu mỗi mục. */
function SectionLabel({ index, children }: { index: string; children: React.ReactNode }) {
  return (
    <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-neutral-500">
      <span className="text-neutral-300">{index}</span> / {children}
    </p>
  );
}

export default function Home() {
  const tiers = Object.entries(MODEL_TIERS) as [ModelTier, (typeof MODEL_TIERS)[ModelTier]][];

  const stats = [
    { value: tiers.length, label: "mức mô hình" },
    { value: ACCEPTED_FILE_TYPES.length, label: "loại tệp đọc được" },
    { value: MAX_FILES, label: "tệp mỗi tin nhắn" },
    { value: 3, label: "cách mang đi: link, PDF, Word" },
  ];

  const primaryButton =
    "inline-flex items-center justify-center gap-2 rounded-lg bg-white px-6 py-3 text-sm font-semibold text-black transition-[background-color,transform] duration-200 hover:bg-neutral-200 motion-safe:active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";
  const ghostButton =
    "inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 px-6 py-3 text-sm font-semibold text-neutral-200 transition-colors duration-200 hover:border-white/40 hover:bg-white/5 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

  return (
    // overflow-x-clip chứ không phải overflow-hidden: hidden biến khung này
    // thành vùng cuộn riêng và thanh điều hướng `sticky` sẽ không dính nữa.
    <div className="relative flex min-h-screen flex-col overflow-x-clip bg-[#050505] font-sans text-neutral-100 selection:bg-white selection:text-black">
      <ScrollReveal />
      {/* ── Thanh điều hướng ───────────────────────────── */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#050505]/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <NovaLogo size={30} className="rounded-[25%]" />
            <span className="whitespace-nowrap text-sm font-semibold tracking-tight sm:text-base">NovaChat AI</span>
          </Link>
          <nav aria-label="Mục trên trang" className="hidden items-center gap-8 md:flex">
            {NAV.map((item) => (
              <a key={item.href} href={item.href} className="text-sm text-neutral-400 transition-colors hover:text-white">
                {item.label}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2 sm:gap-3">
            <Link href="/login" className="px-2 text-sm font-medium text-neutral-300 transition-colors hover:text-white">
              Đăng nhập
            </Link>
            <Link
              href="/login"
              className="rounded-lg bg-white px-3.5 py-2 text-sm font-semibold text-black transition-colors hover:bg-neutral-200"
            >
              Đăng ký
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* ── Phần đầu ─────────────────────────────────── */}
        <section className="relative">
          <div className={styles.grid} />
          <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-4 pb-20 pt-16 sm:px-6 md:pt-24 lg:grid-cols-[1.15fr_1fr] lg:gap-10 lg:pb-28">
            <div className="text-center lg:text-left">
              <p style={enterDelay(0)} className={`${styles.enter} inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 font-mono text-[11px] uppercase tracking-[0.18em] text-neutral-400`}>
                <span className="h-1.5 w-1.5 rounded-full bg-white" aria-hidden="true" />
                Trợ lý AI · Tiếng Việt · Miễn phí
              </p>
              <h1 style={enterDelay(90)} className={`${styles.enter} mx-auto mt-6 max-w-2xl text-[2.6rem] font-semibold leading-[1.05] tracking-[-0.035em] sm:text-6xl lg:mx-0 lg:text-7xl`}>
                Trò chuyện thông minh cùng{" "}
                <span className="bg-gradient-to-b from-white to-neutral-500 bg-clip-text text-transparent">NovaChat AI</span>
                <span className={styles.cursor} aria-hidden="true" />
              </h1>
              <p style={enterDelay(180)} className={`${styles.enter} mx-auto mt-6 max-w-xl text-base leading-relaxed text-neutral-400 sm:text-lg lg:mx-0`}>
                Hỏi đáp, viết code, đọc ảnh, PDF và Word. Câu trả lời hiện ra ngay khi mô hình đang viết, chạy trên
                Gemini của Google cùng hai mô hình tự host.
              </p>
              <div style={enterDelay(270)} className={`${styles.enter} mt-9 flex flex-col justify-center gap-3 sm:flex-row lg:justify-start`}>
                <Link href="/login" className={primaryButton}>
                  Trò chuyện ngay
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <a href="#tinh-nang" className={ghostButton}>
                  Xem tính năng
                </a>
              </div>
              <p style={enterDelay(360)} className={`${styles.enter} mt-8 hidden font-mono text-[11px] uppercase tracking-[0.18em] text-neutral-500 sm:block`}>
                Streaming · Tra cứu web · Xuất PDF / Word
              </p>
            </div>

            {/* Logo 3D trong khung có dấu + ở góc */}
            <div style={enterDelay(200)} className={`${styles.enter} relative mx-auto flex aspect-square w-full max-w-[240px] items-center justify-center border border-white/10 bg-[#080808]/60 sm:max-w-[380px]`}>
              <CornerMarks />
              <div className={`${styles.glow} inset-[12%]`} />
              <span className="absolute left-3 top-3 font-mono text-[10px] uppercase tracking-[0.2em] text-neutral-600">
                Nova / 3D
              </span>
              <NovaEmblem />
            </div>
          </div>
        </section>

        {/* ── Con số ───────────────────────────────────── */}
        <section aria-label="Con số" className="border-y border-white/10">
          <dl className="mx-auto grid max-w-6xl grid-cols-2 lg:grid-cols-4">
            {stats.map((stat, i) => (
              <div
                key={stat.label}
                style={stagger(i)}
                className={`${styles.reveal} flex flex-col border-white/10 px-4 py-8 sm:px-6 ${i % 2 === 1 ? "border-l" : ""} ${i >= 2 ? "border-t lg:border-t-0" : ""} ${i === 2 ? "lg:border-l" : ""}`}
              >
                <dt className="mt-2 text-xs text-neutral-500 sm:text-sm">{stat.label}</dt>
                <dd className="order-first font-mono text-4xl font-medium tracking-tight text-white sm:text-5xl">
                  {String(stat.value).padStart(2, "0")}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        {/* ── Xem trước ────────────────────────────────── */}
        <section className="relative mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-28">
          <div className={`${styles.reveal} mx-auto max-w-2xl text-center`}>
            <SectionLabel index="01">Xem trước</SectionLabel>
            <h2 className="mt-4 text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">Hỏi gì cũng được, trả lời rõ ràng.</h2>
            <p className="mt-4 text-neutral-400">
              Markdown, bảng, công thức và khối code có tô màu cú pháp, cùng nhãn cho biết mô hình nào đã trả lời.
            </p>
          </div>
          <div className={`${styles.reveal} relative mx-auto mt-12 max-w-3xl`}>
            <div className={`${styles.glow} -inset-x-20 -top-10 h-64`} />
            <div className="relative">
              <ChatPreview />
            </div>
          </div>
        </section>

        {/* ── Tính năng ────────────────────────────────── */}
        <section id="tinh-nang" className="scroll-mt-16 border-t border-white/10">
          <div className={`${styles.reveal} mx-auto max-w-6xl px-4 pt-20 sm:px-6 lg:pt-28`}>
            <SectionLabel index="02">Tính năng</SectionLabel>
            <h2 className="mt-4 max-w-2xl text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">
              Đủ thứ bạn cần cho một buổi làm việc với AI.
            </h2>
          </div>
          <div className="mx-auto mt-12 max-w-6xl px-4 pb-20 sm:px-6 lg:pb-28">
            <ul className="grid border-l border-t border-white/10 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map(({ icon: Icon, title, body }, i) => (
                <li
                  key={title}
                  style={stagger(i % 3)}
                  className={`${styles.reveal} group relative border-b border-r border-white/10 p-6 transition-colors duration-200 hover:bg-white/[0.03] sm:p-8`}
                >
                  <div className="flex items-center justify-between">
                    <Icon className="h-5 w-5 text-neutral-300 transition-colors group-hover:text-white" strokeWidth={1.5} aria-hidden="true" />
                    <span className="font-mono text-[11px] text-neutral-600">{String(i + 1).padStart(2, "0")}</span>
                  </div>
                  <h3 className="mt-8 font-medium text-white">{title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-neutral-400">{body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ── Mô hình ──────────────────────────────────── */}
        <section id="mo-hinh" className="scroll-mt-16 border-t border-white/10 bg-[#080808]">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-28">
            <div className={`${styles.reveal} grid gap-6 lg:grid-cols-[1fr_1.4fr] lg:items-end`}>
              <div>
                <SectionLabel index="03">Mô hình</SectionLabel>
                <h2 className="mt-4 text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">Chọn mức, không cần chọn tên.</h2>
              </div>
              <p className="text-neutral-400 lg:pb-1">
                Mỗi mức là một chuỗi mô hình có thứ tự. Bạn chỉ chọn mức chất lượng, NovaChat tự lo phần còn lại khi
                một mô hình hết lượt hoặc đang quá tải.
              </p>
            </div>

            <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {tiers.map(([id, tier], i) => {
                const local = tier.chain[0].provider === "ollama";
                return (
                  <article
                    key={id}
                    style={stagger(i)}
                    className={`${styles.reveal} flex flex-col rounded-xl border border-white/10 bg-[#050505] p-6 transition-colors duration-200 hover:border-white/30`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-neutral-500">
                        {local ? "Ollama · tự host" : "Gemini · đám mây"}
                      </span>
                      {tierCanSearch(id) && (
                        <span className="rounded border border-white/20 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-300">
                          Web
                        </span>
                      )}
                    </div>
                    <h3 className="mt-5 text-xl font-semibold tracking-tight text-white">{tier.label}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-neutral-400">{TIER_NOTES[id]}</p>
                    <ol className="mt-6 space-y-2 border-t border-white/10 pt-5 font-mono text-xs text-neutral-400">
                      {tier.chain.map((link, i) => (
                        <li key={link.id} className="flex gap-2">
                          <span className="text-neutral-600">{i + 1}.</span>
                          <span className="min-w-0">{link.name}</span>
                        </li>
                      ))}
                      {tier.visionModel && (
                        <li className="flex gap-2 text-neutral-500">
                          <span className="text-neutral-600">◇</span>
                          <span className="min-w-0">Ảnh: {tier.visionModel.name}</span>
                        </li>
                      )}
                    </ol>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* ── Cách dùng ────────────────────────────────── */}
        <section id="cach-dung" className="scroll-mt-16 border-t border-white/10">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-28">
            <div className={styles.reveal}>
              <SectionLabel index="04">Cách dùng</SectionLabel>
              <h2 className="mt-4 text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">Ba bước để bắt đầu.</h2>
            </div>
            <ol className="mt-12 grid gap-10 md:grid-cols-3 md:gap-0">
              {STEPS.map((step, i) => (
                <li key={step.title} style={stagger(i)} className={`${styles.reveal} relative md:pr-10`}>
                  <div className="flex items-center gap-4">
                    <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full border border-white/20 bg-[#050505] font-mono text-sm text-white">
                      {i + 1}
                    </span>
                    {i < STEPS.length - 1 && <span className="hidden h-px flex-1 bg-white/10 md:block" aria-hidden="true" />}
                  </div>
                  <h3 className="mt-6 font-medium text-white">{step.title}</h3>
                  <p className="mt-2 max-w-xs text-sm leading-relaxed text-neutral-400">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ── Hỏi đáp ──────────────────────────────────── */}
        <section id="hoi-dap" className="scroll-mt-16 border-t border-white/10">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_1.6fr] lg:py-28">
            <div className={styles.reveal}>
              <SectionLabel index="05">Hỏi đáp</SectionLabel>
              <h2 className="mt-4 text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">Câu hỏi thường gặp.</h2>
            </div>
            <div className="border-t border-white/10">
              {FAQ.map((item, i) => (
                <details key={item.q} style={stagger(i)} className={`${styles.reveal} group border-b border-white/10`}>
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-left font-medium text-neutral-100 transition-colors hover:text-white [&::-webkit-details-marker]:hidden">
                    {item.q}
                    <Plus
                      className="h-4 w-4 flex-shrink-0 text-neutral-500 transition-transform duration-200 group-open:rotate-45 motion-reduce:transition-none"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  </summary>
                  <p className="pb-5 pr-10 text-sm leading-relaxed text-neutral-400">{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* ── Lời mời cuối ─────────────────────────────── */}
        <section className="border-t border-white/10 px-4 py-20 sm:px-6 lg:py-28">
          <div className={`${styles.reveal} relative mx-auto max-w-6xl overflow-hidden border border-white/10 px-6 py-16 text-center sm:py-20`}>
            <CornerMarks />
            <div className={styles.grid} />
            <div className={`${styles.glow} inset-x-[15%] -bottom-1/2 top-0`} />
            <div className="relative">
              <h2 className="mx-auto max-w-2xl text-3xl font-semibold tracking-[-0.03em] sm:text-5xl">
                Câu hỏi tiếp theo của bạn bắt đầu ở đây.
              </h2>
              <p className="mx-auto mt-4 max-w-md text-neutral-400">Miễn phí, không cần cài đặt, dùng ngay trên trình duyệt.</p>
              <Link href="/login" className={`${primaryButton} mt-8`}>
                Bắt đầu trò chuyện
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* ── Chân trang ─────────────────────────────────── */}
      <footer className="border-t border-white/10">
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-10 px-4 py-12 sm:grid-cols-[1.5fr_1fr_1fr] sm:px-6">
          <div className="col-span-2 sm:col-span-1">
            <div className="flex items-center gap-2.5">
              <NovaLogo size={26} className="rounded-[25%]" />
              <span className="font-semibold tracking-tight">NovaChat AI</span>
            </div>
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-neutral-500">
              Trợ lý AI trò chuyện bằng tiếng Việt, viết bằng Next.js và Gemini.
            </p>
          </div>
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-neutral-600">Sản phẩm</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              {NAV.map((item) => (
                <li key={item.href}>
                  <a href={item.href} className="text-neutral-400 transition-colors hover:text-white">
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-neutral-600">Tài khoản</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li>
                <Link href="/login" className="text-neutral-400 transition-colors hover:text-white">
                  Đăng nhập
                </Link>
              </li>
              <li>
                <Link href="/login" className="text-neutral-400 transition-colors hover:text-white">
                  Đăng ký
                </Link>
              </li>
              <li>
                <a
                  href="https://github.com/duc150905"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-neutral-400 transition-colors hover:text-white"
                >
                  GitHub
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </li>
            </ul>
          </div>
        </div>
        <div className="border-t border-white/10">
          <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-xs text-neutral-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p>
              © 2026 NovaChat AI. Phát triển bởi{" "}
              <a
                href="https://github.com/duc150905"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-neutral-300 underline decoration-white/20 underline-offset-4 transition hover:text-white hover:decoration-white/60"
              >
                Lê Phỉ Minh Đức
              </a>
              .
            </p>
            <p className="font-mono uppercase tracking-[0.16em] text-neutral-600">Next.js 16 · Gemini · Supabase</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
