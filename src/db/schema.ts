import { pgTable, uuid, text, timestamp, boolean, jsonb, index, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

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

// Một nguồn duy nhất cho hai giá trị hợp lệ. Bản thân mảng này chỉ được đọc ở
// một chỗ — cột `feedback` bên dưới (cho cả kiểu TypeScript lẫn CHECK constraint
// trong DB) — còn setMessageFeedback và hai component ở client chỉ import kiểu
// MessageFeedback suy ra từ nó, không đọc mảng. Vẫn để chung một nguồn vì kiểu
// và constraint phải khớp nhau tuyệt đối, không được tự khai lại rồi lệch.
export const MESSAGE_FEEDBACK_VALUES = ["up", "down"] as const;
export type MessageFeedback = (typeof MESSAGE_FEEDBACK_VALUES)[number];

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
    feedback: text("feedback", { enum: MESSAGE_FEEDBACK_VALUES }), // null = chưa bấm
    // Chỉ có nghĩa khi feedback = "down". Bỏ dấu hoặc đổi sang "up" thì phải xoá
    // cột này cùng lúc, xem setMessageFeedback.
    feedbackReason: text("feedback_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("messages_chat_id_created_at_idx").on(table.chatId, table.createdAt),
    // Cột `feedback` chỉ có kiểu MessageFeedback ở tầng TypeScript — enum của
    // Drizzle (dòng trên) không sinh ràng buộc gì trong DB, nên một request tự
    // ghép tay (bỏ qua server action) vẫn ghi được bất kỳ chuỗi nào. Ràng buộc
    // này chặn ngay ở tầng DB, độc lập với việc setMessageFeedback có kiểm hay
    // quên kiểm. NULL vẫn được chấp nhận vì `IN` trả NULL (không phải false)
    // khi vế trái là NULL — khớp với "chưa bấm" của cột này.
    //
    // Cố tình không dùng inArray(): nó sinh ra IN ($1, $2) với giá trị truyền
    // qua tham số ràng buộc — hợp lý cho một câu WHERE chạy ngay, nhưng khi
    // drizzle-kit generate in ra thành văn bản SQL độc lập cho migration thì
    // các tham số đó không được thay giá trị, để lại $1, $2 vô nghĩa trong file
    // .sql. Ghép chuỗi literal bằng sql.raw() ở đây an toàn vì hai giá trị đến
    // từ MESSAGE_FEEDBACK_VALUES — hằng số khai báo ngay phía trên, không phải
    // dữ liệu người dùng.
    check(
      "messages_feedback_valid",
      sql`${table.feedback} in (${sql.join(
        MESSAGE_FEEDBACK_VALUES.map((value) => sql.raw(`'${value}'`)),
        sql.raw(", ")
      )})`
    ),
  ]
);
