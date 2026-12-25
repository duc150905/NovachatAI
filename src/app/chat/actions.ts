"use server";

import { db } from "@/db";
import { DEFAULT_CHAT_TITLE } from "@/lib/chat-title";
import { getRequiredUser } from "@/lib/require-user";
import { ChatNotFoundError } from "@/lib/action-errors";
import {
  chats,
  messages,
  type MessageAttachment,
} from "@/db/schema";
import { eq, and, desc, asc, lt, ilike, sql } from "drizzle-orm";
import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { snippetAround } from "@/lib/search-snippet";
import { ATTACHMENTS_BUCKET, UUID } from "@/lib/storage-paths";
import {
  CHAT_MESSAGES_PAGE_SIZE,
  clampSessionLimit,
  type ChatSessionCursor,
} from "@/lib/chat-paging";
import { logError } from "@/lib/error-log";
import { loggedAction } from "@/lib/logged-action";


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
  // Kẹp lại vì `limit` đến từ client — xem `clampSessionLimit`.
  const limit = clampSessionLimit(options?.limit);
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

  // Link gõ sai: Postgres ném lỗi ép kiểu uuid, trông như app hỏng.
  if (!UUID.test(chatId)) throw new ChatNotFoundError();

  // Kiểm tra quyền sở hữu phiên chat trước khi lấy tin nhắn
  const chatSession = await db
    .select()
    .from(chats)
    .where(and(eq(chats.id, chatId), eq(chats.userId, user.id)))
    .limit(1);

  if (chatSession.length === 0) {
    throw new ChatNotFoundError();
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
      throw new ChatNotFoundError();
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
 * `supabase.auth.admin.deleteUser` đòi `SUPABASE_SERVICE_ROLE_KEY`, mà khoá đó
 * KHÔNG được phép đi vào `src/` — nó bỏ qua RLS hoàn toàn, nên một đường xử lý
 * request cầm nó trong tay là mất sạch lớp bảo vệ theo hàng. Khoá vẫn tồn tại
 * (`.env.local`, dùng cho các script một lần trong `scripts/`), nhưng cố tình
 * vắng mặt trong `.env.example`: người mới clone repo về chạy app không bao giờ
 * cần tới, nên một nhánh code phụ thuộc vào nó sẽ hỏng với chính họ.
 *
 * ĐỪNG thiết kế vòng quanh giả định "dự án không có khoá này" — đoạn chú thích
 * này từng viết đúng như vậy và nó SAI; xem AGENTS.md, niềm tin đó đã một lần
 * khiến cả một bước của phần Storage bị làm vòng vo. Muốn biết một khoá có tồn
 * tại hay không thì mở `.env.local` ra xem, đừng suy từ việc grep không thấy.
 *
 * `DATABASE_URL` dùng vai trò `postgres` nên xoá thẳng được — và đã kiểm: cả 8
 * khoá ngoại trỏ tới `auth.users` (identities, sessions, one_time_tokens,
 * mfa_factors, webauthn…) đều ON DELETE CASCADE, nên không sót lại gì trong
 * schema auth.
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


// ─────────────────────────────────────────────────────────────────────────────
// Chia sẻ cuộc trò chuyện bằng link công khai
// ─────────────────────────────────────────────────────────────────────────────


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








// ─────────────────────────────────────────────────────────────────────────────
// Lời dặn riêng cho model
// ─────────────────────────────────────────────────────────────────────────────








