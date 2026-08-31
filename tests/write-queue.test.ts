import { describe, expect, it } from "vitest";
import { createWriteQueue } from "@/lib/write-queue";

/**
 * Hàng đợi ghi theo khoá.
 *
 * Sinh ra từ một lỗi có thật trong phần phản hồi: một lần bấm 👎 tạo HAI lệnh
 * ghi — lệnh đầu "down, chưa có lý do", lệnh sau "down + lý do người dùng vừa
 * gõ". Không có gì bảo đảm thứ tự tới đích, và lệnh đầu về sau lệnh sau thì lý
 * do bị đặt lại thành NULL, im lặng, không ai biết.
 */

/** Promise mở được từ bên ngoài — để test tự quyết lệnh nào xong trước. */
function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("createWriteQueue", () => {
  it("chạy hai lệnh cùng khoá TUẦN TỰ, không chồng lên nhau", async () => {
    const queue = createWriteQueue();
    const nhat_ky: string[] = [];
    const cho = deferred();

    const lenh1 = queue.run("m1", async () => {
      nhat_ky.push("1 bắt đầu");
      await cho.promise;
      nhat_ky.push("1 xong");
    });
    const lenh2 = queue.run("m1", async () => {
      nhat_ky.push("2 bắt đầu");
    });

    // Lệnh 2 KHÔNG được bắt đầu khi lệnh 1 còn đang chạy.
    await Promise.resolve();
    expect(nhat_ky).toEqual(["1 bắt đầu"]);

    cho.resolve();
    await Promise.all([lenh1, lenh2]);
    expect(nhat_ky).toEqual(["1 bắt đầu", "1 xong", "2 bắt đầu"]);
  });

  it("lệnh trước hỏng thì lệnh sau VẪN chạy", async () => {
    // Không có tính chất này thì đúng một lỗi mạng làm kẹt cứng mọi lượt bấm
    // sau đó của chính tin nhắn đó, cho tới khi tải lại trang.
    const queue = createWriteQueue();
    const nhat_ky: string[] = [];

    const hong = queue.run("m1", async () => {
      throw new Error("mạng rớt");
    });
    const sau = queue.run("m1", async () => {
      nhat_ky.push("lệnh sau đã chạy");
    });

    await expect(hong).rejects.toThrow("mạng rớt");
    await sau;
    expect(nhat_ky).toEqual(["lệnh sau đã chạy"]);
  });

  it("ném lỗi về đúng người gọi lệnh đó, không lẫn sang lệnh khác", async () => {
    const queue = createWriteQueue();

    const hong = queue.run("m1", async () => {
      throw new Error("của lệnh một");
    });
    const lanh = queue.run("m1", async () => "xong");

    await expect(hong).rejects.toThrow("của lệnh một");
    await expect(lanh).resolves.toBe("xong");
  });

  it("khoá khác nhau thì KHÔNG phải chờ nhau", async () => {
    // Bấm phản hồi cho tin nhắn A không có lý do gì phải chờ tin nhắn B.
    const queue = createWriteQueue();
    const nhat_ky: string[] = [];
    const cho = deferred();

    const a = queue.run("m1", async () => {
      await cho.promise;
      nhat_ky.push("A");
    });
    const b = queue.run("m2", async () => {
      nhat_ky.push("B");
    });

    await b;
    expect(nhat_ky).toEqual(["B"]);

    cho.resolve();
    await a;
    expect(nhat_ky).toEqual(["B", "A"]);
  });

  it("dọn khoá sau khi lệnh cuối xong, không phình mãi", async () => {
    const queue = createWriteQueue();

    await queue.run("m1", async () => "xong");
    // Việc dọn nằm ở một microtask nối SAU lệnh, nên nó chưa chạy ngay khi
    // người gọi nhận được kết quả. Nhường một nhịp — đây là điều kiện thật của
    // hàng đợi, không phải nới lỏng phép kiểm.
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(queue.size()).toBe(0);
  });
});
