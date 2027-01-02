import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables } from "./helpers/db";
import { AUTH_ATTEMPTS_PER_EMAIL, AUTH_ATTEMPTS_PER_IP } from "@/lib/auth-attempt-gate";

/**
 * Bốn thao tác đoán được mật khẩu hoặc gửi được mail đều phải đi qua trần lượt
 * thử, và khi hết lượt thì KHÔNG được gọi Supabase nữa: gọi tiếp là ăn vào rổ
 * chung của cả app bên Supabase, đúng thứ trần này sinh ra để bảo vệ.
 */

const auth = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  updateUser: vi.fn(),
  getUser: vi.fn(),
}));
const ip = vi.hoisted(() => ({ value: "1.2.3.4" }));

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": ip.value, origin: "http://localhost:3000" }),
}));

beforeAll(ensureTestSchema);
beforeEach(async () => {
  await resetTables();
  ip.value = "1.2.3.4";
  for (const fn of Object.values(auth)) fn.mockReset();
  auth.signInWithPassword.mockResolvedValue({ error: { message: "Invalid login credentials" } });
  auth.signUp.mockResolvedValue({ error: null, data: { session: null } });
  auth.resetPasswordForEmail.mockResolvedValue({ error: null });
  auth.updateUser.mockResolvedValue({ error: null });
  auth.getUser.mockResolvedValue({ data: { user: { id: "u1", email: "an@vi.du" } } });
});
afterAll(closeTestDb);

const actions = () => import("@/app/(auth)/actions");

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

const BI_CHAN = /thử quá nhiều lần/;

describe("trần lượt thử của phần đăng nhập", () => {
  it("đăng nhập: hết lượt theo IP thì báo đợi và không gọi Supabase", async () => {
    const { login } = await actions();
    for (let i = 0; i < AUTH_ATTEMPTS_PER_IP; i++) {
      await login(form({ email: `nguoi${i}@vi.du`, password: "sai" }));
    }
    auth.signInWithPassword.mockClear();

    const ketQua = await login(form({ email: "moi@vi.du", password: "sai" }));

    expect(ketQua.error).toMatch(BI_CHAN);
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it("đăng nhập: một tài khoản bị dò từ nhiều IP cũng bị chặn", async () => {
    const { login } = await actions();
    for (let i = 0; i < AUTH_ATTEMPTS_PER_EMAIL; i++) {
      ip.value = `10.0.0.${i}`;
      await login(form({ email: "an@vi.du", password: `sai${i}` }));
    }
    ip.value = "10.0.0.99";

    expect((await login(form({ email: "an@vi.du", password: "dung" }))).error).toMatch(BI_CHAN);
  });

  it("đăng ký và gửi mail đặt lại cũng tính lượt", async () => {
    const { signup, requestPasswordReset } = await actions();
    for (let i = 0; i < AUTH_ATTEMPTS_PER_EMAIL; i++) {
      await signup(form({ email: "an@vi.du", password: "matkhau", confirmPassword: "matkhau" }));
    }

    expect((await signup(form({ email: "an@vi.du", password: "matkhau", confirmPassword: "matkhau" }))).error).toMatch(BI_CHAN);
    expect(await requestPasswordReset("an@vi.du", "http://localhost:3000")).toMatchObject({ error: expect.stringMatching(BI_CHAN) });
    expect(auth.signUp).toHaveBeenCalledTimes(AUTH_ATTEMPTS_PER_EMAIL);
    expect(auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it("đổi mật khẩu: không cho đoán mật khẩu hiện tại mãi", async () => {
    const { changePassword } = await actions();
    for (let i = 0; i < AUTH_ATTEMPTS_PER_EMAIL; i++) {
      await changePassword(`sai${i}`, "matkhaumoi");
    }
    auth.signInWithPassword.mockClear();

    expect((await changePassword("dung", "matkhaumoi")).error).toMatch(BI_CHAN);
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it("chưa tới trần thì vẫn đăng nhập bình thường", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: null });
    const { login } = await actions();

    expect(await login(form({ email: "an@vi.du", password: "dung" }))).toEqual({ success: true });
  });
});

/** Supabase là bên kiểm mã CAPTCHA, app chỉ chuyển mã đi. */
describe("mã CAPTCHA", () => {
  const withToken = expect.objectContaining({ options: expect.objectContaining({ captchaToken: "ma-1" }) });

  it("được chuyển tới Supabase ở cả bốn thao tác", async () => {
    const { login, signup, requestPasswordReset, changePassword } = await actions();
    await login(form({ email: "an@vi.du", password: "x", captchaToken: "ma-1" }));
    expect(auth.signInWithPassword).toHaveBeenLastCalledWith(withToken);

    await signup(form({ email: "an@vi.du", password: "matkhau", confirmPassword: "matkhau", captchaToken: "ma-1" }));
    expect(auth.signUp).toHaveBeenLastCalledWith(withToken);

    await requestPasswordReset("an@vi.du", "http://localhost:3000", "ma-1");
    expect(auth.resetPasswordForEmail).toHaveBeenLastCalledWith("an@vi.du", expect.objectContaining({ captchaToken: "ma-1" }));

    auth.signInWithPassword.mockClear();
    await changePassword("cu", "matkhaumoi", undefined, "ma-1");
    expect(auth.signInWithPassword).toHaveBeenLastCalledWith(withToken);
  });

  it("bị từ chối thì nói đúng lý do, không nói sai mật khẩu hay đã gửi thư", async () => {
    const error = { code: "captcha_failed", message: "captcha protection: request disallowed" };
    auth.signInWithPassword.mockResolvedValue({ error });
    auth.resetPasswordForEmail.mockResolvedValue({ error });
    const { login, requestPasswordReset, changePassword } = await actions();

    const refused = { error: expect.stringContaining("người thật") };
    expect(await login(form({ email: "an@vi.du", password: "x" }))).toEqual(refused);
    expect(await changePassword("cu", "matkhaumoi")).toEqual(refused);
    expect(await requestPasswordReset("an@vi.du", "http://localhost:3000")).toEqual(refused);
  });
});
