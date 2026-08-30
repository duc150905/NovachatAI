import { describe, it, expect } from "vitest";
import {
  ATTACHMENTS_BUCKET,
  buildAttachmentPath,
  chatIdFromPath,
  isPathOwnedBy,
  parseAttachmentPath,
} from "@/lib/storage-paths";

const USER = "11111111-1111-1111-1111-111111111111";
const OTHER = "22222222-2222-2222-2222-222222222222";
const CHAT = "33333333-3333-3333-3333-333333333333";
/**
 * Tên object PHẢI là `<uuid>.<ext>` — đúng thứ `buildAttachmentPath` sinh ra.
 * Đây là lớp chặt thứ hai và là cố ý: một đường dẫn chỉ hợp lệ khi chính app
 * đã mint ra nó, nên những chuỗi "trông hợp lý" mà app chưa từng tạo cũng rụng.
 */
const OBJ = "44444444-4444-4444-4444-444444444444.png";

describe("buildAttachmentPath", () => {
  it("dựng đúng dạng <userId>/<chatId>/<uuid>.<ext>", () => {
    const path = buildAttachmentPath(USER, CHAT, "image/png");
    expect(path).toMatch(
      new RegExp(`^${USER}/${CHAT}/[0-9a-f-]{36}\.png$`)
    );
  });

  it("chọn phần mở rộng theo kiểu tệp, không theo tên người dùng đặt", () => {
    expect(buildAttachmentPath(USER, CHAT, "image/jpeg")).toMatch(/\.jpg$/);
    expect(buildAttachmentPath(USER, CHAT, "application/pdf")).toMatch(/\.pdf$/);
    expect(buildAttachmentPath(USER, CHAT, "text/csv")).toMatch(/\.csv$/);
  });

  /**
   * Tên tệp gốc KHÔNG bao giờ được đi vào đường dẫn. Nó do người dùng đặt, có
   * thể chứa `../`, dấu cách, ký tự Unicode, hoặc dài vài trăm ký tự. Sinh tên
   * mới bằng uuid thì cả nhóm vấn đề đó biến mất thay vì phải lọc từng thứ.
   */
  it("hai lần gọi cho hai đường dẫn khác nhau", () => {
    expect(buildAttachmentPath(USER, CHAT, "image/png")).not.toBe(
      buildAttachmentPath(USER, CHAT, "image/png")
    );
  });

  it("từ chối kiểu tệp chưa được duyệt", () => {
    expect(() => buildAttachmentPath(USER, CHAT, "application/x-msdownload")).toThrow();
    expect(() => buildAttachmentPath(USER, CHAT, "image/svg+xml")).toThrow();
  });
});

describe("isPathOwnedBy", () => {
  /**
   * Đây là thứ THAY THẾ cho lớp chặn SSRF của `isSafeAttachmentUrl`.
   *
   * Trước đây server không bao giờ đi tải một địa chỉ do client gửi lên. Sau khi
   * chuyển sang Storage, server CÓ tải — nên phải có một lớp khác đứng vào chỗ
   * đó, và đây chính là nó. Mọi bài test dưới đây là một cách người ta sẽ thử.
   */
  it("nhận đường dẫn của chính người đó", () => {
    expect(isPathOwnedBy(`${USER}/${CHAT}/${OBJ}`, USER)).toBe(true);
  });

  it("từ chối đường dẫn của người khác", () => {
    expect(isPathOwnedBy(`${OTHER}/${CHAT}/${OBJ}`, USER)).toBe(false);
  });

  it("từ chối mọi kiểu thoát khỏi thư mục", () => {
    expect(isPathOwnedBy(`${USER}/../${OTHER}/${CHAT}/${OBJ}`, USER)).toBe(false);
    expect(isPathOwnedBy(`${USER}/${CHAT}/../../${OTHER}/x.png`, USER)).toBe(false);
    expect(isPathOwnedBy(`../${USER}/${CHAT}/${OBJ}`, USER)).toBe(false);
    expect(isPathOwnedBy(`${USER}/./${CHAT}/${OBJ}`, USER)).toBe(false);
  });

  /**
   * So theo ĐOẠN đường dẫn, không phải theo tiền tố chuỗi. `startsWith(userId)`
   * trông đúng nhưng sai: một uuid khác bắt đầu bằng đúng chuỗi đó sẽ lọt.
   */
  it("từ chối id chỉ TRÙNG TIỀN TỐ chứ không trùng cả đoạn", () => {
    const lookalike = `${USER}extra/${CHAT}/${OBJ}`;
    expect(isPathOwnedBy(lookalike, USER)).toBe(false);
  });

  it("từ chối đường dẫn tuyệt đối, chuỗi rỗng và rác", () => {
    expect(isPathOwnedBy(`/${USER}/${CHAT}/${OBJ}`, USER)).toBe(false);
    expect(isPathOwnedBy("", USER)).toBe(false);
    expect(isPathOwnedBy(`${USER}`, USER)).toBe(false);
    expect(isPathOwnedBy(`${USER}/${CHAT}`, USER)).toBe(false);
  });

  it("từ chối khi userId rỗng, không mở cửa cho tất cả", () => {
    expect(isPathOwnedBy(`${USER}/${CHAT}/${OBJ}`, "")).toBe(false);
  });

  it("từ chối tên object không phải uuid — kể cả khi hai đoạn đầu đúng", () => {
    expect(isPathOwnedBy(`${USER}/${CHAT}/anh-cua-toi.png`, USER)).toBe(false);
    expect(parseAttachmentPath(`${USER}/${CHAT}/anh-cua-toi.png`)).toBeNull();
  });

});

describe("parseAttachmentPath / chatIdFromPath", () => {
  it("tách lại được ba phần từ đường dẫn hợp lệ", () => {
    const path = buildAttachmentPath(USER, CHAT, "image/png");
    const parsed = parseAttachmentPath(path);
    expect(parsed).not.toBeNull();
    expect(parsed!.userId).toBe(USER);
    expect(parsed!.chatId).toBe(CHAT);
  });

  it("đường dẫn hỏng thì trả null chứ không ném lỗi", () => {
    expect(parseAttachmentPath("linh tinh")).toBeNull();
    expect(parseAttachmentPath("")).toBeNull();
    expect(parseAttachmentPath(`${USER}/khong-phai-uuid/${OBJ}`)).toBeNull();
  });

  /**
   * Trang /share dựa vào chính hàm này để biết object thuộc đoạn chat nào rồi
   * mới đối chiếu với `shared_chats`. Nó trả null cho đường dẫn hỏng, nên chỗ
   * gọi buộc phải xử lý null thay vì vô tình so với `undefined`.
   */
  it("chatIdFromPath trả null cho đường dẫn hỏng", () => {
    expect(chatIdFromPath(`${USER}/${CHAT}/${OBJ}`)).toBe(CHAT);
    expect(chatIdFromPath("../../etc/passwd")).toBeNull();
  });
});

describe("ATTACHMENTS_BUCKET", () => {
  it("là một hằng số, không phải chuỗi rải rác khắp nơi", () => {
    expect(ATTACHMENTS_BUCKET).toBe("attachments");
  });
});
