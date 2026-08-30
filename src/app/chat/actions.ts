"use server";

import { db } from "@/db";
import { DEFAULT_CHAT_TITLE } from "@/lib/chat-title";
import { isOwner } from "@/lib/owner";
import {
  chats,
  errorLog,
  messages,
  MESSAGE_FEEDBACK_VALUES,
  type MessageAttachment,
  type MessageFeedback,
  sharedChats,
  type SharedMessage,
  userSettings,
} from "@/db/schema";
import { eq, and, desc, asc, lt, isNotNull, ilike, sql } from "drizzle-orm";
import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { MAX_FEEDBACK_REASON_LENGTH } from "@/lib/feedback";
import { snippetAround } from "@/lib/search-snippet";
import { ATTACHMENTS_BUCKET } from "@/lib/storage-paths";
import {
  CHAT_MESSAGES_PAGE_SIZE,
  CHAT_SESSIONS_PAGE_SIZE,
  type ChatSessionCursor,
} from "@/lib/chat-paging";
import { normalizeCustomInstructions } from "@/lib/system-prompt";
import { logError } from "@/lib/error-log";
import { loggedAction } from "@/lib/logged-action";
import { ForbiddenError, NotSignedInError } from "@/lib/action-errors";

// Lấy thông tin user hiện tại từ Supabase Auth
async function getRequiredUser() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (!error && user) return user;

  // Middleware, layout và page đều tự gọi getUser() độc lập trong cùng 1 lượt
  // tải trang. Nếu access token vừa hết hạn, các lệnh gọi này có thể đụng độ
  // khi cùng dùng refresh token (chỉ dùng được 1 lần) của Supabase, khiến một
  // trong số đó tạm thời báo lỗi dù phiên đăng nhập vẫn hợp lệ. Thử lại 1 lần
  // với client mới (đọc cookie mới nhất) trước khi kết luận là chưa đăng nhập.
  await new Promise((resolve) => setTimeout(resolve, 300));
  const retrySupabase = await createClient();
  const {
    data: { user: retryUser },
    error: retryError,
  } = await retrySupabase.auth.getUser();

  if (retryError || !retryUser) {
    // Lớp lỗi riêng chứ không phải Error trần: `loggedAction` phải phân biệt
    // được "chưa đăng nhập" với "app hỏng" để không ghi cái trước vào bảng.
    throw new NotSignedInError();
  }
  return retryUser;
}

// 1. Tạo một phiên chat mới
//
// CẨN THẬN khi truyền `title`: api/chat/route.ts chỉ sinh tiêu đề bằng AI khi tên
// vẫn còn là mặc định. Truyền sẵn một cái tên ở đây đồng nghĩa với việc TẮT phần
// đặt tên tự động cho đoạn chat đó — đúng lỗi mà trang /chat từng mắc phải.
export async function createChatSession(title: string = DEFAULT_CHAT_TITLE) {
  return loggedAction("chat/tạo đoạn chat", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;

    const [newChat] = await db
      .insert(chats)
      .values({
        userId: user.id,
        title,
      })
      .returning();

    revalidatePath("/chat");
    return newChat.id;
  });
}

// 2. Lấy danh sách các phiên chat của người dùng hiện tại
/**
 * Một trang danh sách đoạn chat, mới nhất trước, đã ghim lên đầu.
 *
 * Trước đây hàm này là một `select()` KHÔNG có `limit` trên một bảng chỉ tăng
 * và không bao giờ giảm. Nó chưa đau vì tài khoản lớn nhất mới có 9 đoạn chat —
 * và đó chính là lúc đáng sửa, vì lúc nó đau thì đã có dữ liệu thật để làm hỏng.
 *
 * DÙNG CON TRỎ, KHÔNG DÙNG OFFSET. Một đoạn chat mới xuất hiện ở đầu danh sách
 * sẽ đẩy cả cửa sổ đi một bậc, khiến trang sau lặp lại đúng một dòng của trang
 * trước — mà tạo đoạn chat mới là việc xảy ra liên tục ngay trong lúc người
 * dùng đang cuộn. Con trỏ neo vào chính hàng cuối nên nó miễn nhiễm.
 *
 * Con trỏ gồm CẢ HAI cột của thứ tự sắp xếp, so bằng phép so BỘ của Postgres:
 * `(pinned, created_at) < (p, c)`. So riêng `created_at` sẽ sai ngay tại ranh
 * giới giữa nhóm đã ghim và nhóm chưa ghim — một đoạn chưa ghim mới hơn một
 * đoạn đã ghim sẽ bị nhảy qua mất.
 */
