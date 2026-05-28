import { pgTable, uuid, text, timestamp } from "drizzle-orm/pg-core";

// Bảng lưu trữ danh sách phiên chat (Chat Sessions)
export const chats = pgTable("chats", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(), // Liên kết với ID người dùng từ Supabase Auth
  title: text("title").notNull(),     // Tiêu đề cuộc chat (ví dụ: "Hỏi về Next.js")
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Bảng lưu trữ chi tiết các tin nhắn trong mỗi phiên chat
export const messages = pgTable("messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  chatId: uuid("chat_id")
    .notNull()
    .references(() => chats.id, { onDelete: "cascade" }), // Tự động xóa tin nhắn nếu xóa phiên chat
  role: text("role", { enum: ["system", "user", "assistant", "tool"] }).notNull(), // Vai trò của người gửi
  content: text("content").notNull(), // Nội dung văn bản của tin nhắn
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
