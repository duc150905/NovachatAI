import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTH_ATTEMPTS_PER_EMAIL } from "@/lib/auth-attempt-gate";
import { closeTestDb, ensureTestSchema, resetTables } from "./helpers/db";

/** Một phiên Supabase giả. `aal` nằm trong token, `factors` do máy chủ trả về. */
const session = vi.hoisted(() => ({
  aal: "aal1" as string | null,
  factors: [] as { id: string; status: string }[],
  signedIn: true,
  codeError: null as { code: string } | null,
}));
const token = () => `x.${Buffer.from(JSON.stringify({ aal: session.aal })).toString("base64url")}.y`;
const auth = vi.hoisted(() => ({
  getUser: vi.fn(),
  getSession: vi.fn(),
  setSession: vi.fn(),
  signInWithPassword: vi.fn(),
  updateUser: vi.fn(),
  mfa: { challengeAndVerify: vi.fn(), enroll: vi.fn(), unenroll: vi.fn() },
}));

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth }) }));
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "1.2.3.4" }) }));

const PHONE = { id: "f1", status: "verified" };

beforeAll(ensureTestSchema);
beforeEach(async () => {
  await resetTables();
  Object.assign(session, { aal: "aal1", factors: [PHONE], signedIn: true, codeError: null });
  for (const fn of [...Object.values(auth), ...Object.values(auth.mfa)]) if (vi.isMockFunction(fn)) fn.mockReset();
  auth.getUser.mockImplementation(async () =>
    session.signedIn
      ? { data: { user: { id: "u1", email: "an@vi.du", factors: session.factors } }, error: null }
      : { data: { user: null }, error: { message: "no session" } }
  );
  // Cookie nói không có thiết bị nào: người gửi sửa được cookie nên không được tin.
  auth.getSession.mockImplementation(async () => ({
    data: { session: { access_token: token(), refresh_token: "cu", user: { id: "u1", factors: [] } } },
  }));
  auth.signInWithPassword.mockImplementation(async () => {
    session.aal = "aal1";
    return { error: null };
  });
  auth.mfa.challengeAndVerify.mockImplementation(async () => {
    if (session.codeError) return { error: session.codeError };
    session.aal = "aal2";
    return { error: null };
  });
  auth.mfa.unenroll.mockResolvedValue({ error: null });
  auth.mfa.enroll.mockResolvedValue({ data: { id: "moi", totp: { qr_code: "data:qr", secret: "BIMAT" } }, error: null });
  auth.updateUser.mockResolvedValue({ error: null });
});
afterAll(closeTestDb);

const actions = () => import("@/app/(auth)/two-factor-actions");

describe("ai được tính là đã đăng nhập", () => {
  const signedIn = async () => {
    const { getSignedInUser } = await import("@/lib/two-factor");
    return (await getSignedInUser({ auth } as never)) !== null;
  };

  it("bật 2 lớp mà mới qua mật khẩu thì chưa, nhập mã xong thì rồi", async () => {
    expect(await signedIn()).toBe(false);
    session.aal = "aal2";
    expect(await signedIn()).toBe(true);
  });

  it("không bật, hoặc mới quét mã dở, thì một lớp là đủ", async () => {
    for (const factors of [[], [{ id: "f", status: "unverified" }]]) {
      session.factors = factors;
      expect(await signedIn()).toBe(true);
    }
  });

  it("token hỏng thì coi như chưa nhập mã", async () => {
    auth.getSession.mockResolvedValue({ data: { session: { access_token: "hỏng" } } });
    expect(await signedIn()).toBe(false);
  });

  it("server action từ chối người mới qua một lớp", async () => {
    const { getRequiredUser } = await import("@/lib/require-user");
    await expect(getRequiredUser()).rejects.toThrow("Chưa đăng nhập");
  });
});

describe("proxy", () => {
  const visit = async (path: string) => {
    const { updateSession } = await import("@/lib/supabase/session");
    const location = (await updateSession(new NextRequest(`http://localhost${path}`))).headers.get("location");
    return location && location.replace("http://localhost", "");
  };

  it.each([
    ["/chat/abc?x=1", "/verify-code?next=%2Fchat%2Fabc"],
    ["/reset-password?verified=recovery", "/verify-code?next=%2Freset-password"],
    ["/login", "/verify-code"],
    ["/", "/verify-code"],
    ["/verify-code", null],
  ])("mới qua một lớp, mở %s thì tới %s", async (path, destination) => {
    expect(await visit(path)).toBe(destination);
  });

  it("đủ hai lớp thì đi như thường", async () => {
    session.aal = "aal2";
    expect(await visit("/chat/abc")).toBeNull();
    expect(await visit("/login")).toBe("/chat");
  });
});

