import { describe, expect, it } from "vitest";
import { buildCsp } from "@/lib/csp";

const SUPABASE = "https://du-an.supabase.co";

/** "script-src 'self' x; img-src y" → { "script-src": ["'self'", "x"], ... } */
function parse(csp: string): Record<string, string[]> {
  return Object.fromEntries(
    csp.split(";").map((directive) => {
      const [name, ...sources] = directive.trim().split(/\s+/);
      return [name, sources];
    })
  );
}

const production = parse(buildCsp("bWE=", { isDev: false, supabaseUrl: SUPABASE }));

describe("CSP của bản chạy thật", () => {
  it("chỉ cho chạy script mang đúng mã của lượt tải trang này", () => {
    expect(production["script-src"]).toContain("'nonce-bWE='");
    expect(production["script-src"]).toContain("'strict-dynamic'");
    // Một trong hai chữ này là đủ để mọi script chèn vào chạy được.
    expect(production["script-src"]).not.toContain("'unsafe-inline'");
    expect(production["script-src"]).not.toContain("'unsafe-eval'");
  });

  it("trình duyệt chỉ gửi và nhận dữ liệu với app và Supabase", () => {
    expect(production["connect-src"]).toEqual(["'self'", SUPABASE]);
    expect(production["img-src"]).toEqual(["'self'", "blob:", "data:", SUPABASE]);
    expect(production["default-src"]).toEqual(["'self'"]);
  });

  it("chỉ nhúng được khung của Cloudflare, nơi ô CAPTCHA chạy", () => {
    expect(production["frame-src"]).toEqual(["https://challenges.cloudflare.com"]);
  });

  it("giữ các chốt đã có từ trước", () => {
    expect(production["frame-ancestors"]).toEqual(["'none'"]);
    expect(production["base-uri"]).toEqual(["'self'"]);
    expect(production["form-action"]).toEqual(["'self'"]);
    expect(production["object-src"]).toEqual(["'none'"]);
  });
});

it("lúc dev mới mở thêm eval và WebSocket, vì React và phần tự tải lại trang cần", () => {
  const dev = parse(buildCsp("bWE=", { isDev: true, supabaseUrl: SUPABASE }));
  expect(dev["script-src"]).toContain("'unsafe-eval'");
  expect(dev["connect-src"]).toContain("ws:");
});
