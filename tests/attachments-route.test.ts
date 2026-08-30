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

/**
 * Kết quả của `createSignedUrl` — chính là chỗ RLS lên tiếng.
 *
 * Supabase từ chối ký khi người gọi không có quyền đọc object, nên "ký được"
 * và "được phép xem" là cùng một câu trả lời. Đó là lý do route không tự đi
 * kiểm quyền: hai policy (`attachments_owner_select` cho chủ sở hữu,
 * `attachments_shared_select` cho trang chia sẻ công khai) đã quyết định rồi.
 */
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
  /**
   * Người xem trang /share KHÔNG có phiên đăng nhập, nên route phải phục vụ họ
   * — nhưng chỉ khi policy `attachments_shared_select` đồng ý ký. Route không
   * tự phán xử: nó hỏi Storage, và Storage hỏi policy.
   */
  it("chưa đăng nhập nhưng ảnh thuộc chat đã chia sẻ thì vẫn xem được", async () => {
    currentUserId = null;
    const res = await get([USER_A, CHAT, OBJ]);

    expect(res.status).toBe(307);
    expect(signCalls).toHaveLength(1);
  });

  /**
   * Mặt còn lại: chưa đăng nhập và ảnh KHÔNG thuộc chat nào được chia sẻ.
   * Policy từ chối ký, và route trả 404 — không phải 401.
   *
   * 401 sẽ là một lời xác nhận rằng "tệp này có thật, chỉ là bạn chưa đăng
   * nhập". Với một bucket riêng tư thì chính sự tồn tại của tệp mới là thứ
   * không nên nói ra.
   */
  it("chưa đăng nhập và ảnh không được chia sẻ thì 404", async () => {
    currentUserId = null;
    signResult = { data: null, error: new Error("Object not found") };
    const res = await get([USER_A, CHAT, OBJ]);

    expect(res.status).toBe(404);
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
   * Đường dẫn của người khác KHÔNG bị route chặn thẳng, mà được đưa xuống cho
   * policy phán xử — vì "của người khác" và "trong một chat đã chia sẻ công
   * khai" có thể là CÙNG một tấm ảnh. Chặn theo quyền sở hữu ở đây sẽ làm hỏng
   * đúng tính năng chia sẻ.
   *
   * Policy từ chối thì route trả 404, không phải 403: 403 xác nhận tệp có thật.
   */
  it("đường dẫn của người khác mà policy từ chối thì 404", async () => {
    signResult = { data: null, error: new Error("Object not found") };
    const res = await get([USER_B, CHAT, OBJ]);

    expect(res.status).toBe(404);
  });

  /**
   * Chốt chặn quan trọng nhất: mọi kiểu thoát khỏi thư mục đều phải rụng TRƯỚC
   * khi chạm tới Storage. `signCalls` rỗng là bằng chứng nó rụng sớm, không
   * phải được Storage cứu.
   */
  /**
   * Đây là phép kiểm DUY NHẤT route còn tự làm, và nó là phép kiểm về HÌNH
   * DẠNG chứ không về quyền: đường dẫn phải đúng `<uuid>/<uuid>/<uuid>.<ext>`.
   *
   * Nó là thứ đứng vào chỗ `isSafeAttachmentUrl` để lại. Trước khi có Storage,
   * server không bao giờ đi lấy một địa chỉ do client chọn; giờ nó có — và
   * chính phép kiểm hình dạng này bảo đảm địa chỉ ấy không thể trỏ ra ngoài
   * bucket. Phần AI ĐƯỢC XEM thì để policy lo.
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
