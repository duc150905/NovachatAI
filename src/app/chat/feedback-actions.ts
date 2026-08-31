"use server";

import { and, desc, eq, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { chats, messages, MESSAGE_FEEDBACK_VALUES, type MessageFeedback } from "@/db/schema";
import { isOwner } from "@/lib/owner";
import { getRequiredUser } from "@/lib/require-user";
import { ForbiddenError } from "@/lib/action-errors";
import { loggedAction } from "@/lib/logged-action";
import { MAX_FEEDBACK_REASON_LENGTH } from "@/lib/feedback";

/**
 * Lưu hoặc xoá phản hồi thích / không thích của một câu trả lời.
 *
 * `value === null` nghĩa là người dùng bấm lại đúng nút đang sáng để bỏ dấu.
 *
 * CỐ TÌNH không gọi revalidatePath: client đã tự cập nhật trạng thái nút ngay khi
 * bấm, nên làm mới lại server component chỉ tốn một vòng và có nguy cơ dựng lại
 * cây tin nhắn giữa lúc đang trò chuyện.
 */
export async function setMessageFeedback(
  messageId: string,
  value: MessageFeedback | null,
  reason?: string
) {
  return loggedAction("chat/phản hồi", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;

    // `value` khai kiểu MessageFeedback | null, nhưng đây là server action — tức
    // một HTTP endpoint bình thường — nên kiểu khai báo chỉ là lời hứa của một
    // caller tử tế (client TypeScript của chính app), không phải điều gì được đảm
    // bảo lúc chạy. Ai đó copy lại request POST này từ DevTools rồi tự đổi value
    // thành "wat" vẫn gọi tới được đây, vì không còn trình biên dịch nào đứng giữa
    // để chặn nữa. Kiểm lại đúng với MESSAGE_FEEDBACK_VALUES trước khi ghi, giống
    // cách renameChatSession không tin `title` truyền vào — ép kiểu về string[] để
    // so sánh không dựa vào việc TS đã "thu hẹp" value theo hướng có lợi cho ta.
    if (value !== null && !(MESSAGE_FEEDBACK_VALUES as readonly string[]).includes(value)) {
      throw new Error("Giá trị feedback không hợp lệ");
    }

    // messageId đến từ client nên không được tin: nếu không kiểm, bất kỳ ai cũng
    // đặt được phản hồi lên tin nhắn trong đoạn chat của người khác. Bảng messages
    // không giữ user_id, nên quyền sở hữu phải tra qua chats — cùng cách mà
    // api/chat/route.ts kiểm truncateAfterMessageId.
    const owned = await db
      .select({ id: messages.id })
      .from(messages)
      .innerJoin(chats, eq(messages.chatId, chats.id))
      .where(and(eq(messages.id, messageId), eq(chats.userId, user.id)))
      .limit(1);

    if (owned.length === 0) {
      throw new Error("Không tìm thấy tin nhắn hoặc không có quyền truy cập");
    }

    // Cùng cách renameChatSession giới hạn `title`: cắt về một trần cứng để một
    // request tự ghép tay không nhét được vào DB một chuỗi vài trăm KB. Con số
    // lấy từ MAX_FEEDBACK_REASON_LENGTH — CÙNG hằng số mà ô nhập ở client dùng,
    // nên không bao giờ có chuyện client cho gõ nhiều hơn server giữ. Chuỗi rỗng
    // sau khi trim (kể cả chuỗi toàn khoảng trắng) trở thành null thay vì "" — để
    // không tồn tại một "lý do" rỗng khác với việc không có lý do.
    const trimmedReason = reason?.trim().slice(0, MAX_FEEDBACK_REASON_LENGTH) || null;

    await db
      .update(messages)
      .set({
        feedback: value,
        // Lý do chỉ thuộc về "down". Bỏ dấu hay chuyển sang "up" mà giữ lại lý do
        // cũ sẽ để trong DB một câu giải thích mồ côi, không còn gắn với gì cả.
        feedbackReason: value === "down" ? trimmedReason : null,
      })
      .where(eq(messages.id, messageId));
  });
}

export type FeedbackEntry = {
  messageId: string;
  chatId: string;
  chatTitle: string;
  content: string;
  feedback: MessageFeedback;
  feedbackReason: string | null;
  model: string | null;
  createdAt: Date;
};

/** Số phản hồi đọc một lần. Đủ nhiều để thấy xu hướng, đủ ít để trang không ì. */
const FEEDBACK_PAGE_SIZE = 100;

/**
 * Mọi phản hồi like/dislike trong app, mới nhất trước — CHỈ chủ app đọc được.
 *
 * Có hàm này vì hộp thoại phản hồi nói với người dùng rằng ý kiến của họ "được
 * gửi tới người phát triển NovaChat". Trước đó câu ấy gần như là nói dối: giá
 * trị nằm im trong một cột và cách duy nhất để đọc là mở thẳng database.
 *
 * Trả về nội dung câu TRẢ LỜI của model, không trả về câu hỏi của người dùng.
 * Phản hồi là ý kiến về câu trả lời, nên câu trả lời là thứ cần đọc; kéo theo
 * cả phần người dùng gõ là đọc nhiều hơn mức việc này cần.
 *
 * Guard nằm ngay đây chứ không chỉ ở trang: server action là một endpoint, gọi
 * thẳng được từ bên ngoài mà không đi qua trang nào.
 */
export async function getFeedbackEntries(): Promise<FeedbackEntry[]> {
  return loggedAction("chat/đọc phản hồi", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;
    if (!isOwner(user.id)) {
      throw new ForbiddenError();
    }

    const rows = await db
      .select({
        messageId: messages.id,
        chatId: messages.chatId,
        chatTitle: chats.title,
        content: messages.content,
        feedback: messages.feedback,
        feedbackReason: messages.feedbackReason,
        model: messages.model,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .innerJoin(chats, eq(chats.id, messages.chatId))
      .where(isNotNull(messages.feedback))
      .orderBy(desc(messages.createdAt))
      .limit(FEEDBACK_PAGE_SIZE);

    // Cột feedback là text ở tầng DB nên kiểu suy ra là string | null; ràng buộc
    // CHECK trong migration mới là thứ bảo đảm nó chỉ có thể là "up" hoặc "down".
    return rows.map((row) => ({ ...row, feedback: row.feedback as MessageFeedback }));
  });
}
