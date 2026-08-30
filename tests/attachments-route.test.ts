import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Route ký URL cho tệp đính kèm — bề mặt bảo mật, nên mọi bài ở đây là một
 * cách người lạ sẽ thử.
 *
 * Ranh giới bị giả lập là Supabase (Auth + Storage): cả hai là dịch vụ ngoài.
 * Phần kiểm quyền sở hữu thì chạy thật.
 */

let currentUserId: string | null = null;
const signCalls: { bucket: string; path: string; expiresIn: number }[] = [];
let signResult: { data: { signedUrl: string } | null; error: unknown } = {
  data: { signedUrl: "https://storage.example/signed?token=abc" },
  error: null,
};

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({
        data: { user: currentUserId ? { id: currentUserId } : null },
        error: currentUserId ? null : new Error("no session"),
      }),
    },
    storage: {
      from: (bucket: string) => ({
        createSignedUrl: async (path: string, expiresIn: number) => {
          signCalls.push({ bucket, path, expiresIn });
          return signResult;
        },
      }),
    },
  }),
}));

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";
const CHAT = "33333333-3333-3333-3333-333333333333";
const OBJ = "44444444-4444-4444-4444-444444444444.png";

async function get(segments: string[]) {
  const { GET } = await import("@/app/api/attachments/[...path]/route");
  return GET(new Request(`http://localhost/api/attachments/${segments.join("/")}`), {
    params: Promise.resolve({ path: segments }),
  });
}

beforeEach(() => {
  currentUserId = USER_A;
  signCalls.length = 0;
  signResult = { data: { signedUrl: "https://storage.example/signed?token=abc" }, error: null };
});

describe("GET /api/attachments/[...path]", () => {
  it("chưa đăng nhập thì 401, và KHÔNG ký gì cả", async () => {
    currentUserId = null;
    const res = await get([USER_A, CHAT, OBJ]);

    expect(res.status).toBe(401);
    expect(signCalls).toHaveLength(0);
  });

  it("đường dẫn của chính mình thì chuyển hướng sang URL đã ký", async () => {
    const res = await get([USER_A, CHAT, OBJ]);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://storage.example/signed?token=abc");
    expect(signCalls).toHaveLength(1);
    expect(signCalls[0].path).toBe(`${USER_A}/${CHAT}/${OBJ}`);
    expect(signCalls[0].bucket).toBe("attachments");
  });

  /**
   * Trả 404 chứ KHÔNG phải 403. 403 là lời xác nhận rằng tệp đó có thật —
   * cùng lý do mà trang /share trả 404 cho link đã xoá, và mà
   * requestPasswordReset không phân biệt email tồn tại hay không.
   */
  it("đường dẫn của người khác thì 404, và KHÔNG ký gì cả", async () => {
    const res = await get([USER_B, CHAT, OBJ]);

    expect(res.status).toBe(404);
    expect(signCalls).toHaveLength(0);
  });

  /**
   * Chốt chặn quan trọng nhất: mọi kiểu thoát khỏi thư mục đều phải rụng TRƯỚC
   * khi chạm tới Storage. `signCalls` rỗng là bằng chứng nó rụng sớm, không
   * phải được Storage cứu.
   */
  it("mọi kiểu thoát thư mục đều 404 trước khi chạm Storage", async () => {
    const attempts = [
      [USER_A, "..", USER_B, CHAT, OBJ],
      ["..", USER_B, CHAT, OBJ],
      [USER_A, CHAT],
      [`${USER_A}extra`, CHAT, OBJ],
      [USER_A, CHAT, "khong-phai-uuid.png"],
      [""],
    ];

    for (const attempt of attempts) {
      const res = await get(attempt);
      expect(res.status, `đường dẫn: ${attempt.join("/")}`).toBe(404);
    }
    expect(signCalls).toHaveLength(0);
  });

  it("Storage ký hỏng thì trả 404, không lộ lỗi nội bộ", async () => {
    signResult = { data: null, error: new Error("object not found") };
    const res = await get([USER_A, CHAT, OBJ]);

    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain("object not found");
  });

  /**
   * Chuyển hướng KHÔNG được lưu đệm. URL đã ký sống rất ngắn; trình duyệt giữ
   * lại lần chuyển hướng này rồi dùng lại sau đó sẽ đi tới một URL đã hết hạn,
   * và ảnh vỡ mà không ai hiểu vì sao.
   */
  it("không cho trình duyệt lưu đệm lần chuyển hướng", async () => {
    const res = await get([USER_A, CHAT, OBJ]);
    expect(res.headers.get("cache-control")).toContain("no-store");
  });
});