export async function getChatSessions(options?: {
  limit?: number;
  before?: ChatSessionCursor;
}): Promise<{ sessions: (typeof chats.$inferSelect)[]; hasMore: boolean }> {
  const user = await getRequiredUser();
  const limit = options?.limit ?? CHAT_SESSIONS_PAGE_SIZE;
  const before = options?.before;

  // Lấy dư MỘT hàng để biết còn nữa hay không, thay vì một câu COUNT riêng.
  const rows = await db
    .select()
    .from(chats)
    .where(
      before
        ? and(
            eq(chats.userId, user.id),
            // Ép kiểu tường minh và đưa ngày về chuỗi ISO: bên trong một
            // `sql` thô, tham số không đi qua bộ ánh xạ kiểu của cột, nên một
            // `Date` trần làm driver ném "must be of type string or Buffer".
            sql`(${chats.pinned}, ${chats.createdAt}) < (${before.pinned}::boolean, ${before.createdAt.toISOString()}::timestamptz)`
          )
        : eq(chats.userId, user.id)
    )
    .orderBy(desc(chats.pinned), desc(chats.createdAt))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  return { sessions: hasMore ? rows.slice(0, limit) : rows, hasMore };
}

export async function renameChatSession(chatId: string, title: string) {
  return loggedAction("chat/đổi tên đoạn chat", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;
    const trimmed = title.trim().slice(0, 200);
    if (!trimmed) throw new Error("Tên cuộc trò chuyện không được để trống");

    await db
      .update(chats)
      .set({ title: trimmed })
      .where(and(eq(chats.id, chatId), eq(chats.userId, user.id)));

    revalidatePath("/chat");
  });
}

export async function togglePinChatSession(chatId: string, pinned: boolean) {
  return loggedAction("chat/ghim đoạn chat", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;

    await db
      .update(chats)
      .set({ pinned })
      .where(and(eq(chats.id, chatId), eq(chats.userId, user.id)));

    revalidatePath("/chat");
  });
}

// 3. Lấy tất cả tin nhắn trong một phiên chat
/**
 * Một trang tin nhắn, luôn xếp CŨ TRƯỚC MỚI SAU.
 *
 * Trang ĐẦU là phần ĐUÔI của cuộc trò chuyện — người mở lại muốn đọc tiếp chỗ
 * đang dở, không muốn đọc lại từ đầu. `before` lùi về quá khứ để lấy phần cũ
 * hơn, và phần đó cũng trả về theo thứ tự xuôi vì giao diện chèn nguyên khối
 * vào đầu danh sách.
 *
 * `limit: 0` nghĩa là LẤY TẤT CẢ. Đó là đường thoát mà nút "tải toàn bộ cuộc
 * trò chuyện" dùng tới, và là lý do cái trần này không bao giờ giam ai lại:
 * diễn đàn của Gemini đầy người kẹt ở giữa một cuộc trò chuyện của chính họ,
 * không có cách nào tới được phần đầu. Đừng bỏ nhánh này đi cho gọn.
 */
export async function getChatMessages(
  chatId: string,
  options?: { limit?: number; before?: Date }
) {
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

  const limit = options?.limit ?? CHAT_MESSAGES_PAGE_SIZE;
  const before = options?.before;

  if (limit === 0) {
    const all = await db
      .select()
      .from(messages)
      .where(eq(messages.chatId, chatId))
      .orderBy(asc(messages.createdAt));
    return { messages: all, hasMore: false };
  }

  // Xếp NGƯỢC để lấy phần đuôi, rồi lật lại trước khi trả về. Lấy dư một hàng
  // để biết còn tin cũ hơn hay không, khỏi tốn thêm một câu COUNT.
  const newestFirst = await db
    .select()
    .from(messages)
    .where(
      before
        ? and(eq(messages.chatId, chatId), lt(messages.createdAt, before))
        : eq(messages.chatId, chatId)
    )
    .orderBy(desc(messages.createdAt))
    .limit(limit + 1);

  const hasMore = newestFirst.length > limit;
  const page = hasMore ? newestFirst.slice(0, limit) : newestFirst;

  return { messages: page.reverse(), hasMore };
}

