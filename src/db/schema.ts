import { pgTable, uuid, text, timestamp, boolean, jsonb, index } from "drizzle-orm/pg-core";

// Bảng lưu trữ danh sách phiên chat (Chat Sessions)
export const chats = pgTable(
  "chats",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(), // Liên kết với ID người dùng từ Supabase Auth
    title: text("title").notNull(),     // Tiêu đề cuộc chat (ví dụ: "Hỏi về Next.js")
    pinned: boolean("pinned").notNull().default(false), // Ghim cuộc trò chuyện lên đầu danh sách
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("chats_user_id_pinned_created_at_idx").on(
      table.userId,
      table.pinned,
      table.createdAt
    ),
  ]
);

export type MessageAttachment = {
  mediaType: string;
  filename?: string;
  url: string;
};

// Bảng lưu trữ chi tiết các tin nhắn trong mỗi phiên chat
export const messages = pgTable(
  "messages",
  {
    // id là text (không phải uuid) vì được sinh ra bởi AI SDK ở phía client và
    // lưu lại nguyên vẹn — không có default ở đây, để nếu thiếu id thì lỗi sẽ
    // báo ngay thay vì âm thầm tạo id mới. Nhờ vậy "xóa mọi tin nhắn sau tin X"
    // trở thành một truy vấn trực tiếp, thay vì phải xóa và ghi lại toàn bộ.
    id: text("id").primaryKey(),
    chatId: uuid("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }), // Tự động xóa tin nhắn nếu xóa phiên chat
    role: text("role", { enum: ["system", "user", "assistant", "tool"] }).notNull(), // Vai trò của người gửi
    content: text("content").notNull(), // Nội dung văn bản của tin nhắn
    attachments: jsonb("attachments").$type<MessageAttachment[]>(), // Ảnh đính kèm (nếu có)
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("messages_chat_id_created_at_idx").on(table.chatId, table.createdAt),
  ]
);
