"use server";

import { db } from "@/db";
import { chats, messages } from "@/db/schema";
import { eq, and, desc, asc } from "drizzle-orm";
import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";

// Lấy thông tin user hiện tại từ Supabase Auth
async function getRequiredUser() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    throw new Error("Chưa đăng nhập");
  }
  return user;
}

// 1. Tạo một phiên chat mới
export async function createChatSession(title: string = "Cuộc trò chuyện mới") {
  const user = await getRequiredUser();

  const [newChat] = await db
    .insert(chats)
    .values({
      userId: user.id,
      title,
    })
    .returning();

  revalidatePath("/chat");
  return newChat.id;
}

// 2. Lấy danh sách các phiên chat của người dùng hiện tại
export async function getChatSessions() {
  const user = await getRequiredUser();

  return await db
    .select()
    .from(chats)
    .where(eq(chats.userId, user.id))
    .orderBy(desc(chats.createdAt));
}

// 3. Lấy tất cả tin nhắn trong một phiên chat
export async function getChatMessages(chatId: string) {
  const user = await getRequiredUser();

  // Kiểm tra quyền sở hữu phiên chat trước khi lấy tin nhắn
  const chatSession = await db
    .select()
    .from(chats)
    .where(and(eq(chats.id, chatId), eq(chats.userId, user.id)))
    .limit(1);

  if (chatSession.length === 0) {
    throw new Error("Không tìm thấy cuộc trò chuyện hoặc không có quyền truy cập");
  }

  return await db
    .select()
    .from(messages)
    .where(eq(messages.chatId, chatId))
    .orderBy(asc(messages.createdAt));
}

// 4. Xóa một phiên chat (sẽ tự động cascade xóa hết tin nhắn liên quan)
export async function deleteChatSession(chatId: string) {
  const user = await getRequiredUser();

  await db
    .delete(chats)
    .where(and(eq(chats.id, chatId), eq(chats.userId, user.id)));

  revalidatePath("/chat");
  // Không dùng redirect() ở đây — client-side sẽ xử lý điều hướng
}
// 5. Lưu một tin nhắn mới vào database (Cả tin nhắn của User và AI)
export async function saveChatMessage({
  chatId,
  role,
  content,
}: {
  chatId: string;
  role: "system" | "user" | "assistant" | "tool";
  content: string;
}) {
  const user = await getRequiredUser();

  // Kiểm tra an ninh: Đảm bảo ông đang đòi lưu tin nhắn này đúng là chủ của phòng chat đó
  const chatSession = await db
    .select()
    .from(chats)
    .where(and(eq(chats.id, chatId), eq(chats.userId, user.id)))
    .limit(1);

  if (chatSession.length === 0) {
    throw new Error("Không có quyền thêm tin nhắn vào cuộc trò chuyện này");
  }

  // Chạy lệnh INSERT vào bảng messages dưới Supabase
  const [newMessage] = await db
    .insert(messages)
    .values({
      chatId,
      role,
      content,
    })
    .returning();

  return newMessage;
}