/**
 * Danh sách tệp đính kèm của một đoạn chat, cũ trước mới sau.
 *
 * Đọc lại từ DB thay vì gom từ `messages` đang có trên client, vì menu nằm ở
 * header — ngoài phạm vi của ChatClient, không với tới state đó được.
 */
export async function getChatAttachments(chatId: string): Promise<MessageAttachment[]> {
  return loggedAction("chat/danh sách tệp", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;

    // Kiểm tra quyền sở hữu phiên chat trước khi lấy tệp đính kèm
    const chatSession = await db
      .select()
      .from(chats)
      .where(and(eq(chats.id, chatId), eq(chats.userId, user.id)))
      .limit(1);

    if (chatSession.length === 0) {
      throw new Error("Không tìm thấy cuộc trò chuyện hoặc không có quyền truy cập");
    }

    const rows = await db
      .select({ attachments: messages.attachments })
      .from(messages)
      .where(eq(messages.chatId, chatId))
      .orderBy(asc(messages.createdAt));

    return rows.flatMap((row) => row.attachments ?? []);
  });
}


/**
 * Xoá tệp trên Storage thuộc về một người — cả tài khoản, hoặc một đoạn chat.
 *
 * VÌ SAO PHẢI LÀ CODE: trước khi đính kèm chuyển sang Storage, tệp nằm ngay
 * trong cột `attachments` nên ON DELETE CASCADE dọn hết. Giờ tệp nằm NGOÀI
 * database và không có khoá ngoại nào từ `storage.objects` về `chats` để dựng —
 * nên nếu chỗ này quên, tệp nằm lại trong bucket vĩnh viễn.
 *
 * Đây đúng hình dạng của lỗi dự án đã trả giá một lần: trước migration 0016,
 * xoá tài khoản qua dashboard để lại 74 đoạn chat và 25MB không ai với tới.
 * Lần đó khoá ngoại đóng được, lần này không.
 *
 * So bằng `split_part` chứ KHÔNG bằng `LIKE 'prefix%'`: `LIKE` coi `_` là ký tự
 * đại diện. Uuid không chứa `_` nên hôm nay hai cách cho cùng kết quả — nhưng
 * đó là dựa vào hình dạng của dữ liệu, không phải vào câu truy vấn.
 *
 * TRẢ VỀ LẶNG LẼ KHI HỎNG. Dọn tệp là việc phụ; nó hỏng thì thao tác xoá mà
 * người dùng vừa bấm VẪN phải hoàn tất. Bấm xoá rồi thấy đoạn chat còn nguyên
 * là hỏng nặng hơn nhiều so với vài tệp mồ côi — mà những tệp đó thì
 * `scripts/sweep-orphan-attachments.mjs` quét được.
 */
async function removeStoredAttachments(userId: string, chatId?: string): Promise<void> {
  try {
    const rows = await db.execute<{ name: string }>(sql`
      select name from storage.objects
      where bucket_id = ${ATTACHMENTS_BUCKET}
        and split_part(name, '/', 1) = ${userId}
        ${chatId ? sql`and split_part(name, '/', 2) = ${chatId}` : sql``}
    `);

    const names = rows.map((row) => row.name);
    if (names.length === 0) return;

    const supabase = await createClient();
    const { error } = await supabase.storage.from(ATTACHMENTS_BUCKET).remove(names);
    if (error) {
      await logError("chat/xoá tệp đính kèm", error, {
        userId,
        detail: chatId ? `chatId=${chatId}` : "tất cả đoạn chat",
      });
    }
  } catch (error) {
    await logError("chat/dọn tệp đính kèm", error, {
      userId,
      detail: chatId ? `chatId=${chatId}` : "tất cả đoạn chat",
    });
  }
}

