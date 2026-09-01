"use server";

import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { chats, messages, sharedChats, type SharedMessage } from "@/db/schema";
import { getRequiredUser } from "@/lib/require-user";
import { loggedAction } from "@/lib/logged-action";

export type SharedChatSummary = {
  id: string;
  chatId: string;
  title: string;
  createdAt: Date;
};

export async function createSharedChat(chatId: string): Promise<string> {
  return loggedAction("chat/tạo link chia sẻ", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;

    // Kiểm quyền sở hữu TRƯỚC khi đọc tin nhắn: không có bước này thì ai biết
    // chatId của người khác cũng chép được cuộc trò chuyện của họ ra link công khai.
    const [chat] = await db
      .select()
      .from(chats)
      .where(and(eq(chats.id, chatId), eq(chats.userId, user.id)))
      .limit(1);

    if (!chat) throw new Error("Không tìm thấy cuộc trò chuyện");

    const rows = await db
      .select()
      .from(messages)
      .where(eq(messages.chatId, chatId))
      .orderBy(asc(messages.createdAt));

    // Liệt kê từng trường thay vì trải cả hàng: `feedback` và `feedbackReason`
    // không được đi ra ngoài, và cách viết này khiến việc thêm cột mới vào bảng
    // messages KHÔNG tự động rò rỉ cột đó ra trang công khai.
    const snapshot: SharedMessage[] = rows.map((row) => ({
      id: row.id,
      role: row.role,
      content: row.content,
      attachments: row.attachments ?? null,
      // Cột mới KHÔNG tự đi theo vì phần chép này liệt kê từng trường một —
      // chủ ý đó chặn việc rò cột mới ra trang công khai, nhưng cũng có nghĩa
      // là mỗi thứ muốn ra ngoài đều phải thêm bằng tay.
      sources: row.sources ?? null,
      searchEntryPoint: row.searchEntryPoint ?? null,
      createdAt: row.createdAt.toISOString(),
    }));

    const [share] = await db
      .insert(sharedChats)
      .values({
        userId: user.id,
        chatId,
        title: chat.title,
        messages: snapshot,
      })
      .returning({ id: sharedChats.id });

    return share.id;
  });
}

/** Danh sách link công khai của người đang đăng nhập, mới nhất trước. */
export async function getSharedChats(): Promise<SharedChatSummary[]> {
  return loggedAction("chat/danh sách link chia sẻ", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;

    return db
      .select({
        id: sharedChats.id,
        chatId: sharedChats.chatId,
        title: sharedChats.title,
        createdAt: sharedChats.createdAt,
      })
      .from(sharedChats)
      .where(eq(sharedChats.userId, user.id))
      .orderBy(desc(sharedChats.createdAt));
  });
}

/**
 * Xoá một link. Điều kiện `userId` nằm ngay trong câu WHERE chứ không phải một
 * lệnh kiểm riêng phía trên: gộp vào một câu thì không có khe hở nào giữa lúc
 * kiểm và lúc xoá, và xoá nhầm là mất vĩnh viễn.
 *
 * CỐ TÌNH không gọi revalidatePath, giống setMessageFeedback: không có gì render
 * phía server đọc bảng này — hộp thoại quản lý tự gọi getSharedChats từ client
 * rồi tự bỏ dòng vừa xoá khỏi danh sách. Gọi revalidate ở đây chỉ dựng lại layout
 * chat cho một thứ layout đó không hề hiển thị.
 */
export async function deleteSharedChat(shareId: string): Promise<void> {
  return loggedAction("chat/xoá link chia sẻ", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;
    await db
      .delete(sharedChats)
      .where(and(eq(sharedChats.id, shareId), eq(sharedChats.userId, user.id)));
  });
}

/** Xoá mọi link của người đang đăng nhập. */
export async function deleteAllSharedChats(): Promise<void> {
  return loggedAction("chat/xoá tất cả link chia sẻ", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;
    await db.delete(sharedChats).where(eq(sharedChats.userId, user.id));
  });
}
