import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { chats, modelCooldowns } from "@/db/schema";
import { MODEL_TIERS } from "@/lib/models";

/**
 * Ai đang "đăng nhập" trong lượt test hiện tại — cùng cơ chế với
 * message-feedback.test.ts.
 */
let currentUserId = "";

// Supabase Auth là dịch vụ ngoài, không gọi được trong test. Đây là RANH GIỚI
// DUY NHẤT bị giả lập: database là thật, route handler thật, chỉ danh tính
// người gọi là dựng lên.
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: currentUserId } }, error: null }),
    },
  }),
}));

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";

async function seedChat(userId: string) {
  const [chat] = await testDb
    .insert(chats)
    .values({ userId, title: "Đoạn chat thử" })
    .returning();
  return chat.id;
}

/**
 * Cấm hết mọi model trong bậc "fast" — LẤY danh sách trực tiếp từ
 * MODEL_TIERS.fast.chain, không gõ lại id nào bằng tay, để test không mục ruỗng
 * khi chuỗi đổi.
 */
async function benchWholeFastChain() {
  const until = new Date(Date.now() + 24 * 60 * 60 * 1000); // luôn ở tương lai
  for (const link of MODEL_TIERS.fast.chain) {
    await testDb.insert(modelCooldowns).values({ model: link.id, until, reason: "daily: quota" });
  }
}

// Nội dung tin nhắn không quan trọng cho hai test dưới đây: cả hai đường đi
// đều return SỚM, trước khi route chạm tới nội dung tin nhắn.
const sampleMessages = [{ id: "u1", role: "user", parts: [{ type: "text", text: "Xin chào" }] }];

function postChat(chatId: string) {
  return import("@/app/api/chat/route").then(({ POST }) =>
    POST(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: sampleMessages, chatId }),
      })
    )
  );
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

describe("POST /api/chat", () => {
  it("cả chuỗi model 'fast' bị cấm thì trả 429 với đúng chuỗi ALL_MODELS_EXHAUSTED", async () => {
    const chatId = await seedChat(USER_A);
    await benchWholeFastChain();
    currentUserId = USER_A;

    const res = await postChat(chatId);

    expect(res.status).toBe(429);
    // So khớp CHÍNH XÁC, không phải substring: Task 7 hardcode so chuỗi này ở
    // client, một thay đổi âm thầm ở đây sẽ làm hỏng client mà không test nào
    // biết, nếu test chỉ kiểm "chứa" thì không bắt được sai khác nhỏ.
    const body = await res.text();
    expect(body).toBe("ALL_MODELS_EXHAUSTED");
  });

  it("người KHÔNG sở hữu đoạn chat bị chặn ở bước kiểm quyền, trước khi model được chọn", async () => {
    const chatId = await seedChat(USER_A);
    // Cấm sạch bậc fast: nếu route lỡ chọn model TRƯỚC khi kiểm quyền sở hữu,
    // request này sẽ nhận 429 ALL_MODELS_EXHAUSTED thay vì 404 — đó chính là
    // thứ test này bắt.
    await benchWholeFastChain();
    currentUserId = USER_B;

    const res = await postChat(chatId);

    expect(res.status).toBe(404);
    const body = await res.text();
    expect(body).not.toBe("ALL_MODELS_EXHAUSTED");
  });
});