// 4. Xóa một phiên chat (sẽ tự động cascade xóa hết tin nhắn liên quan)
/**
 * Xoá TOÀN BỘ đoạn chat của người dùng hiện tại.
 *
 * Tin nhắn và link công khai tự đi theo nhờ ON DELETE CASCADE trên khoá ngoại
 * (xem schema.ts) — không xoá tay từng bảng, vì làm vậy thì thêm một bảng mới
 * tham chiếu tới chats là quên ngay chỗ này.
 *
 * KHÔNG đụng tới tài khoản: đây là "xoá dữ liệu", không phải "xoá tài khoản".
 */
export async function deleteAllChatSessions() {
  return loggedAction("chat/xoá tất cả đoạn chat", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;

    const deleted = await db
      .delete(chats)
      .where(eq(chats.userId, user.id))
      .returning({ id: chats.id });

    // Cả thư mục của người này — mọi đoạn chat vừa biến mất.
    await removeStoredAttachments(user.id);

    revalidatePath("/chat");
    return { count: deleted.length };
  });
}

/**
 * Xoá TÀI KHOẢN kèm toàn bộ dữ liệu, rồi đăng xuất.
 *
 * Vì sao xoá thẳng `auth.users` bằng SQL thay vì gọi API admin của Supabase:
 * `supabase.auth.admin.deleteUser` đòi service role key, mà dự án này cố ý
 * không giữ khoá đó (xem AGENTS.md). `DATABASE_URL` dùng vai trò `postgres`
 * nên xoá thẳng được — và đã kiểm: cả 8 khoá ngoại trỏ tới `auth.users`
 * (identities, sessions, one_time_tokens, mfa_factors, webauthn…) đều
 * ON DELETE CASCADE, nên không sót lại gì trong schema auth.
 *
 * Vì sao cần tính năng này: trước migration 0016, `chats.user_id` KHÔNG có
 * khoá ngoại tới `auth.users`, nên xoá tài khoản bằng dashboard để lại toàn bộ
 * đoạn chat nằm đó vĩnh viễn, không ai với tới được. Đúng 74 đoạn chat trong
 * database này ra đời như vậy.
 *
 * Khoá ngoại đó GIỜ ĐÃ CÓ, nên dashboard không còn để lại rác nữa. Hàm này vẫn
 * cần thiết: nó là đường DUY NHẤT để chính người dùng tự xoá tài khoản mình —
 * dashboard là công cụ của chủ app, không phải của họ.
 *
 * Thứ tự có chủ đích: xoá dữ liệu app → đăng xuất → xoá bản ghi auth. Đăng
 * xuất TRƯỚC khi xoá user vì lúc đó phiên vẫn còn hợp lệ nên cookie mới được
 * dọn sạch; làm ngược lại thì signOut gọi vào một phiên đã bị cascade xoá mất.
 */
export async function deleteAccount() {
  return loggedAction("chat/xoá tài khoản", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;

    // Tin nhắn, tệp đính kèm và link công khai tự đi theo nhờ CASCADE trên
    // khoá ngoại của chính chúng.
    await db.delete(chats).where(eq(chats.userId, user.id));

    // Dọn tệp TRƯỚC khi đăng xuất: `removeStoredAttachments` gọi Storage bằng
    // chính phiên này, và sau signOut thì phiên đó không còn qua được policy
    // `attachments_owner_delete` nữa.
    await removeStoredAttachments(user.id);

    const supabase = await createClient();
    await supabase.auth.signOut();

    await db.execute(sql`delete from auth.users where id = ${user.id}`);

    revalidatePath("/", "layout");
    redirect("/");
  });
}

