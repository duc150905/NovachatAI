import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { userSettings } from "@/db/schema";
import { MAX_CUSTOM_INSTRUCTIONS_LENGTH } from "@/lib/system-prompt";
import { eq } from "drizzle-orm";

let currentUserId = "";

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: currentUserId } }, error: null }),
    },
  }),
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";

async function actions() {
  return import("@/app/chat/settings-actions");
}

async function storedFor(userId: string) {
  const [row] = await testDb
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, userId));
  return row ?? null;
}

beforeAll(async () => {
  await ensureTestSchema();
});
beforeEach(async () => {
  await resetTables();
});
afterAll(async () => {
  await closeTestDb();
});

describe("saveCustomInstructions", () => {
  it("chưa đặt gì thì đọc ra null, không phải chuỗi rỗng", async () => {
    currentUserId = USER_A;
    const { getCustomInstructions } = await actions();

    expect(await getCustomInstructions()).toBeNull();
    // Và KHÔNG tạo sẵn hàng chỉ vì có người ghé qua đọc.
    expect(await storedFor(USER_A)).toBeNull();
  });

  it("lưu lần đầu thì tạo hàng, lưu lần sau thì ghi đè chứ không tạo thêm", async () => {
    currentUserId = USER_A;
    const { saveCustomInstructions, getCustomInstructions } = await actions();

    await saveCustomInstructions("Trả lời ngắn gọn.");
    expect(await getCustomInstructions()).toBe("Trả lời ngắn gọn.");

    await saveCustomInstructions("Trả lời thật chi tiết.");
    expect(await getCustomInstructions()).toBe("Trả lời thật chi tiết.");

    const rows = await testDb.select().from(userSettings).where(eq(userSettings.userId, USER_A));
    expect(rows).toHaveLength(1);
  });

  /**
   * Server action là một HTTP endpoint bình thường: `maxLength` trên thẻ
   * textarea chỉ là lời hứa của trình duyệt. Ai copy lại request từ DevTools
   * cũng gửi được một chuỗi vài trăm KB — và chuỗi đó sẽ đi vào system prompt ở
   * MỌI lượt chat sau đó.
   */
  it("áp trần độ dài ở server, không tin trần của ô nhập", async () => {
    currentUserId = USER_A;
    const { saveCustomInstructions, getCustomInstructions } = await actions();

    await saveCustomInstructions("x".repeat(MAX_CUSTOM_INSTRUCTIONS_LENGTH + 5000));

    expect(await getCustomInstructions()).toHaveLength(MAX_CUSTOM_INSTRUCTIONS_LENGTH);
  });

  it("xoá trắng ô nhập thì lưu null, không lưu chuỗi rỗng", async () => {
    currentUserId = USER_A;
    const { saveCustomInstructions, getCustomInstructions } = await actions();

    await saveCustomInstructions("Có gì đó.");
    await saveCustomInstructions("   \n  ");

    expect(await getCustomInstructions()).toBeNull();
    // Hàng vẫn còn — chỉ nội dung là NULL. Xem chú thích ở server action.
    expect((await storedFor(USER_A))?.customInstructions).toBeNull();
  });

  /**
   * Không có `user_id` nào đến từ client trong hai action này — nó luôn lấy từ
   * phiên đăng nhập. Bài test này khoá lại điều đó: một lần refactor thêm tham
   * số `userId` "cho tiện" sẽ biến chúng thành đường ghi xuyên tài khoản.
   */
  it("mỗi người một hàng, không ai ghi đè lên ai", async () => {
    const { saveCustomInstructions, getCustomInstructions } = await actions();

    currentUserId = USER_A;
    await saveCustomInstructions("Của A.");
    currentUserId = USER_B;
    await saveCustomInstructions("Của B.");

    expect(await getCustomInstructions()).toBe("Của B.");
    currentUserId = USER_A;
    expect(await getCustomInstructions()).toBe("Của A.");
  });
});
