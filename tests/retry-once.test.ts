import { describe, expect, it, vi } from "vitest";
import { retryOnce } from "@/lib/retry-once";

/**
 * Thử lại ĐÚNG MỘT lần.
 *
 * Sinh ra từ một lỗi có thật: bấm 👍 trên một câu trả lời rất ngắn có thể tới
 * server TRƯỚC khi hàng tin nhắn của trợ lý kịp được ghi — thanh phản hồi hiện
 * ra lúc luồng trả lời đóng lại, mà hàng đó cũng được ghi đúng khoảnh khắc ấy.
 * Người dùng nhận thông báo "không lưu được" cho một thao tác hoàn toàn hợp lệ.
 */

describe("retryOnce", () => {
  it("chạy đúng một lần khi lệnh thành công ngay", async () => {
    const task = vi.fn(async () => "xong");

    await expect(retryOnce(task, { delayMs: 10, wait: async () => {} })).resolves.toBe("xong");
    expect(task).toHaveBeenCalledTimes(1);
  });

  it("hỏng lần đầu rồi thành công thì trả kết quả của lần hai", async () => {
    let lan = 0;
    const task = async () => {
      lan += 1;
      if (lan === 1) throw new Error("hàng tin nhắn chưa kịp ghi");
      return "lần hai xong";
    };

    await expect(retryOnce(task, { delayMs: 10, wait: async () => {} })).resolves.toBe(
      "lần hai xong"
    );
    expect(lan).toBe(2);
  });

  it("chờ giữa hai lần thử, đủ để lệnh ghi bên kia kịp xong", async () => {
    // Thử lại NGAY lập tức thì gần như chắc chắn vấp đúng vào khoảng trống vừa
    // làm hỏng lần đầu — chờ mới là phần có tác dụng, không phải việc gọi lại.
    const cho = vi.fn(async () => {});
    let lan = 0;
    const task = async () => {
      lan += 1;
      if (lan === 1) throw new Error("chưa có");
      return "ok";
    };

    await retryOnce(task, { delayMs: 700, wait: cho });

    expect(cho).toHaveBeenCalledWith(700);
  });

  it("hỏng cả hai lần thì ném lỗi của LẦN SAU", async () => {
    // Lần sau là tình trạng mới nhất. Ném lỗi lần đầu nghĩa là báo cáo một
    // trạng thái đã cũ hơn một nhịp.
    let lan = 0;
    const task = async () => {
      lan += 1;
      throw new Error(`hỏng lần ${lan}`);
    };

    await expect(retryOnce(task, { delayMs: 1, wait: async () => {} })).rejects.toThrow(
      "hỏng lần 2"
    );
    expect(lan).toBe(2);
  });

  it("KHÔNG thử lại lần thứ ba", async () => {
    const task = vi.fn(async () => {
      throw new Error("luôn hỏng");
    });

    await expect(retryOnce(task, { delayMs: 1, wait: async () => {} })).rejects.toThrow();
    expect(task).toHaveBeenCalledTimes(2);
  });
});