export async function deleteChatSession(chatId: string) {
  return loggedAction("chat/xoá đoạn chat", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;

    // Xoá hàng TRƯỚC, dọn tệp SAU. Làm ngược lại thì một lỗi ở bước xoá hàng sẽ
    // để lại một đoạn chat còn nguyên nhưng ảnh đã bay mất — tệ hơn hẳn vài tệp
    // mồ côi, thứ quét lại được.
    const deleted = await db
      .delete(chats)
      .where(and(eq(chats.id, chatId), eq(chats.userId, user.id)))
      .returning({ id: chats.id });

    // Chỉ dọn khi thật sự vừa xoá một đoạn chat CỦA MÌNH — không có dòng này thì
    // truyền chatId của người khác vào sẽ xoá tệp của họ.
    if (deleted.length > 0) {
      await removeStoredAttachments(user.id, chatId);
    }

    revalidatePath("/chat");
    // Không dùng redirect() ở đây — client-side sẽ xử lý điều hướng
  });
}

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

// ─────────────────────────────────────────────────────────────────────────────
// Chia sẻ cuộc trò chuyện bằng link công khai
// ─────────────────────────────────────────────────────────────────────────────

export type SharedChatSummary = {
  id: string;
  chatId: string;
  title: string;
  createdAt: Date;
};

/**
 * Chép cuộc trò chuyện thành một bản công khai đông cứng, trả về mã link.
 *
 * Mỗi lần gọi tạo một link MỚI. Hai lần bấm ở hai thời điểm là hai nội dung
 * khác nhau; gộp chung vào một link thì một trong hai phải bị bóp méo.
 */
export type ChatSearchResult = {
  chatId: string;
  title: string;
  /** Đoạn chữ quanh chỗ khớp trong tin nhắn; null nghĩa là khớp ở TIÊU ĐỀ. */
  snippet: string | null;
  createdAt: Date;
};

/** Trần kết quả. Đủ để tìm thấy thứ cần, đủ ít để không dựng cả một trang. */
const SEARCH_LIMIT = 30;
/**
 * Tìm trong TIÊU ĐỀ lẫn NỘI DUNG tin nhắn của người đang đăng nhập.
 *
 * Trước đây ô tìm kiếm chỉ lọc tiêu đề, chạy ở client, trên đúng danh sách đã
 * tải sẵn — nên tìm một câu đã từng hỏi là chuyện bất khả thi.
 *
 * Dùng ILIKE chứ không phải full-text search của Postgres: full-text cần một
 * cấu hình ngôn ngữ, mà cấu hình tiếng Việt thì Postgres không có sẵn — dùng
 * `english` sẽ cắt từ sai và bỏ dấu sai. ILIKE khớp đúng chuỗi người ta gõ,
 * kể cả dấu, và ở quy mô này (vài chục đoạn chat) thì không cần nhanh hơn.
 *
 * Đổi lại: có dấu phải gõ có dấu. Nếu sau này cần tìm không dấu thì hướng đi là
 * extension `unaccent`, không phải đổi sang full-text.
 */
