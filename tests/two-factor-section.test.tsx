// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import TwoFactorSection from "@/components/account/two-factor-section";
import { ToastProvider } from "@/components/ui/toast";

const actions = vi.hoisted(() => ({
  startTwoFactor: vi.fn(),
  confirmTwoFactor: vi.fn(),
  disableTwoFactor: vi.fn(),
}));
vi.mock("@/app/(auth)/two-factor-actions", () => actions);

beforeEach(() => {
  actions.startTwoFactor.mockResolvedValue({ factorId: "f1", qrCode: "data:image/svg+xml;utf-8,x", secret: "KHOABIMAT" });
  actions.confirmTwoFactor.mockResolvedValue({ success: true });
  actions.disableTwoFactor.mockResolvedValue({ success: true });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const show = (enabled: boolean) =>
  render(
    <ToastProvider>
      <TwoFactorSection initialEnabled={enabled} />
    </ToastProvider>
  );
const typeCode = (code: string, button: string) => {
  fireEvent.change(screen.getByLabelText("Mã 6 số"), { target: { value: code } });
  fireEvent.click(screen.getByRole("button", { name: button }));
};

it("bật: hiện mã QR và khoá, nhập mã đúng thì thành đang bật và khoá biến mất", async () => {
  show(false);
  fireEvent.click(screen.getByRole("button", { name: "Bật xác thực 2 lớp" }));
  expect(await screen.findByText("KHOABIMAT")).toBeTruthy();
  expect(screen.getByAltText("Mã QR để quét").getAttribute("src")).toContain("data:image/svg+xml");

  typeCode("123456", "Bật");
  await screen.findByRole("button", { name: "Tắt xác thực 2 lớp" });
  expect(actions.confirmTwoFactor).toHaveBeenCalledWith("f1", "123456");
  expect(screen.queryByText("KHOABIMAT")).toBeNull();
});

it("mã sai thì báo lỗi, xoá ô nhập và giữ nguyên mã QR để thử lại", async () => {
  actions.confirmTwoFactor.mockResolvedValue({ error: "Mã không đúng." });
  show(false);
  fireEvent.click(screen.getByRole("button", { name: "Bật xác thực 2 lớp" }));
  await screen.findByText("KHOABIMAT");
  typeCode("000000", "Bật");
  expect((await screen.findByRole("alert")).textContent).toBe("Mã không đúng.");
  expect((screen.getByLabelText("Mã 6 số") as HTMLInputElement).value).toBe("");
  expect(screen.getByText("KHOABIMAT")).toBeTruthy();
});

it("tắt: phải nhập mã, không tắt ngay khi bấm", async () => {
  show(true);
  fireEvent.click(screen.getByRole("button", { name: "Tắt xác thực 2 lớp" }));
  expect(actions.disableTwoFactor).not.toHaveBeenCalled();
  typeCode("123456", "Tắt");
  await waitFor(() => expect(actions.disableTwoFactor).toHaveBeenCalledWith("123456"));
  await screen.findByRole("button", { name: "Bật xác thực 2 lớp" });
});
