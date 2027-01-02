import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ThumbsDown, ThumbsUp } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getSignedInUser } from "@/lib/two-factor";
import { isOwner } from "@/lib/owner";
import { getFeedbackEntries } from "../feedback-actions";
import { getModelDisplayName } from "@/lib/models";

/**
 * Nơi chủ app đọc phản hồi like/dislike của người dùng.
 *
 * Tồn tại vì hộp thoại phản hồi nói với người dùng rằng ý kiến của họ được gửi
 * tới người phát triển. Không có trang này thì câu đó gần như là nói dối — dữ
 * liệu nằm trong một cột và chỉ mở database mới đọc được.
 *
 * `notFound()` chứ không phải trang "không có quyền": trả về 403 là xác nhận
 * trang này tồn tại. Với người không phải chủ app thì nó đơn giản là không có.
 */
export default async function FeedbackPage() {
  const supabase = await createClient();
  const user = await getSignedInUser(supabase);

  if (!isOwner(user?.id)) notFound();

  const entries = await getFeedbackEntries();
  const likes = entries.filter((e) => e.feedback === "up").length;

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
          <h1 className="text-[22px] font-bold tracking-tight">Phản hồi</h1>
        </div>

        {entries.length === 0 ? (
          <p className="text-[14px]" style={{ color: "var(--nc-sb-muted)" }}>
            Chưa có ai bấm thích hoặc không thích câu trả lời nào.
          </p>
        ) : (
          <>
            <p className="text-[14px]" style={{ color: "var(--nc-sb-muted)" }}>
              {entries.length} phản hồi — {likes} thích, {entries.length - likes} không thích.
              Mới nhất trước.
            </p>

            <div className="space-y-3">
              {entries.map((entry) => (
                <article
                  key={entry.messageId}
                  className="rounded-2xl border p-4 space-y-2.5"
                  style={{ borderColor: "var(--nc-popup-border)" }}
                >
                  <div className="flex items-center gap-2 text-[13px]" style={{ color: "var(--nc-sb-muted)" }}>
                    {entry.feedback === "up" ? (
                      <ThumbsUp className="h-4 w-4 text-emerald-400" />
                    ) : (
                      <ThumbsDown className="h-4 w-4 text-red-400" />
                    )}
                    <span className="truncate">{entry.chatTitle}</span>
                    <span aria-hidden="true">·</span>
                    <time dateTime={entry.createdAt.toISOString()}>
                      {new Intl.DateTimeFormat("vi-VN", {
                        dateStyle: "short",
                        timeStyle: "short",
                      }).format(entry.createdAt)}
                    </time>
                    {entry.model && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{getModelDisplayName(entry.model)}</span>
                      </>
                    )}
                  </div>

                  {/* Lý do người dùng tự gõ là phần đáng đọc nhất — nó là thứ duy
                      nhất họ chủ động viết ra — nên để nổi lên trên nội dung câu
                      trả lời, không lẫn vào cùng một cỡ chữ. */}
                  {entry.feedbackReason && (
                    <p className="text-[14px] font-medium leading-relaxed">
                      “{entry.feedbackReason}”
                    </p>
                  )}

                  {/* Cắt ngắn: trang này để LƯỚT xem có gì đáng chú ý, không phải
                      để đọc lại toàn bộ câu trả lời. Muốn đọc đủ thì mở đoạn chat. */}
                  <p
                    className="text-[13px] leading-relaxed line-clamp-4 whitespace-pre-wrap"
                    style={{ color: "var(--nc-sb-muted)" }}
                  >
                    {entry.content}
                  </p>
                </article>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
