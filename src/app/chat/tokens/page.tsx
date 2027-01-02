import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getSignedInUser } from "@/lib/two-factor";
import { isOwner } from "@/lib/owner";
import { getModelDisplayName } from "@/lib/models";
import { getTokenUsage, type TokenTotals } from "../token-usage-actions";

/**
 * Nơi chủ app xem token đã tốn, theo người dùng và theo model.
 *
 * `notFound()` chứ không phải trang "không có quyền", như trang Lỗi và trang
 * Phản hồi: trả 403 là xác nhận trang này tồn tại.
 */
export const dynamic = "force-dynamic";

const RANGES = [
  { days: 1, label: "Hôm nay" },
  { days: 7, label: "7 ngày" },
  { days: 30, label: "30 ngày" },
];

const formatNumber = (value: number) => new Intl.NumberFormat("vi-VN").format(value);

export default async function TokenUsagePage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string | string[] }>;
}) {
  const supabase = await createClient();
  const user = await getSignedInUser(supabase);

  if (!isOwner(user?.id)) notFound();

  const requested = Number((await searchParams).days);
  const { days } = RANGES.find((range) => range.days === requested) ?? RANGES[0];
  const report = await getTokenUsage(days);

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-2xl px-4 py-8 max-sm:pt-16 space-y-6">
        <div className="flex items-center gap-3">
          <Link
            href="/chat"
            className="rounded-lg p-1.5 transition-colors hover:bg-nc-popup-hover"
            aria-label="Quay lại trò chuyện"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <h1 className="text-[22px] font-bold tracking-tight">Token</h1>
        </div>

        <nav className="flex gap-2 text-[14px]" aria-label="Khoảng thời gian">
          {RANGES.map((range) => (
            <Link
              key={range.days}
              href={`/chat/tokens?days=${range.days}`}
              aria-current={range.days === days ? "page" : undefined}
              className={`rounded-full border px-3 py-1.5 transition-colors hover:bg-nc-popup-hover ${
                range.days === days ? "font-semibold" : ""
              }`}
              style={{
                borderColor: "var(--nc-popup-border)",
                backgroundColor: range.days === days ? "var(--nc-popup-hover)" : undefined,
              }}
            >
              {range.label}
            </Link>
          ))}
        </nav>

        {report.total.calls === 0 ? (
          <Muted>Chưa có lần gọi model nào trong khoảng này.</Muted>
        ) : (
          <>
            <div className="space-y-1">
              <p className="text-[28px] font-bold tracking-tight tabular-nums">
                {formatNumber(report.total.input + report.total.output)}
              </p>
              <Muted>
                token qua {formatNumber(report.total.calls)} lần gọi model, trong đó{" "}
                {formatNumber(report.titles.calls)} lần đặt tên đoạn chat (
                {formatNumber(report.titles.input + report.titles.output)} token).
                {report.total.estimated > 0 &&
                  ` ${formatNumber(report.total.estimated)} lần là số ước tính, vì câu trả lời bị dừng hoặc đứt giữa chừng.`}
              </Muted>
            </div>

            <UsageTable
              title="Theo model"
              rows={report.byModel.map((row) => ({
                ...row,
                key: row.model,
                name: getModelDisplayName(row.model),
              }))}
            />
            <UsageTable
              title="Theo người dùng"
              rows={report.byUser.map((row) => ({
                ...row,
                key: row.userId ?? "deleted",
                name: row.email ?? (row.userId ? row.userId : "Tài khoản đã xoá"),
              }))}
            />
          </>
        )}
      </div>
    </div>
  );
}

function Muted({ children }: { children: ReactNode }) {
  return (
    <p className="text-[14px]" style={{ color: "var(--nc-sb-muted)" }}>
      {children}
    </p>
  );
}

function UsageTable({
  title,
  rows,
}: {
  title: string;
  rows: (TokenTotals & { key: string; name: string })[];
}) {
  return (
    <section className="space-y-2">
      <h2 className="text-[15px] font-semibold">{title}</h2>
      <div
        className="overflow-x-auto rounded-2xl border"
        style={{ borderColor: "var(--nc-popup-border)" }}
      >
        <table className="w-full text-[14px]">
          <thead className="text-[13px]" style={{ color: "var(--nc-sb-muted)" }}>
            <tr>
              <th className="px-4 py-2.5 text-left font-medium">Tên</th>
              <th className="px-4 py-2.5 text-right font-medium">Lần gọi</th>
              <th className="px-4 py-2.5 text-right font-medium">Vào</th>
              <th className="px-4 py-2.5 text-right font-medium">Ra</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className="border-t" style={{ borderColor: "var(--nc-popup-border)" }}>
                <td className="px-4 py-2.5 break-all">{row.name}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{formatNumber(row.calls)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{formatNumber(row.input)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{formatNumber(row.output)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
