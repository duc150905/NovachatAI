import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { chats, modelCooldowns } from "@/db/schema";
import { MODEL_TIERS, type ModelTier } from "@/lib/models";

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
 * Cấm hết mọi model trong bậc `tier` — LẤY danh sách trực tiếp từ
 * MODEL_TIERS[tier].chain, không gõ lại id nào bằng tay, để test không mục
 * ruỗng khi chuỗi đổi. Dùng chung cho cả hai bậc "fast" và "smart".
 */
async function benchWholeChain(tier: ModelTier) {
  const until = new Date(Date.now() + 24 * 60 * 60 * 1000); // luôn ở tương lai
  for (const link of MODEL_TIERS[tier].chain) {
    await testDb.insert(modelCooldowns).values({ model: link.id, until, reason: "daily: quota" });
  }
}

// Nội dung tin nhắn không quan trọng cho các test dưới đây: mọi đường đi được
// test đều return SỚM (429 hoặc bắt lỗi quyền sở hữu) trước khi route chạm tới
// nội dung tin nhắn, TRỪ bài test "gửi tier 'fast' thì KHÔNG cạn" — bài đó chỉ
// đọc `res.status`, không đọc phần thân câu trả lời, nên nội dung vẫn không
// quan trọng ở đó.
const sampleMessages = [{ id: "u1", role: "user", parts: [{ type: "text", text: "Xin chào" }] }];

// `tier` chỉ được đưa vào body khi có truyền — thiếu nó nghĩa là "client cũ,
// không gửi tier gì cả", đúng tình huống toModelTier() phải tự rơi về "fast".
function postChat(chatId: string, tier?: string) {
  return import("@/app/api/chat/route").then(({ POST }) =>
    POST(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: sampleMessages,
          chatId,
          ...(tier !== undefined ? { tier } : {}),
        }),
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
    await benchWholeChain("fast");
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
    await benchWholeChain("fast");
    currentUserId = USER_B;

    const res = await postChat(chatId);

    expect(res.status).toBe(404);
    const body = await res.text();
    expect(body).not.toBe("ALL_MODELS_EXHAUSTED");
  });

  // Trước bài test này, KHÔNG bài test nào trong file từng gửi `tier` lên —
  // postChat() luôn bỏ trống nó, nên cả suite chỉ từng đi qua đường "fast" mặc
  // định. Một lượt regressions làm rớt `tier` khỏi body, hoặc hardcode
  // `pickModel("fast")` ngay trong route, vẫn xanh toàn bộ 113 test còn lại.
  // Hai bài dưới đây khép lỗ hổng đó — LUÔN đi theo cặp, đọc chú thích ở bài
  // thứ hai để biết vì sao chỉ một mình bài đầu không đủ.
  it("cả chuỗi model 'smart' bị cấm thì trả 429 với đúng chuỗi ALL_MODELS_EXHAUSTED", async () => {
    const chatId = await seedChat(USER_A);
    await benchWholeChain("smart");
    currentUserId = USER_A;

    const res = await postChat(chatId, "smart");

    expect(res.status).toBe(429);
    const body = await res.text();
    expect(body).toBe("ALL_MODELS_EXHAUSTED");
  });

  // Bài test trên, đứng MỘT MÌNH, đã đủ để đỏ nếu route hardcode
  // pickModel("fast") — vì bậc "fast" còn trống trong tình huống đó, route sẽ
  // KHÔNG trả 429 dù test đang mong 429. Nhưng "đỏ" một mình không nói được vì
  // sao đỏ: cũng đỏ y hệt nếu `tier` bị đọc đúng nhưng logic pickModel bên
  // trong sai kiểu khác. Bài dưới đây ghép cặp theo hướng ngược lại — cấm sạch
  // bậc "smart" nhưng để nguyên bậc "fast", rồi gửi tier "fast" — PHẢI không
  // cạn. Chỉ khi CẢ HAI bài cùng đúng mới chắc chắn `tier` trong body thật sự
  // quyết định bậc nào được dùng, không phải một hằng số cứng nào đó trong
  // route đứng yên bất kể `tier` là gì.
  //
  // Không đọc `res.text()` ở đây: đường đi này KHÔNG return sớm, nó chạy tiếp
  // vào streamText() thật (gọi Gemini thật). Đọc hết thân trả lời sẽ chờ luồng
  // đó đóng lại — có thể mất nhiều giây hoặc treo nếu môi trường chạy test
  // không có mạng ra ngoài. `res.status` đã được quyết định và trả về NGAY khi
  // route return Response, trước khi luồng streamText kịp mở mạng — 429 chỉ
  // có thể đến từ nhánh ALL_MODELS_EXHAUSTED sớm, không có nhánh 429 nào khác
  // trong route.ts, nên kiểm status là đủ, không cần đọc thân.
  it("cấm hết bậc 'smart' nhưng gửi tier 'fast' thì KHÔNG cạn — chứng minh tier thật sự tới pickModel", async () => {
    const chatId = await seedChat(USER_A);
    await benchWholeChain("smart");
    currentUserId = USER_A;

    const res = await postChat(chatId, "fast");

    expect(res.status).not.toBe(429);
  });
});
