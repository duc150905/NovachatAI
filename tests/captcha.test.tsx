// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const actions = vi.hoisted(() => ({
  login: vi.fn(),
  signup: vi.fn(),
  signInWithOAuthAction: vi.fn(),
  requestPasswordReset: vi.fn(),
  changePassword: vi.fn(),
}));
vi.mock("@/app/(auth)/actions", () => actions);
vi.mock("@/app/(auth)/two-factor-actions", () => ({}));
vi.mock("@/app/chat/actions", () => ({}));
vi.mock("@/app/chat/settings-actions", () => ({}));
vi.mock("@/lib/report-error", () => ({ reportError: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("@/components/account/two-factor-section", () => ({ default: () => null }));
vi.mock("@/components/nova-usage-bar", () => ({ default: () => null }));
vi.mock("@/components/chat/public-links-dialog", () => ({ default: () => null }));

import LoginPage from "@/app/(auth)/login/page";
import AccountSettings from "@/components/account/account-settings";

/** Thay cho script của Cloudflare: mỗi lần làm mới phát ra một mã khác, như bản thật. */
type Options = { sitekey: string; callback: (token: string) => void; "error-callback": () => boolean; "expired-callback": () => void };
const turnstile = { render: vi.fn(), reset: vi.fn(), remove: vi.fn() };
const widget = () => turnstile.render.mock.lastCall![1] as Options;
const solve = (token: string) => act(async () => widget().callback(token));

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "khoa-thu");
  vi.stubGlobal("turnstile", turnstile);
  for (const fn of [...Object.values(turnstile), ...Object.values(actions)]) fn.mockReset();
  turnstile.render.mockReturnValue("w1");
  actions.login.mockResolvedValue({ error: "Email hoặc mật khẩu không đúng." });
  actions.signup.mockResolvedValue({ error: "x" });
  actions.requestPasswordReset.mockResolvedValue({ success: true });
  actions.changePassword.mockResolvedValue({ error: "Mật khẩu hiện tại không đúng." });
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function openPasswordStep() {
  const view = render(<LoginPage />);
  const email = view.container.querySelector<HTMLInputElement>('input[type="email"]:not([readonly])')!;
  fireEvent.change(email, { target: { value: "an@vi.du" } });
  fireEvent.submit(email.closest("form")!);
  const password = screen.getByPlaceholderText("Mật khẩu");
  fireEvent.change(password, { target: { value: "matkhau" } });
  return { submit: () => act(async () => void fireEvent.submit(password.closest("form")!)) };
}

describe("trang đăng nhập khi có CAPTCHA", () => {
  it("chưa tới bước mật khẩu thì chưa tải gì của Cloudflare", () => {
    render(<LoginPage />);
    expect(turnstile.render).not.toHaveBeenCalled();
  });

  it("gửi kèm mã, rồi xin mã mới vì mỗi mã chỉ dùng được một lần", async () => {
    const { submit } = openPasswordStep();
    await waitFor(() => expect(turnstile.render).toHaveBeenCalled());
    expect(widget().sitekey).toBe("khoa-thu");
    await solve("ma-1");
    await submit();
    expect((actions.login.mock.lastCall![0] as FormData).get("captchaToken")).toBe("ma-1");
    expect(turnstile.reset).toHaveBeenCalledWith("w1");

    // Mã mới chưa về mà bấm tiếp: không được gửi lại mã cũ.
    await submit();
    expect(actions.login).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText(/Hãy đợi/).length).toBeGreaterThan(0);

    await solve("ma-2");
    await submit();
    expect((actions.login.mock.lastCall![0] as FormData).get("captchaToken")).toBe("ma-2");
  });

  it("mã hết hạn thì không gửi mã đó nữa", async () => {
    const { submit } = openPasswordStep();
    await waitFor(() => expect(turnstile.render).toHaveBeenCalled());
    await solve("ma-1");
    await act(async () => widget()["expired-callback"]());
    await submit();
    expect(actions.login).not.toHaveBeenCalled();
  });

  it("ô kiểm tra hỏng thì nói lý do và chỉ đường khác, tự khỏi thì thôi báo", async () => {
    openPasswordStep();
    await waitFor(() => expect(turnstile.render).toHaveBeenCalled());
    await act(async () => void widget()["error-callback"]());
    expect(screen.getByText(/chặn quảng cáo/)).toBeTruthy();
    await solve("ma-1");
    expect(screen.queryByText(/chặn quảng cáo/)).toBeNull();
  });

  it("đăng ký và quên mật khẩu cũng gửi kèm mã", async () => {
    openPasswordStep();
    await waitFor(() => expect(turnstile.render).toHaveBeenCalled());
    await solve("ma-1");
    await act(async () => void fireEvent.click(screen.getByText("Quên mật khẩu?")));
    expect(actions.requestPasswordReset).toHaveBeenCalledWith("an@vi.du", window.location.origin, "ma-1");
    cleanup();

    const { submit } = openPasswordStep();
    await waitFor(() => expect(turnstile.render).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByText(/Đăng ký ngay/));
    for (const box of ["Mật khẩu", "Xác nhận mật khẩu"]) {
      fireEvent.change(screen.getByPlaceholderText(box), { target: { value: "matkhau" } });
    }
    await solve("ma-2");
    await submit();
    expect((actions.signup.mock.lastCall![0] as FormData).get("captchaToken")).toBe("ma-2");
  });

  it("form hẹp hơn 300px thì thu nhỏ ô cho vừa, không đổi sang ô vuông", async () => {
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(270);
    openPasswordStep();
    await waitFor(() => expect(turnstile.render).toHaveBeenCalled());
    width.mockRestore();
    const [box, options] = turnstile.render.mock.lastCall!;
    expect(options.size).toBe("flexible");
    expect(box.style.transform).toBe("scale(0.9)");
  });

  it("không đặt khoá thì không có ô kiểm tra, và đăng nhập như cũ", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");
    const { submit } = openPasswordStep();
    await submit();
    expect(actions.login).toHaveBeenCalledTimes(1);
    expect(turnstile.render).not.toHaveBeenCalled();
  });
});

it("đổi mật khẩu: chỉ tải khi bắt đầu nhập, và gửi kèm mã", async () => {
  render(
    <AccountSettings
      email="an@vi.du"
      hasPassword
      twoFactorEnabled={false}
      initialCustomInstructions={null}
      novaUsage={{} as never}
    />
  );
  expect(turnstile.render).not.toHaveBeenCalled();
  fireEvent.change(screen.getByPlaceholderText("Mật khẩu hiện tại"), { target: { value: "cu" } });
  fireEvent.change(screen.getByPlaceholderText("Mật khẩu mới"), { target: { value: "matkhaumoi" } });
  await waitFor(() => expect(turnstile.render).toHaveBeenCalled());
  await solve("ma-1");
  await act(async () => void fireEvent.submit(screen.getByPlaceholderText("Mật khẩu mới").closest("form")!));
  expect(actions.changePassword).toHaveBeenCalledWith("cu", "matkhaumoi", undefined, "ma-1");
});
