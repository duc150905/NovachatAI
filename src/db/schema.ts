import {
  boolean,
  check,
  halfvec,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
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

/**
 * Một tệp đính kèm, ở MỘT TRONG HAI dạng.
 *
 * `url` là dạng CŨ: data URL base64 nằm thẳng trong cột jsonb. `path` là dạng
 * MỚI: đường dẫn tới object trong bucket `attachments` (xem lib/storage-paths).
 *
 * Cả hai đều optional và đó là CỐ Ý — không thể chuyển hết dữ liệu cũ trong một
 * nhịp, nên hai dạng phải sống song song. Đúng một trong hai có mặt; dùng
 * `attachmentSource()` thay vì đọc thẳng hai trường này, để chỗ gọi không phải
 * tự nhớ luật đó.
 *
 * `bytes` chỉ cần cho dạng mới: với data URL thì dung lượng suy ngược được từ
 * chính chuỗi base64, còn với đường dẫn thì không có gì để suy — mà cả trần
 * 15MB trong route lẫn cửa sổ lịch sử đều cần con số đó.
 */
/**
 * Một nguồn mà Google Search trả về khi model tra cứu web.
 *
 * `url` KHÔNG phải địa chỉ gốc của trang: Google trả về link chuyển tiếp
 * (`vertexaisearch.cloud.google.com/grounding-api-redirect/...`). Không đổi
 * được, nên giao diện lấy `title` — thứ Google điền bằng TÊN MIỀN — làm nhãn.
 */
export type MessageSource = { url: string; title: string };

export type MessageAttachment = {
  mediaType: string;
  filename?: string;
  url?: string;
  path?: string;
  bytes?: number;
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
    /**
     * Nguồn tra cứu web của lượt trả lời này.
     *
     * NULL nghĩa là "không có nguồn nào để hiện" — và đó là nghĩa DUY NHẤT nó
     * mang. Không dùng mảng rỗng để phân biệt "model không tra cứu" với "tra
     * cứu mà không ra": nhìn từ danh sách part thì hai trường hợp đó giống hệt
     * nhau, nên một cột mang hai nghĩa sẽ có một nghĩa không ai điền đúng được.
     */
    sources: jsonb("sources").$type<MessageSource[]>(),
    /**
     * Khối "Google Search Suggestions" của lượt này, là HTML Google dựng sẵn.
     *
     * KHÁC với `sources`: cột kia nói model đã ĐỌC trang nào, cột này nói model
     * đã TÌM bằng câu gì. Google gửi về nguyên một đoạn HTML kèm `<style>` của
     * họ, và điều khoản Grounding đòi hiển thị nó NGUYÊN BẢN mỗi khi hiện câu
     * trả lời — đó là phần ghi công, đổi lại việc được dùng Google Search trong
     * hạn mức.
     *
     * Lưu chuỗi thô thay vì cả cụm `groundingMetadata` dạng jsonb: cụm đó còn
     * `groundingSupports` dùng được cho chú thích [1][2], nhưng đó là thứ chưa
     * ai cần, và nó phình bảng lớn nhất hệ thống vì một khả năng chưa chắc dùng.
     *
     * NULL, không phải chuỗi rỗng — cùng luật với `sources` ngay trên.
     */
    searchEntryPoint: text("search_entry_point"),
    feedback: text("feedback", { enum: MESSAGE_FEEDBACK_VALUES }), // null = chưa bấm
    // Chỉ có nghĩa khi feedback = "down". Bỏ dấu hoặc đổi sang "up" thì phải xoá
    // cột này cùng lúc, xem setMessageFeedback.
    feedbackReason: text("feedback_reason"),
    // Model THẬT SỰ đã sinh ra câu trả lời này — không phải model được yêu cầu.
    // Hai thứ đó khác nhau khi chuỗi tụt xuống mắt xích dự phòng, và nhãn hiển
    // thị cho người dùng phải nói đúng cái đã chạy.
    //
    // NULL = tin nhắn có trước tính năng chọn model, hoặc tin nhắn của người
    // dùng. Cố ý KHÔNG backfill: những hàng đó thật sự không biết model nào đã
    // trả lời, và điền bừa một giá trị là nói dối ngay trong giao diện.
    //
    // Là `text` tự do chứ không phải enum: model bị gỡ khỏi MODEL_TIERS sau này
    // vẫn phải đọc lại được từ những tin nhắn cũ (xem getModelDisplayName).
    model: text("model"),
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

/**
 * Một tin nhắn trong BẢN CHÉP của cuộc trò chuyện đã chia sẻ.
 *
 * `createdAt` là chuỗi ISO chứ không phải Date: jsonb không có kiểu ngày, nên
 * giá trị đọc ra khỏi cột luôn là chuỗi. Khai đúng như thứ thật sự nằm trong
 * cột, thay vì khai Date rồi để chỗ dùng tự vỡ.
 *
 * KHÔNG có `feedback`: like/dislike là ý kiến riêng của chủ đoạn chat về câu
 * trả lời, không phải nội dung cuộc trò chuyện, nên không đi ra ngoài.
 */
export type SharedMessage = {
  id: string;
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  attachments: MessageAttachment[] | null;
  /** Nguồn tra cứu web, chép cứng lúc tạo link — xem `createSharedChat`. */
  sources: MessageSource[] | null;
  /**
   * Khối gợi ý tìm kiếm của Google, cũng chép cứng.
   *
   * PHẢI đi ra ngoài, khác `feedback`: điều khoản Grounding đòi hiển thị nó mỗi
   * khi hiện một câu trả lời có tra web, mà trang chia sẻ chính là nơi người lạ
   * đọc câu trả lời đó — tức nơi yêu cầu này quan trọng nhất.
   */
  searchEntryPoint: string | null;
  createdAt: string;
};

/**
 * Bản chép đông cứng của một cuộc trò chuyện tại thời điểm bấm chia sẻ.
 *
 * Vì sao CHÉP chứ không trỏ về `messages` kèm mốc thời gian: sửa một tin nhắn
 * cũ sẽ xoá sạch mọi tin nhắn sau nó (`truncateAfterMessageId` trong
 * api/chat/route.ts), nên cách lọc theo mốc sẽ khiến nửa cuối cuộc trò chuyện
 * biến mất khỏi link đã gửi đi, không báo trước ai.
 */
export const sharedChats = pgTable(
  "shared_chats",
  {
    // Chính là mã trong link công khai. uuid v4 = 122 bit ngẫu nhiên, không dò
    // ra được — và đây là lớp bảo vệ DUY NHẤT của trang công khai.
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    // CASCADE: xoá đoạn chat là xoá luôn link. "Xoá" mà thứ đó vẫn nằm công
    // khai trên mạng là một cái bẫy quyền riêng tư.
    chatId: uuid("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    messages: jsonb("messages").$type<SharedMessage[]>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    // Hộp thoại quản lý liệt kê link của một người, mới nhất trước.
    index("shared_chats_user_id_created_at_idx").on(table.userId, table.createdAt),
  ]
);

/**
 * Model nào đang bị cấm gọi, và tới bao giờ.
 *
 * Vì sao cần bảng này thay vì cứ gọi rồi bắt lỗi: `streamText` đã trả Response
 * và đã gửi header đi trước khi lỗi 429 xuất hiện, nên không thể "thử model A,
 * hỏng thì đổi sang B" trong cùng một request. Thay vào đó, ghi lại model nào
 * vừa chết để LẦN SAU không chọn nó nữa.
 *
 * Khoá chính là chính id model: mỗi model có nhiều nhất một cooldown đang hiệu
 * lực, nên `onConflictDoUpdate` là đủ và bảng không bao giờ vượt quá số model
 * trong MODEL_TIERS. Không cần cron dọn dẹp — hàng hết hạn bị bỏ qua khi đọc.
 *
 * Đây là bảng của hệ thống, không thuộc về người dùng nào (xem migration RLS).
 */
export const modelCooldowns = pgTable("model_cooldowns", {
  model: text("model").primaryKey(),
  until: timestamp("until", { withTimezone: true }).notNull(),
  /**
   * Nguyên nhân, dạng `"<loại>: <thông báo gốc của Google>"`.
   *
   * KHÔNG tham gia vào logic — chỉ để mở bảng ra là biết model chết vì hết
   * ngày, hết phút, hay bị gỡ. Không có nó thì mọi cooldown trông giống hệt
   * nhau đúng lúc cần chẩn đoán.
   */
  reason: text("reason").notNull(),
});

/**
 * Bộ đếm lượt gọi model, dùng cho rate limiting.
 *
 * Mỗi hàng là một CỬA SỔ đếm, khoá chính là chuỗi mô tả chính cửa sổ đó:
 *
 *   u:<userId>:<tier>:<ngày>   — một người, một bậc, một ngày
 *   a:<tier>:<ngày>            — cả app, một bậc, một ngày
 *   a:<tier>:h:<giờ>           — cả app, một bậc, một giờ
 *
 * Vì sao đếm theo khoá chuỗi thay vì mỗi lượt gọi một hàng: bảng sự kiện đầy đủ
 * sẽ chính xác hơn và tra cứu được, nhưng nó ghi một hàng mỗi tin nhắn và phải
 * COUNT(*) trên cửa sổ thời gian ở mỗi request. Ở đây chỉ cần một con số, nên
 * một hàng cộng dồn bằng `ON CONFLICT DO UPDATE` là đủ — cùng khuôn với
 * `model_cooldowns`.
 *
 * Cửa sổ là CỐ ĐỊNH (fixed window), không phải trượt: khoá đã chứa sẵn ngày/giờ
 * nên hàng cũ tự hết hiệu lực mà không cần xoá. Cửa sổ trượt sẽ mượt hơn ở ranh
 * giới, nhưng thứ cần bảo vệ ở đây là hạn mức NGÀY của Google — vốn cũng là một
 * cửa sổ cố định.
 *
 * Bảng của hệ thống, không thuộc về người dùng nào (xem migration RLS).
 */
export const usageCounters = pgTable("usage_counters", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  /**
   * Chỉ để dọn dẹp và chẩn đoán, KHÔNG tham gia vào logic — cửa sổ nào còn hiệu
   * lực đã nằm trong `key` rồi. Hàng cũ không tự xoá; số lượng tăng chậm (10
   * người x 2 bậc x 365 ngày là vài nghìn hàng một năm) nên chưa cần cron, mà
   * nếu sau này cần thì đây là cột để lọc.
   */
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Cài đặt riêng của từng người dùng. Một hàng cho mỗi tài khoản, tạo ra lần đầu
 * khi họ lưu một thứ gì đó — KHÔNG tạo sẵn lúc đăng ký, để bảng này không phình
 * theo số tài khoản chưa bao giờ mở trang cài đặt.
 *
 * `user_id` vừa là khoá chính vừa là khoá ngoại tới `auth.users` với ON DELETE
 * CASCADE (thêm bằng tay ở migration 0018 — drizzle-kit không sinh được khoá
 * ngoại xuyên schema). Không có nó thì xoá tài khoản qua dashboard Supabase sẽ
 * để lại hàng mồ côi ở đây, đúng cái đã xảy ra với `chats` và tốn 25MB.
 *
 * `custom_instructions` để NULL nghĩa là chưa đặt gì. Chuỗi rỗng không bao giờ
 * được ghi xuống — xem `normalizeCustomInstructions` trong lib/system-prompt.
 */
export const userSettings = pgTable("user_settings", {
  userId: uuid("user_id").primaryKey(),
  customInstructions: text("custom_instructions"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Lỗi đã xảy ra, để sau khi deploy còn biết mà lần.
 *
 * Trước bảng này, toàn bộ hệ thống quan sát là `console.error` — ra terminal
 * rồi biến mất. Ba lỗi thật trong một ngày (cửa sổ lịch sử đo sai, PDF bị loại
 * khỏi phần gửi model, Word toàn ảnh) đều phải truy bằng cách mổ database bằng
 * tay, và cả ba đều im lặng tuyệt đối: kiểu đúng, test xanh, build sạch.
 *
 * Bảng của HỆ THỐNG, không thuộc về người dùng nào — RLS bật, KHÔNG policy nào,
 * đúng khuôn `model_cooldowns` và `usage_counters`. Nội dung ở đây là thông tin
 * chẩn đoán về chính app; để anon key đọc được là phơi cấu trúc nội bộ và cả
 * stack trace ra ngoài.
 *
 * KHÔNG BAO GIỜ ghi vào đây: nội dung tin nhắn, bytes đính kèm, token, khoá.
 * Một bảng log mà chứa được cuộc trò chuyện của người dùng thì nó không còn là
 * log nữa. Lỗi phải chẩn đoán được bằng ngữ cảnh và stack, không bằng dữ liệu.
 */
export const errorLog = pgTable(
  "error_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull(),
    /** Nhãn chỗ xảy ra: "api/chat", "export/pdf", "client/sidebar"... */
    context: text("context").notNull(),
    message: text("message").notNull(),
    stack: text("stack"),
    /**
     * Ai gặp lỗi — CỐ Ý không có khoá ngoại tới `auth.users`.
     *
     * Khác `chats.user_id` (migration 0016): dữ liệu của người dùng thì phải
     * biến mất cùng họ, còn bản ghi "đã có thứ gì đó hỏng" thì không. Xoá tài
     * khoản không được xoá mất bằng chứng của một lỗi chưa ai sửa.
     */
    userId: uuid("user_id"),
    /**
     * Dấu vân tay để GOM NHÓM: cùng một lỗi lặp năm trăm lần phải hiện thành
     * một dòng kèm số đếm, không phải năm trăm dòng lấp mất mọi thứ khác.
     */
    fingerprint: text("fingerprint").notNull(),
    /** Chủ app đã xem chưa — nguồn cho huy hiệu đếm trên thanh bên. */
    seen: boolean("seen").notNull().default(false),
  },
  (table) => [
    index("error_log_occurred_at_idx").on(table.occurredAt),
    index("error_log_seen_idx").on(table.seen),
  ]
);

/**
 * Model được gọi để làm gì: trả lời, đặt tên đoạn chat, đổi chữ thành vector (RAG),
 * hay viết lại câu hỏi nối tiếp thành câu tìm web.
 */
export type TokenUsageKind = "answer" | "title" | "embed" | "search";

/**
 * Số token đã tốn, MỖI LẦN GỌI MODEL MỘT HÀNG.
 *
 * Không nằm trong `messages` vì hai lý do: sửa hay tạo lại sẽ xoá tin nhắn cũ mà
 * token thì đã tốn rồi, và lượt đặt tên đoạn chat không có tin nhắn nào để gắn vào.
 *
 * Chỉ để ĐẾM: chưa có trần hay giới hạn nào đọc bảng này.
 *
 * `user_id` có khoá ngoại tới `auth.users` với ON DELETE SET NULL (thêm bằng tay
 * ở migration 0024): xoá tài khoản thì mất dấu người, còn tổng token — thứ khớp
 * với tiền thuê GPU — vẫn đúng.
 *
 * Bảng của hệ thống, RLS bật và không policy nào.
 */
export const tokenUsage = pgTable(
  "token_usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    userId: uuid("user_id"),
    kind: text("kind").$type<TokenUsageKind>().notNull(),
    /** Model THẬT SỰ chạy, không phải bậc người dùng chọn. */
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull(),
    /** Phần của `input_tokens` model còn nhớ từ câu trước. Hạn mức Nova không tính phần này. */
    cachedInputTokens: integer("cached_input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull(),
    /**
     * `true` khi nhà cung cấp không kịp báo số: họ chỉ báo ở CUỐI luồng, nên bấm
     * Dừng hoặc đứt giữa chừng là phải tự ước tính từ số chữ.
     */
    estimated: boolean("estimated").notNull().default(false),
  },
  (table) => [index("token_usage_created_at_idx").on(table.createdAt)]
);

/** Số chiều của mọi vector trong `document_chunks`. Model embedding nào cũng phải ra đúng cỡ này. */
export const EMBEDDING_DIMENSIONS = 1024;

/**
 * Tài liệu đã cắt đoạn để tìm (RAG, xem `src/lib/rag/`).
 *
 * Đây là BỘ NHỚ ĐỆM: mất hàng nào thì nạp lại từ tệp gốc trong Storage. Có hàng
 * nghĩa là đã nạp XONG, vì hàng này và các đoạn của nó ghi trong một transaction.
 *
 * `embedding_model` và `chunker_version` nằm trong khoá duy nhất: vector của hai
 * model không so được với nhau, và đoạn cắt kiểu cũ không được dùng lẫn với kiểu
 * mới. `chat_id` cũng nằm trong đó, vì mọi câu đọc đều lọc theo đoạn chat.
 *
 * Bảng của hệ thống, RLS bật và không policy nào. Xoá đoạn chat hay tài khoản là
 * mất theo (CASCADE qua `chats`).
 */
export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    chatId: uuid("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    /** Đường dẫn của tệp trong bucket `attachments`. */
    path: text("path").notNull(),
    embeddingModel: text("embedding_model").notNull(),
    chunkerVersion: integer("chunker_version").notNull(),
    /** NULL khi tệp không có số trang (Word, TXT…). */
    totalPages: integer("total_pages"),
    chunkCount: integer("chunk_count").notNull(),
    /** Vượt trần của một người thì tệp lâu không dùng nhất bị xoá trước. */
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("documents_source_unique").on(
      table.chatId,
      table.path,
      table.embeddingModel,
      table.chunkerVersion
    ),
    index("documents_user_id_last_used_at_idx").on(table.userId, table.lastUsedAt),
  ]
);

/**
 * Từng đoạn của một tài liệu. KHÔNG có index vector (HNSW): mỗi lần chỉ so trong
 * vài tệp của một đoạn chat, tức vài trăm hàng, quét thẳng là nhanh và không sót.
 *
 * `halfvec` (2 byte mỗi số) thay cho `vector` (4 byte): gói miễn phí của Supabase
 * chỉ có 500 MB. Migration viết kiểu này kèm schema `extensions`, vì Supabase đặt
 * pgvector ở đó và không phải kết nối nào cũng có nó trong search_path.
 */
export const documentChunks = pgTable(
  "document_chunks",
  {
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    pageFrom: integer("page_from"),
    pageTo: integer("page_to"),
    content: text("content").notNull(),
    embedding: halfvec("embedding", { dimensions: EMBEDDING_DIMENSIONS }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.documentId, table.position] })]
);