describe("nhập mã lúc đăng nhập", () => {
  it("mã đúng thì qua, chấp nhận dấu cách ở giữa", async () => {
    expect(await (await actions()).verifyLoginCode("123 456")).toEqual({ success: true });
    expect(auth.mfa.challengeAndVerify).toHaveBeenCalledWith({ factorId: "f1", code: "123456" });
  });

  it("mã sai thì báo tiếng Việt", async () => {
    session.codeError = { code: "mfa_verification_failed" };
    expect(await (await actions()).verifyLoginCode("000000")).toEqual({ error: expect.stringContaining("Mã không đúng") });
  });

  it("gõ thiếu số thì không tốn lượt thử", async () => {
    await (await actions()).verifyLoginCode("12345");
    expect(auth.mfa.challengeAndVerify).not.toHaveBeenCalled();
  });

  it("đoán mã quá nhiều lần thì bị chặn trước khi tới Supabase", async () => {
    const { verifyLoginCode } = await actions();
    session.codeError = { code: "mfa_verification_failed" };
    for (let i = 0; i < AUTH_ATTEMPTS_PER_EMAIL; i++) await verifyLoginCode("000000");
    auth.mfa.challengeAndVerify.mockClear();
    expect(await verifyLoginCode("000000")).toEqual({ error: expect.stringContaining("quá nhiều lần") });
    expect(auth.mfa.challengeAndVerify).not.toHaveBeenCalled();
  });
});

describe("bật và tắt", () => {
  it("bật: dọn bản quét dở rồi trả mã QR và khoá", async () => {
    session.factors = [{ id: "do-dang", status: "unverified" }];
    expect(await (await actions()).startTwoFactor()).toEqual({ factorId: "moi", qrCode: "data:qr", secret: "BIMAT" });
    expect(auth.mfa.unenroll).toHaveBeenCalledExactlyOnceWith({ factorId: "do-dang" });
  });

  it("đang bật thì không tạo thêm, và không gỡ thiết bị đang dùng", async () => {
    session.aal = "aal2";
    expect(await (await actions()).startTwoFactor()).toHaveProperty("error");
    expect(auth.mfa.unenroll).not.toHaveBeenCalled();
  });

  it("tắt: mã sai thì giữ nguyên, mã đúng thì gỡ", async () => {
    session.aal = "aal2";
    const { disableTwoFactor } = await actions();
    session.codeError = { code: "mfa_verification_failed" };
    expect(await disableTwoFactor("000000")).toHaveProperty("error");
    expect(auth.mfa.unenroll).not.toHaveBeenCalled();
    session.codeError = null;
    expect(await disableTwoFactor("123456")).toEqual({ success: true });
    expect(auth.mfa.unenroll).toHaveBeenCalledWith({ factorId: "f1" });
  });

  it("mới qua mật khẩu thì không bật, không tắt được", async () => {
    const { startTwoFactor, disableTwoFactor, confirmTwoFactor } = await actions();
    for (const result of [await startTwoFactor(), await disableTwoFactor("123456"), await confirmTwoFactor("f", "123456")]) {
      expect(result).toEqual({ error: expect.stringContaining("hết hạn") });
    }
    expect(auth.mfa.challengeAndVerify).not.toHaveBeenCalled();
  });
});

describe("đổi mật khẩu khi đang bật", () => {
  const change = async (code?: string) =>
    (await import("@/app/(auth)/actions")).changePassword("matkhaucu", "matkhaumoi", code);
  beforeEach(() => {
    session.aal = "aal2";
  });

  it("nhập đủ mật khẩu cũ và mã thì đổi, với phiên đã lên lại hai lớp", async () => {
    auth.updateUser.mockImplementation(async () => ({ error: session.aal === "aal2" ? null : { code: "insufficient_aal" } }));
    expect(await change("123456")).toMatchObject({ success: true });
  });

  it("thiếu mã thì từ chối ngay, chưa đụng tới phiên", async () => {
    expect(await change()).toHaveProperty("error");
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it("mã sai thì không đổi, và phiên cũ được trả lại", async () => {
    session.codeError = { code: "mfa_verification_failed" };
    const before = token();
    expect(await change("000000")).toEqual({ error: expect.stringContaining("Mã không đúng") });
    expect(auth.updateUser).not.toHaveBeenCalled();
    expect(auth.setSession).toHaveBeenCalledWith(expect.objectContaining({ access_token: before }));
  });
});
