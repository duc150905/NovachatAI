import { describe, expect, it } from "vitest";
import { resolveRequestOrigin } from "@/lib/request-origin";

const SITE = "https://novachat.example.com";

function headers(map: Record<string, string>) {
  return { get: (name: string) => map[name.toLowerCase()] ?? null };
}

function resolve(
  map: Record<string, string>,
  isProduction: boolean,
  requestUrl = "http://localhost:3000/auth/callback?code=x"
) {
  return resolveRequestOrigin({
    headers: headers(map),
    requestUrl,
    isProduction,
    siteUrl: SITE,
  });
}

describe("dev — tin host, vì đó chính là mục đích", () => {
  it("mở bằng địa chỉ LAN thì trả về đúng địa chỉ LAN, không phải localhost", () => {
    // Không có dòng này thì đăng nhập trên điện thoại xong bị đá về
    // http://localhost:3000 — mà trên điện thoại, localhost là chính nó.
    expect(resolve({ host: "192.168.1.12:3000" }, false)).toBe("http://192.168.1.12:3000");
  });

  it("mở bằng localhost thì vẫn là localhost", () => {
    expect(resolve({ host: "localhost:3000" }, false)).toBe("http://localhost:3000");
  });
});

describe("production — chỉ tin host nằm trong danh sách cho phép", () => {
  it("đúng tên miền của site thì dùng luôn", () => {
    expect(resolve({ "x-forwarded-host": "novachat.example.com", "x-forwarded-proto": "https" }, true)).toBe(SITE);
  });

  it("tên miền preview của Vercel cũng được nhận", () => {
    // Mỗi bản xem trước một tên miền khác nhau, không khai trước vào env được.
    expect(
      resolve({ "x-forwarded-host": "novachat-git-abc123.vercel.app", "x-forwarded-proto": "https" }, true)
    ).toBe("https://novachat-git-abc123.vercel.app");
  });

  it("HOST GIẢ thì bị bỏ, quay về địa chỉ công khai đã khai", () => {
    // Đây là phần đáng giá nhất của file này. Tin host vô điều kiện nghĩa là ai
    // gửi `Host: evil.com` cũng khiến route đăng nhập chuyển hướng sang đó —
    // open redirect ngay trong luồng xác thực.
    expect(resolve({ host: "evil.com" }, true)).toBe(SITE);
    expect(resolve({ "x-forwarded-host": "evil.com", "x-forwarded-proto": "https" }, true)).toBe(SITE);
  });

  it("không lừa được bằng tên miền chứa tên miền thật", () => {
    expect(resolve({ "x-forwarded-host": "novachat.example.com.evil.com" }, true)).toBe(SITE);
  });

  it("không lừa được bằng tên miền kết thúc giống vercel.app", () => {
    // `.endsWith(".vercel.app")` — dấu chấm phía trước là thứ chặn
    // "notvercel.app" và "evilvercel.app".
    expect(resolve({ "x-forwarded-host": "evilvercel.app" }, true)).toBe(SITE);
  });
});

describe("thiếu header thì vẫn phải trả về một địa chỉ dùng được", () => {
  it("dev: quay về địa chỉ trong request.url", () => {
    expect(resolve({}, false)).toBe("http://localhost:3000");
  });

  it("production: quay về địa chỉ công khai, KHÔNG phải request.url", () => {
    // request.url lúc chạy trên server có thể là localhost — chuyển hướng người
    // dùng về đó là đưa họ về chính máy của họ.
    expect(resolve({}, true)).toBe(SITE);
  });
});

describe("giao thức", () => {
  it("có x-forwarded-proto thì theo nó", () => {
    expect(
      resolve({ "x-forwarded-host": "novachat.example.com", "x-forwarded-proto": "https" }, true)
    ).toBe("https://novachat.example.com");
  });

  it("không có thì coi như http — chỉ xảy ra khi không qua proxy, tức là dev", () => {
    expect(resolve({ host: "192.168.1.12:3000" }, false)).toBe("http://192.168.1.12:3000");
  });
});
