import { describe, expect, it } from "vitest";
import { streamText, type ModelMessage } from "ai";
import { MockLanguageModelV3, simulateReadableStream } from "ai/test";
import { cutNote } from "@/lib/local-context";
import { localModelMessages } from "@/lib/model-provider";
import { stripUnreadNotice, unreadNotice, withUnreadNotice } from "@/lib/unread-notice";

/**
 * Tệp dài bị cắt thì APP báo cho người dùng, không nhờ model báo: model được dặn
 * phải nói, và thử trong app thật ngày 23/12/2026 nó không nói.
 */

const file = (filename: string, text: string) => ({
  type: "file" as const,
  filename,
  mediaType: "text/plain",
  data: `data:text/plain;base64,${Buffer.from(text).toString("base64")}`,
});
const user = (...parts: object[]) =>
  ({ role: "user", content: [...parts, { type: "text", text: "tóm tắt" }] }) as ModelMessage;
const answer = (text: string) => ({ role: "assistant", content: [{ type: "text", text }] }) as ModelMessage;

const page = (n: number) => `--- Trang ${n} ---\n${"Chữ trong trang này. ".repeat(100)}`;
const pages = (count: number, total = count) =>
  `[Nội dung trích từ tệp (${total} trang).]\n\n${Array.from({ length: count }, (_, i) => page(i + 1)).join("\n\n")}`;

/** Đi qua đúng bước cắt thật của app. */
const noticeFor = (...messages: ModelMessage[]) =>
  unreadNotice(localModelMessages(messages, { keepImages: false }), "Nova");

describe("unreadNotice", () => {
  it("nói đọc tới trang nào, đúng với trang cuối model nhận được", () => {
    const sent = localModelMessages([user(file("luat.pdf", pages(60)))], { keepImages: false });
    const text = Buffer.from(String((sent[0].content as { data: string }[])[0].data).split(",")[1], "base64").toString();
    const last = [...text.matchAll(/--- Trang (\d+) ---/g)].at(-1)![1];
    expect(Number(last)).toBeLessThan(60);
    expect(unreadNotice(sent, "Nova")).toContain(`Nova mới đọc tới trang ${last} trên tổng 60 trang của tệp "luat.pdf"`);
  });

  it("tệp không có trang thì nói là mới đọc phần đầu", () => {
    expect(noticeFor(user(file("dai.docx", "Chữ thường. ".repeat(6000))))).toContain('Nova mới đọc phần đầu của tệp "dai.docx"');
  });

  it("tệp vừa chỗ, hoặc không có tệp nào: không báo", () => {
    expect(noticeFor(user(file("ngan.pdf", pages(3))))).toBeNull();
    expect(noticeFor(user())).toBeNull();
  });

  it("nhiều tệp cùng bị cắt thì nêu đủ, tệp đọc hết thì không nêu", () => {
    const notice = noticeFor(user(file("a.pdf", pages(60)), file("b.pdf", pages(50)), file("ngan.txt", "Ngắn.")))!;
    expect(notice).toContain('"a.pdf"');
    expect(notice).toContain('"b.pdf"');
    expect(notice).not.toContain("ngan.txt");
  });

  it("chỉ xét tin có tệp gần nhất: tệp cũ bị cắt để nhường chỗ thì không báo", () => {
    expect(noticeFor(user(file("cu.pdf", pages(60))), answer("Xong."), user(file("moi.txt", "Ngắn.")))).toBeNull();
    expect(noticeFor(user(file("cu.pdf", pages(60))), answer("Xong."), user())).toContain('"cu.pdf"');
  });

  it("câu 'bị cắt bớt' nằm sẵn trong tài liệu của người dùng không bị tưởng là ghi chú của app", () => {
    expect(noticeFor(user(file("a.txt", `${cutNote("--- Trang 3 ---")}\n\nCòn nữa.`)))).toBeNull();
  });
});

describe("stripUnreadNotice", () => {
  it("bỏ đúng dòng báo ở đầu câu trả lời, giữ nguyên phần còn lại", () => {
    const notice = noticeFor(user(file("luat.pdf", pages(60))))!;
    expect(stripUnreadNotice(`${notice}Tóm tắt đây.\n\n> Trích dẫn`)).toBe("Tóm tắt đây.\n\n> Trích dẫn");
  });

  it("không đụng trích dẫn do model tự viết", () => {
    const text = "> **Lưu ý:** cần nộp trước ngày 5.\n\nChi tiết ở dưới.";
    expect(stripUnreadNotice(text)).toBe(text);
  });
});

describe("withUnreadNotice", () => {
  /** Các mẩu chữ người dùng nhận được khi model gửi ra `deltas`. */
  async function shown(deltas: string[]) {
    const model = new MockLanguageModelV3({
      doStream: async () => ({
        stream: simulateReadableStream({
          chunks: [
            { type: "text-start" as const, id: "0" },
            ...deltas.map((delta) => ({ type: "text-delta" as const, id: "0", delta })),
            { type: "text-end" as const, id: "0" },
          ],
        }),
      }),
    });
    const result = streamText({ model: withUnreadNotice(model, "BÁO. "), prompt: "x" });
    return (await Array.fromAsync(result.textStream)).join("|");
  }

  it("đứng ngay trước chữ thật đầu tiên, một lần duy nhất", async () => {
    expect(await shown(["Tóm ", "tắt."])).toBe("BÁO. |Tóm |tắt.");
  });

  it("model chỉ gửi khoảng trắng rồi thôi thì không báo: không có câu trả lời nào để báo", async () => {
    expect(await shown(["\n\n"])).not.toContain("BÁO");
  });
});
