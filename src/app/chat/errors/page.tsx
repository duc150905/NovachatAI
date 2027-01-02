import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getSignedInUser } from "@/lib/two-factor";
import { isOwner } from "@/lib/owner";
import { getErrorLogEntries, markErrorsSeen } from "../error-log-actions";

/**
 * Nơi chủ app đọc những gì đã hỏng.
 *
 * `notFound()` chứ không phải trang "không có quyền", y hệt trang phản hồi:
 * trả 403 là xác nhận trang này tồn tại. Ở đây điều đó đắt hơn hẳn — trang
 * chứa stack trace và nhãn ngữ cảnh nội bộ, tức là tấm bản đồ cấu trúc app
 * kèm danh sách chỗ đang hỏng. Với người khác, nó đơn giản là không có.
 */
export const dynamic = "force-dynamic";

/** Ngày giờ tính ở server; đủ dùng vì trang này chỉ một người mở. */
const formatTime = (date: Date) =>
  new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" }).format(date);

export default async function ErrorLogPage() {
  const supabase = await createClient();
  const user = await getSignedInUser(supabase);

  if (!isOwner(user?.id)) notFound();

  // ĐỌC TRƯỚC, đánh dấu SAU. Ngược lại thì mọi thứ đều là "đã xem" ngay trong
  // chính lượt mở đầu tiên, và cái nhãn "mới" — thứ khiến trang này đáng mở —
  // không bao giờ hiện ra được lần nào.
  const groups = await getErrorLogEntries();
  await markErrorsSeen();

  const unseen = groups.reduce((sum, group) => sum + group.unseen, 0);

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
          <h1 className="text-[22px] font-bold tracking-tight">Lỗi</h1>
        </div>

        {groups.length === 0 ? (
          <p className="text-[14px]" style={{ color: "var(--nc-sb-muted)" }}>
            Chưa ghi được lỗi nào trong 30 ngày qua.
          </p>
        ) : (
          <>
            <p className="text-[14px]" style={{ color: "var(--nc-sb-muted)" }}>
              {groups.length} loại lỗi{unseen > 0 ? `, ${unseen} lần chưa xem` : ""}. Gộp theo
              cùng một lỗi, mới nhất trước. Hàng cũ hơn 30 ngày đã được dọn.
            </p>

            <div className="space-y-3">
              {groups.map((group) => (
                <article
                  key={group.fingerprint}
                  className="rounded-2xl border p-4 space-y-2.5"
                  style={{ borderColor: "var(--nc-popup-border)" }}
                >
                  <div
                    className="flex flex-wrap items-center gap-2 text-[13px]"
                    style={{ color: "var(--nc-sb-muted)" }}
                  >
                    {group.unseen > 0 && (
                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                    )}
                    <span className="font-medium">{group.context}</span>
                    <span aria-hidden="true">·</span>
                    <time dateTime={group.occurredAt.toISOString()}>
                      {formatTime(group.occurredAt)}
                    </time>
                    {/* Số lần lặp là thông tin đắt nhất trên dòng này: nó phân
                        biệt "một người xui" với "app đang hỏng liên tục". */}
                    {group.total > 1 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{group.total} lần</span>
                      </>
                    )}
                    {group.unseen > 0 && (
                      <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-amber-300">
                        {group.unseen} mới
                      </span>
                    )}
                  </div>

                  <p className="text-[14px] font-medium leading-relaxed break-words">
                    {group.message}
                  </p>

                  {/* Gợi ý nối hàng, KHÔNG phải khẳng định — và chữ trên màn
                      hình phải nói đúng như vậy. Nó dựa vào "cùng người dùng,
                      cách nhau vài giây", đủ để lần ra nhưng không đủ để tin. */}
                  {group.related && (
                    <p className="text-[12px]" style={{ color: "var(--nc-sb-muted)" }}>
                      Có thể cùng lúc với{" "}
                      <span className="font-medium">{group.related.context}</span>
                      {" — "}
                      <span className="italic">{group.related.message.slice(0, 120)}</span>
                    </p>
                  )}

                  {/* Stack gập lại: nó dài và gần như luôn thừa cho tới đúng lúc
                      cần, và mở sẵn thì một lỗi đẩy mọi lỗi khác khỏi màn hình. */}
                  {group.stack && (
                    <details className="text-[12px]">
                      <summary
                        className="cursor-pointer select-none"
                        style={{ color: "var(--nc-sb-muted)" }}
                      >
                        Stack
                      </summary>
                      <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words rounded-xl bg-black/20 p-3 leading-relaxed">
                        {group.stack}
                      </pre>
                    </details>
                  )}
                </article>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
