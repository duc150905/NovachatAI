import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isOwner } from "@/lib/owner";

/**
 * Hàm này gác hai thứ khác hẳn nhau: phần miễn trừ trần lượt gọi model, và
 * trang đọc phản hồi của MỌI người dùng. Cái thứ hai khiến một câu trả lời sai
 * không còn là chuyện đặc quyền nhỏ nữa.
 */
const KEY = "RATE_LIMIT_OWNER_USER_ID";
const OWNER = "39c5daf1-6865-4898-b864-0ab69ba23a56";
let saved: string | undefined;

beforeEach(() => { saved = process.env[KEY]; });
afterEach(() => {
  if (saved === undefined) delete process.env[KEY];
  else process.env[KEY] = saved;
});

describe("isOwner", () => {
  it("nhận đúng id đã cấu hình", () => {
    process.env[KEY] = OWNER;
    expect(isOwner(OWNER)).toBe(true);
  });

  it("từ chối id khác", () => {
    process.env[KEY] = OWNER;
    expect(isOwner("22222222-2222-4222-8222-222222222222")).toBe(false);
  });

  it("KHÔNG đặt biến môi trường thì KHÔNG ai là chủ", () => {
    // Chiều an toàn: quên đặt biến thì mất một đặc quyền. Chiều ngược lại là
    // quên đặt biến thì mở trang phản hồi cho người lạ.
    delete process.env[KEY];
    expect(isOwner(OWNER)).toBe(false);
  });

  it("biến rỗng hoặc toàn khoảng trắng cũng không mở cho ai", () => {
    process.env[KEY] = "";
    expect(isOwner(OWNER)).toBe(false);
    process.env[KEY] = "   ";
    expect(isOwner(OWNER)).toBe(false);
  });

  it("không có người đăng nhập thì không phải chủ", () => {
    process.env[KEY] = OWNER;
    expect(isOwner(null)).toBe(false);
    expect(isOwner(undefined)).toBe(false);
  });

  it("bỏ qua khoảng trắng thừa hai đầu biến môi trường", () => {
    // Dán id vào Vercel rất dễ dính khoảng trắng, và triệu chứng sẽ là quyền
    // im lặng không hoạt động.
    process.env[KEY] = `  ${OWNER}  `;
    expect(isOwner(OWNER)).toBe(true);
  });
});