export async function searchChats(query: string): Promise<ChatSearchResult[]> {
  return loggedAction("chat/tìm kiếm", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;
    const trimmed = query.trim();
    if (!trimmed) return [];

    // Thoát ký tự đặc biệt của LIKE, nếu không thì gõ "%" ra toàn bộ đoạn chat và
    // "_" khớp bừa một ký tự bất kỳ.
    const pattern = `%${trimmed.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

    const [byTitle, byContent] = await Promise.all([
      db
        .select({ chatId: chats.id, title: chats.title, createdAt: chats.createdAt })
        .from(chats)
        .where(and(eq(chats.userId, user.id), ilike(chats.title, pattern)))
        .orderBy(desc(chats.createdAt))
        .limit(SEARCH_LIMIT),

      db
        .select({
          chatId: chats.id,
          title: chats.title,
          createdAt: chats.createdAt,
          content: messages.content,
        })
        .from(messages)
        .innerJoin(chats, eq(chats.id, messages.chatId))
        .where(and(eq(chats.userId, user.id), ilike(messages.content, pattern)))
        .orderBy(desc(messages.createdAt))
        .limit(SEARCH_LIMIT),
    ]);

    // Gộp bằng Map để một đoạn chat chỉ hiện MỘT lần dù khớp ở nhiều tin nhắn.
    // Tiêu đề vào trước nên nếu khớp cả hai kiểu thì hiện dạng khớp tiêu đề —
    // đó là kiểu khớp mạnh hơn.
    const merged = new Map<string, ChatSearchResult>();
    for (const row of byTitle) {
      merged.set(row.chatId, { ...row, snippet: null });
    }
    for (const row of byContent) {
      if (merged.has(row.chatId)) continue;
      merged.set(row.chatId, {
        chatId: row.chatId,
        title: row.title,
        createdAt: row.createdAt,
        snippet: snippetAround(row.content, trimmed),
      });
    }

    return [...merged.values()].slice(0, SEARCH_LIMIT);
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

// ─────────────────────────────────────────────────────────────────────────────
// Lời dặn riêng cho model
// ─────────────────────────────────────────────────────────────────────────────

/** null = chưa đặt gì. Chuỗi rỗng không bao giờ được ghi xuống, xem bên dưới. */
export async function getCustomInstructions(): Promise<string | null> {
  return loggedAction("chat/đọc lời dặn", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;

    const [row] = await db
      .select({ customInstructions: userSettings.customInstructions })
      .from(userSettings)
      .where(eq(userSettings.userId, user.id))
      .limit(1);

    return row?.customInstructions ?? null;
  });
}

/**
 * Lưu lời dặn riêng. Tạo hàng nếu chưa có, ghi đè nếu đã có.
 *
 * `normalizeCustomInstructions` chạy Ở ĐÂY chứ không chỉ ở client: đây là server
 * action, tức một HTTP endpoint bình thường, nên trần độ dài của ô nhập chỉ là
 * lời hứa của một caller tử tế. Cùng lý do mà `setMessageFeedback` kiểm lại
 * `value` và `renameChatSession` cắt lại `title`.
 *
 * Xoá trắng ô nhập là một lần UPDATE về NULL, không phải xoá hàng — hàng còn
 * lại chẳng tốn gì, mà xoá thì phải nghĩ thêm về việc tạo lại.
 */
export async function saveCustomInstructions(raw: string | null) {
  return loggedAction("chat/lưu lời dặn", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;
    const customInstructions = normalizeCustomInstructions(raw);

    await db
      .insert(userSettings)
      .values({ userId: user.id, customInstructions })
      .onConflictDoUpdate({
        target: userSettings.userId,
        set: { customInstructions, updatedAt: new Date() },
      });

    return { success: true, customInstructions };
  });
}

/**
 * Bao lâu thì một hàng log hết giá trị.
 *
 * Ba mươi ngày vì một lỗi chưa ai nhìn tới sau một tháng thì hoặc đã tự hết,
 * hoặc sẽ xảy ra lại — trong cả hai trường hợp, hàng cũ không giúp gì thêm mà
 * chỉ làm bảng nặng lên. Bảng này KHÔNG có ai dọn hộ: không cron, không job
 * nền, nên chính lượt mở trang phải làm việc đó (xem `getErrorLogEntries`).
 */
const ERROR_LOG_RETENTION_DAYS = 30;

/**
 * Trần số NHÓM hiển thị, không phải số hàng. Gom nhóm đã ép một lỗi lặp năm
 * trăm lần xuống còn một dòng, nên hai trăm nhóm là hai trăm lỗi KHÁC NHAU —
 * nhiều hơn thế thì vấn đề không nằm ở trang này nữa.
 */
const ERROR_LOG_PAGE_SIZE = 200;

export type ErrorLogGroup = {
  fingerprint: string;
  context: string;
  message: string;
  stack: string | null;
  /** Lần xảy ra gần nhất của nhóm. */
  occurredAt: Date;
  /** Tổng số lần đã ghi được. */
  total: number;
  /** Trong đó bao nhiêu lần chủ app chưa xem. */
  unseen: number;
};

/**
 * Danh sách lỗi để chủ app đọc, ĐÃ GOM NHÓM theo fingerprint.
 *
 * Gom nhóm không phải để cho đẹp: một lỗi lặp năm trăm lần mà hiện năm trăm
 * dòng sẽ đẩy mọi lỗi khác ra khỏi tầm mắt, và trang này chỉ còn nói được
 * đúng một điều — chính là điều đã biết ngay từ dòng đầu.
 *
 * Nội dung lấy từ lần xảy ra GẦN NHẤT của nhóm (DISTINCT ON): stack cũ nhất
 * thường trỏ vào code đã sửa rồi.
 */
export async function getErrorLogEntries(): Promise<ErrorLogGroup[]> {
  return loggedAction("chat/đọc bảng lỗi", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;
    if (!isOwner(user.id)) {
      throw new ForbiddenError();
    }

    // Dọn TRƯỚC khi đọc, ngay trong lượt mở trang. Không có cron nào chạy trên
    // bản triển khai này, nên đây là chỗ duy nhất bảng có thể nhỏ lại.
    const cutoff = new Date(Date.now() - ERROR_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    await db.delete(errorLog).where(lt(errorLog.occurredAt, cutoff));

    // Viết thẳng SQL vì DISTINCT ON và hàm cửa sổ là thứ query builder không
    // diễn đạt nổi. Gom nhóm PHẢI nằm trong database: kéo hết hàng về rồi gom
    // bằng JavaScript nghĩa là đúng lúc bảng đầy lỗi nhất thì trang nặng nhất.
    // Thời điểm lấy về dưới dạng SỐ MILI GIÂY, không phải timestamptz, và đó là
    // điều dễ sai nhất ở đây.
    //
    // `db.execute` với SQL thô không đi qua phần ánh xạ kiểu của drizzle, nên
    // timestamptz về nguyên dạng chuỗi của Postgres — "2026-08-30 15:15:26+00",
    // dấu cách thay vì T và offset "+00" thiếu phút. Khai đại kiểu generic là
    // Date thì tsc tin ngay, và trang chết lúc chạy thật ở
    // `occurredAt.toISOString()`; đã xảy ra đúng như vậy một lần. Vá bằng
    // `new Date(chuỗi)` thì còn tệ hơn: chuỗi đó cho ra Invalid Date, mà Invalid
    // Date VẪN qua được `instanceof Date`, nên lỗi chỉ dời sang chỗ khác.
    // Đổi ở tầng SQL là hết đường sai: float8 luôn về JavaScript như một số.
    const rows = await db.execute<{
      fingerprint: string;
      context: string;
      message: string;
      stack: string | null;
      occurred_ms: number;
      total: number;
      unseen: number;
    }>(sql`
      select * from (
        select distinct on (fingerprint)
          fingerprint,
          context,
          message,
          stack,
          (extract(epoch from occurred_at) * 1000)::float8 as occurred_ms,
          count(*) over (partition by fingerprint)::int as total,
          count(*) filter (where seen = false) over (partition by fingerprint)::int as unseen
        from error_log
        order by fingerprint, occurred_at desc
      ) nhom
      order by occurred_ms desc
      limit ${ERROR_LOG_PAGE_SIZE}
    `);

    return rows.map((row) => ({
      fingerprint: row.fingerprint,
      context: row.context,
      message: row.message,
      stack: row.stack,
      occurredAt: new Date(row.occurred_ms),
      total: row.total,
      unseen: row.unseen,
    }));
  });
}

/**
 * Số lần lỗi chủ app chưa xem — nguồn cho huy hiệu trên thanh bên.
 *
 * TRẢ 0 thay vì ném lỗi khi người gọi không phải chủ app: hàm này chạy trong
 * layout của MỌI trang chat, nên ném ở đây là làm hỏng cả app cho người dùng
 * bình thường chỉ vì một huy hiệu họ không bao giờ thấy.
 */
export async function countUnseenErrors(): Promise<number> {
  const user = await getRequiredUser();
  if (!isOwner(user.id)) return 0;

  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(errorLog)
    .where(eq(errorLog.seen, false));

  return row?.count ?? 0;
}

/** Đánh dấu đã xem hết. Gọi khi chủ app mở trang lỗi. */
export async function markErrorsSeen(): Promise<void> {
  return loggedAction("chat/đánh dấu đã xem lỗi", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;
    if (!isOwner(user.id)) {
      throw new ForbiddenError();
    }

    await db.update(errorLog).set({ seen: true }).where(eq(errorLog.seen, false));
  });
}
