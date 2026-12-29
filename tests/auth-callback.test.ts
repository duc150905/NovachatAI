import { beforeEach, describe, expect, it, vi } from "vitest";
import { safeNextPath } from "@/lib/request-origin";

const exchange = vi.hoisted(() => ({ error: null as { code: string } | null }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }) }));
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({ auth: { exchangeCodeForSession: async () => ({ error: exchange.error }) } }),
}));

/** Gọi callback với mã đăng nhập hợp lệ, trả về nơi nó chuyển hướng tới. */
async function redirectFor(query: string): Promise<URL> {
  const { GET } = await import("@/app/auth/callback/route");
  const res = await GET(
    new Request(`http://localhost:3000/auth/callback?code=abc${query}`, { headers: { host: "localhost:3000" } })
  );
  return new URL(res.headers.get("location")!);
}

beforeEach(() => {
  vi.resetModules();
  exchange.error = null;
});

const OUTSIDE = ["@evil.com", ".evil.com", "//evil.com", "/\\evil.com", "/\t/evil.com", "https://evil.com", "evil.com", "//["];

describe("callback đăng nhập chuyển hướng đi đâu", () => {
  it.each(OUTSIDE)("next=%j không ra khỏi app", async (next) => {
    const target = await redirectFor(`&next=${encodeURIComponent(next)}`);
    expect(target.host).toBe("localhost:3000");
    expect(target.pathname).toBe("/chat");
  });

  it("đặt lại mật khẩu vẫn về đúng trang của nó", async () => {
    const target = await redirectFor("&type=recovery&next=/reset-password");
    expect(target.pathname).toBe("/reset-password");
    expect(target.searchParams.get("verified")).toBe("recovery");
  });

  it("đăng nhập Google không gửi next thì về /chat", async () => {
    expect((await redirectFor("")).pathname).toBe("/chat");
    expect(safeNextPath(null)).toBe("/chat");
  });

  it.each([
    ["&type=signup", "link"],
    ["&type=recovery&next=/reset-password", "link"],
    ["", "oauth"],
  ])("đổi mã thất bại (%j) thì về đăng nhập với lý do %s", async (query, reason) => {
    exchange.error = { code: "bad_code_verifier" };
    const target = await redirectFor(query);
    expect(target.pathname + target.search).toBe(`/login?error=${reason}`);
  });
});
