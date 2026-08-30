import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { chats, messages as dbMessages } from "@/db/schema";
import { sql } from "drizzle-orm";

/**
 * Xoá đoạn chat / dữ liệu / tài khoản phải dọn luôn tệp trên Storage.
 *
 * Trước khi đính kèm chuyển sang Storage, tệp nằm ngay trong cột `attachments`
 * nên ON DELETE CASCADE lo hết. Giờ tệp nằm NGOÀI database và không có khoá
 * ngoại nào từ `storage.objects` về `chats` — nên việc dọn phải là code.
 *
 * Đây đúng hình dạng của lỗi đã trả giá một lần: trước migration 0016, xoá tài
 * khoản qua dashboard để lại 74 đoạn chat và 25MB không ai với tới.
 */

let currentUserId = "";
const removed: string[][] = [];
let removeError: Error | null = null;

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: currentUserId } }, error: null }),
      signOut: async () => ({ error: null }),
    },
    storage: {
      from: () => ({
        remove: async (paths: string[]) => {
          if (removeError) return { data: null, error: removeError };
          removed.push(paths);
          return { data: paths.map((p) => ({ name: p })), error: null };
        },
      }),
    },
  }),
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
// `unstable_rethrow` phải có trong mock: `loggedAction` gọi nó ở dòng đầu tiên
// của mọi khối catch để không nuốt mất redirect/notFound của Next. Bản mock ở
// đây ném lỗi giả nên nó không phải lỗi nội bộ thật — cứ trả về là đúng.
vi.mock("next/navigation", () => ({
  redirect: () => {
    throw new Error("__REDIRECT__");
  },
  unstable_rethrow: () => {},
}));

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";

async function seedChatWithObjects(userId: string, count: number) {
  const [chat] = await testDb.insert(chats).values({ userId, title: "T" }).returning();
  const paths: string[] = [];
  for (let i = 0; i < count; i++) {
    const path = `${userId}/${chat.id}/0000000${i}-0000-4000-8000-000000000000.png`;
    paths.push(path);
    await testDb.execute(
      sql`insert into storage.objects (bucket_id, name, metadata)
          values ('attachments', ${path}, '{"size":10}'::jsonb)`
    );
  }
  await testDb.insert(dbMessages).values({
    id: `m-${chat.id}`,
    chatId: chat.id,
    role: "user",
    content: "x",
    attachments: paths.map((path) => ({ mediaType: "image/png", path, bytes: 10 })),
  });
  return { chatId: chat.id, paths };
}

async function actions() {
  return import("@/app/chat/actions");
}

const flat = () => removed.flat().sort();

beforeAll(async () => { await ensureTestSchema(); });
beforeEach(async () => {
  await resetTables();
  removed.length = 0;
  removeError = null;
  currentUserId = USER_A;
});
afterAll(async () => { await closeTestDb(); });

describe("deleteChatSession", () => {
  it("xoá luôn tệp của đúng đoạn chat đó", async () => {
    const a = await seedChatWithObjects(USER_A, 2);
    const b = await seedChatWithObjects(USER_A, 1);
    const { deleteChatSession } = await actions();

    await deleteChatSession(a.chatId);

    expect(flat()).toEqual(a.paths.sort());
    // Đoạn chat còn lại KHÔNG được đụng tới.
    expect(flat()).not.toContain(b.paths[0]);
  });

  it("không đụng tệp của người khác dù truyền đúng chatId", async () => {
    const other = await seedChatWithObjects(USER_B, 2);
    currentUserId = USER_A;
    const { deleteChatSession } = await actions();

    await deleteChatSession(other.chatId);

    expect(removed).toHaveLength(0);
  });

  /**
   * Dọn tệp là việc phụ. Nó hỏng thì đoạn chat VẪN phải biến mất — người dùng
   * bấm xoá và thấy nó còn nguyên là hỏng nặng hơn nhiều so với vài tệp mồ côi.
   */
  it("Storage hỏng thì đoạn chat vẫn bị xoá", async () => {
    const a = await seedChatWithObjects(USER_A, 1);
    removeError = new Error("storage down");
    const { deleteChatSession } = await actions();

    await deleteChatSession(a.chatId);

    const rows = await testDb.select().from(chats);
    expect(rows).toHaveLength(0);
  });
});

describe("deleteAllChatSessions", () => {
  it("xoá tệp của MỌI đoạn chat của người đó", async () => {
    const a = await seedChatWithObjects(USER_A, 2);
    const b = await seedChatWithObjects(USER_A, 2);
    await seedChatWithObjects(USER_B, 3);
    currentUserId = USER_A;
    const { deleteAllChatSessions } = await actions();

    await deleteAllChatSessions();

    expect(flat()).toEqual([...a.paths, ...b.paths].sort());
  });
});

describe("deleteAccount", () => {
  it("xoá tệp trước khi xoá tài khoản", async () => {
    const a = await seedChatWithObjects(USER_A, 2);
    const { deleteAccount } = await actions();

    // Action kết thúc bằng redirect() — mock ở trên ném lỗi để dừng tại đó.
    await expect(deleteAccount()).rejects.toThrow("__REDIRECT__");

    expect(flat()).toEqual(a.paths.sort());
  });
});
