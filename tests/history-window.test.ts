import { describe, it, expect } from "vitest";
import type { UIMessage } from "ai";
import { applyHistoryWindow } from "@/lib/history-window";

/**
 * Dựng một data URL base64 có ĐÚNG `bytes` byte gốc.
 *
 * Base64 mã hoá 3 byte thành 4 ký tự, nên độ dài chuỗi phải là bytes * 4/3 —
 * cùng công thức mà `attachmentUrlBytes` dùng để suy ngược. Viết ra ở đây thay
 * vì lấy một chuỗi bừa, để con số trong test là con số thật chứ không phải xấp
 * xỉ, và một thay đổi ở công thức kia sẽ làm test này gãy chứ không trôi qua.
 */
function dataUrl(bytes: number): string {
  return `data:image/png;base64,${"A".repeat((bytes * 4) / 3)}`;
}

function userText(id: string, text: string): UIMessage {
  return { id, role: "user", parts: [{ type: "text", text }] };
}

function assistantText(id: string, text: string): UIMessage {
  return { id, role: "assistant", parts: [{ type: "text", text }] };
}

function userWithImage(id: string, text: string, bytes: number): UIMessage {
  return {
    id,
    role: "user",
    parts: [
      { type: "text", text },
      { type: "file", mediaType: "image/png", filename: `${id}.png`, url: dataUrl(bytes) },
    ],
  };
}

/** Một cuộc trò chuyện xen kẽ user/assistant dài `turns` lượt. */
function conversation(turns: number): UIMessage[] {
  const messages: UIMessage[] = [];
  for (let i = 0; i < turns; i++) {
    messages.push(userText(`u${i}`, `câu hỏi ${i}`));
    messages.push(assistantText(`a${i}`, `trả lời ${i}`));
  }
  return messages;
}

function fileCount(message: UIMessage): number {
  return message.parts.filter((part) => part.type === "file").length;
}

function textOf(message: UIMessage): string {
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join(" ");
}

describe("applyHistoryWindow — cắt theo số tin nhắn", () => {
  it("cuộc trò chuyện ngắn hơn cửa sổ thì không đụng tới", () => {
    const messages = conversation(3);
    expect(applyHistoryWindow(messages, { maxMessages: 30 })).toEqual(messages);
  });

  it("chỉ giữ lại phần đuôi khi vượt cửa sổ", () => {
    const messages = conversation(20); // 40 tin nhắn
    const windowed = applyHistoryWindow(messages, { maxMessages: 10 });

    expect(windowed.length).toBeLessThanOrEqual(10);
    // Tin nhắn cuối LUÔN phải còn — đó là câu vừa gửi đi.
    expect(windowed[windowed.length - 1].id).toBe("a19");
  });

  /**
   * Gemini từ chối một lịch sử mở đầu bằng lượt của model ("First content
   * should be with role 'user'"). Cắt đúng con số sẽ rơi vào giữa một lượt
   * khoảng một nửa số lần, nên cửa sổ phải tự lùi tới tin nhắn user gần nhất.
   */
  it("cửa sổ luôn bắt đầu bằng một tin nhắn của người dùng", () => {
    for (const maxMessages of [4, 5, 6, 7, 8, 9]) {
      const windowed = applyHistoryWindow(conversation(20), { maxMessages });
      expect(windowed[0].role).toBe("user");
      expect(windowed.length).toBeLessThanOrEqual(maxMessages);
    }
  });
});

describe("applyHistoryWindow — trần dung lượng đính kèm", () => {
  it("giữ ảnh khi tổng còn nằm dưới trần", () => {
    const messages = [
      userWithImage("u0", "ảnh này là gì", 300),
      assistantText("a0", "một con mèo"),
      userText("u1", "còn con nào nữa không"),
    ];
    const windowed = applyHistoryWindow(messages, { maxAttachmentBytes: 1000 });

    expect(fileCount(windowed[0])).toBe(1);
    expect(windowed).toEqual(messages);
  });

  /**
   * Đây là lý do tồn tại của cả tệp này: ảnh cũ vẫn được gửi lại ở MỌI lượt
   * chat, nên một cuộc trò chuyện có vài ảnh sẽ đẩy TPM lên trần trong khi
   * người dùng chỉ đang hỏi những câu chữ.
   */
  it("bỏ ảnh cũ khi tổng vượt trần, tính từ mới về cũ", () => {
    const messages = [
      userWithImage("u0", "ảnh đầu", 600),
      assistantText("a0", "trả lời 0"),
      userWithImage("u1", "ảnh giữa", 600),
      assistantText("a1", "trả lời 1"),
      userWithImage("u2", "ảnh gần đây", 600),
      assistantText("a2", "trả lời 2"),
      userWithImage("u3", "ảnh mới", 600),
    ];
    // Trần tệp cũ chỉ đủ cho MỘT ảnh. Ảnh vừa gửi và ảnh ngay trước nó không tính vào đó.
    const windowed = applyHistoryWindow(messages, { maxAttachmentBytes: 600 });

    expect(fileCount(windowed[6])).toBe(1); // mới nhất — giữ
    expect(fileCount(windowed[4])).toBe(1); // tin gần nhất có tệp — giữ
    expect(fileCount(windowed[2])).toBe(1); // vừa đủ trần — giữ
    expect(fileCount(windowed[0])).toBe(0); // cũ nhất — bỏ
  });

  /**
   * Tin nhắn VỪA GỬI đã qua trần 15MB/tin nhắn ở route rồi. Bỏ tệp của chính
   * lượt đang hỏi là phá đúng việc người dùng vừa yêu cầu — họ đính ảnh vào để
   * được trả lời về nó.
   */
  it("không bao giờ bỏ tệp của tin nhắn mới nhất, kể cả khi nó một mình vượt trần", () => {
    const messages = [
      userWithImage("u0", "ảnh cũ", 300),
      assistantText("a0", "trả lời"),
      userWithImage("u1", "ảnh vừa gửi", 9000),
    ];
    const windowed = applyHistoryWindow(messages, { maxAttachmentBytes: 1000, maxTotalBytes: 9200 });

    expect(fileCount(windowed[2])).toBe(1);
    // Tổng chỉ còn 200 byte — ảnh cũ 300 byte không vừa, phải đi.
    expect(fileCount(windowed[0])).toBe(0);
  });

  /**
   * Trần tệp cũ là của RIÊNG tệp cũ. Trước đây tệp của tin vừa gửi tiêu vào
   * chính trần đó, nên "gửi thêm một ảnh rồi hỏi tiếp về PDF lúc nãy" làm mất
   * PDF lúc nãy — đúng kiểu câu hỏi hay gặp nhất khi có tệp.
   */
  it("tệp của tin vừa gửi không tiêu vào trần của tệp cũ", () => {
    const messages = [
      userWithImage("u0", "pdf lúc nãy", 900),
      assistantText("a0", "trả lời"),
      userWithImage("u1", "so với ảnh này", 600),
    ];
    const windowed = applyHistoryWindow(messages, { maxAttachmentBytes: 1000, maxTotalBytes: 15_000 });

    expect(fileCount(windowed[2])).toBe(1);
    expect(fileCount(windowed[0])).toBe(1);
  });

  /**
   * Trần 4MB từng áp cho cả tin vừa xong: gửi 15MB tệp, hỏi được một câu, câu thứ
   * hai model mất hết tệp dù màn hình vẫn hiện chúng.
   */
  it("hỏi tiếp không kèm tệp: tin gần nhất có tệp giữ đủ tệp, dù vượt trần tệp cũ", () => {
    const messages = [
      userWithImage("u0", "ảnh nhẹ lúc đầu", 900),
      assistantText("a0", "trả lời 0"),
      userWithImage("u1", "pdf nặng", 4500),
      assistantText("a1", "trả lời 1"),
      userText("u2", "trang 3 nói gì"),
      assistantText("a2", "trả lời 2"),
      userText("u3", "còn trang 4"),
    ];
    const windowed = applyHistoryWindow(messages, { maxAttachmentBytes: 1000, maxTotalBytes: 15_000 });

    expect(fileCount(windowed[2])).toBe(1);
    // Tệp nặng không tiêu vào trần của các tin cũ hơn nó.
    expect(fileCount(windowed[0])).toBe(1);
  });

  it("gửi thêm tệp mới: tin có tệp ngay trước vẫn đủ tệp khi cả hai vừa trần một lượt", () => {
    const messages = [
      userWithImage("u0", "pdf nặng", 4500),
      assistantText("a0", "trả lời"),
      userWithImage("u1", "so với ảnh này", 10_500),
    ];
    const limits = { maxAttachmentBytes: 1000, maxTotalBytes: 15_000 };
    expect(fileCount(applyHistoryWindow(messages, limits)[0])).toBe(1);

    messages[2] = userWithImage("u1", "so với ảnh này", 10_503);
    expect(fileCount(applyHistoryWindow(messages, limits)[0])).toBe(0);
  });

  it("tin có tệp gần nhất chiếm gần hết trần một lượt thì các tin cũ hơn chỉ còn phần thừa", () => {
    const messages = [
      userWithImage("u0", "ảnh cũ", 900),
      assistantText("a0", "trả lời 0"),
      userWithImage("u1", "pdf nặng", 14_400),
      assistantText("a1", "trả lời 1"),
      userText("u2", "hỏi tiếp"),
    ];
    const windowed = applyHistoryWindow(messages, { maxAttachmentBytes: 1000, maxTotalBytes: 15_000 });

    expect(fileCount(windowed[2])).toBe(1);
    expect(fileCount(windowed[0])).toBe(0);
  });

  it("tin gần nhất có tệp không vừa thì các tin cũ hơn cũng bỏ, dù nhẹ", () => {
    const messages = [
      userWithImage("u0", "ảnh nhẹ", 300),
      assistantText("a0", "trả lời 0"),
      userWithImage("u1", "pdf nặng", 9000),
      assistantText("a1", "trả lời 1"),
      userWithImage("u2", "tệp mới", 9000),
    ];
    const windowed = applyHistoryWindow(messages, { maxAttachmentBytes: 1000, maxTotalBytes: 15_000 });

    expect(windowed.map(fileCount)).toEqual([0, 0, 0, 0, 1]);
  });

  it("tổng cũ + mới không vượt trần một lượt, kể cả khi trần tệp cũ còn chỗ", () => {
    const messages = [
      userWithImage("u0", "ảnh cũ nặng", 900),
      assistantText("a0", "trả lời 0"),
      userWithImage("u1", "ảnh cũ nhẹ", 400),
      assistantText("a1", "trả lời 1"),
      userWithImage("u2", "ảnh vừa gửi", 14_000),
    ];
    // Còn 500 byte dưới trần tổng: ảnh 400 byte vừa, ảnh 900 byte thì không.
    const windowed = applyHistoryWindow(messages, { maxAttachmentBytes: 1000, maxTotalBytes: 14_500 });

    expect(fileCount(windowed[4])).toBe(1);
    expect(fileCount(windowed[2])).toBe(1);
    expect(fileCount(windowed[0])).toBe(0);
  });

  it("mặc định: tin gần nhất có tệp giữ tới 15MB, các tin cũ hơn có 4MB riêng", () => {
    const MB = 1024 * 1024;
    const counts = (older: number, recent: number) =>
      applyHistoryWindow([
        userWithImage("u0", "tệp cũ", older * MB),
        assistantText("a0", "trả lời 0"),
        userWithImage("u1", "tệp gần nhất", recent * MB),
        assistantText("a1", "trả lời 1"),
        userText("u2", "hỏi tiếp"),
      ])
        .map(fileCount)
        .filter((_, i) => i % 2 === 0);

    expect(counts(3.75, 11.25)).toEqual([1, 1, 0]);
    expect(counts(3.75, 12)).toEqual([0, 1, 0]);
    expect(counts(4.5, 4.5)).toEqual([0, 1, 0]);
    expect(counts(3, 15.75)).toEqual([0, 0, 0]);
  });

  /**
   * Bỏ tệp mà không nói gì thì model thấy một câu hỏi trống nghĩa ("cái này là
   * gì?") và sẽ bịa ra thứ nó chưa từng thấy. Một dòng ghi chú rẻ hơn nhiều so
   * với một câu trả lời tự tin và sai.
   */
  it("để lại ghi chú thay cho tệp đã bỏ, không để tin nhắn rỗng", () => {
    const messages = [
      { id: "u0", role: "user", parts: [{ type: "file", mediaType: "image/png", url: dataUrl(9000) }] },
      assistantText("a0", "trả lời"),
      userText("u1", "câu hỏi mới"),
    ] as UIMessage[];
    const windowed = applyHistoryWindow(messages, { maxTotalBytes: 100 });

    expect(fileCount(windowed[0])).toBe(0);
    expect(windowed[0].parts.length).toBeGreaterThan(0);
    expect(textOf(windowed[0])).toContain("lược bỏ");
  });
});

describe("applyHistoryWindow — không đụng vào dữ liệu gọi tới", () => {
  /**
   * Mảng truyền vào cũng chính là mảng route trả về client qua
   * `originalMessages`. Sửa tại chỗ ở đây nghĩa là tin nhắn biến mất khỏi màn
   * hình người dùng — một lỗi sẽ hiện ra rất xa chỗ gây ra nó.
   */
  it("không sửa mảng gốc", () => {
    const messages = [
      userWithImage("u0", "ảnh cũ", 9000),
      assistantText("a0", "trả lời"),
      userText("u1", "câu mới"),
    ];
    const snapshot = structuredClone(messages);

    applyHistoryWindow(messages, { maxMessages: 2, maxAttachmentBytes: 100 });

    expect(messages).toEqual(snapshot);
  });
});

describe("applyHistoryWindow — đính kèm trên Storage", () => {
  const USER = "11111111-1111-1111-1111-111111111111";
  const CHAT = "33333333-3333-3333-3333-333333333333";
  const pathFor = (n: number) =>
    `${USER}/${CHAT}/4444444${n}-4444-4444-4444-444444444444.png`;

  function storedImage(id: string, path: string): UIMessage {
    return {
      id,
      role: "user",
      parts: [
        { type: "text", text: "ảnh" },
        { type: "file", mediaType: "image/png", url: `/api/attachments/${path}` },
      ],
    };
  }

  /**
   * ĐÂY LÀ LỖI ĐÃ XẢY RA THẬT, và nó im lặng hoàn toàn.
   *
   * Sau khi đính kèm chuyển sang Storage, `part.url` không còn là data URL nữa
   * mà là `/api/attachments/...`. `attachmentUrlBytes` suy dung lượng bằng cách
   * cắt chuỗi sau dấu phẩy của data URL — với một địa chỉ không có dấu phẩy,
   * nó trả về ĐỘ DÀI CỦA CHÍNH ĐỊA CHỈ, khoảng 99 byte, cho cả một tệp 3MB.
   *
   * Hậu quả: trần 4MB không bao giờ chạm tới, KHÔNG ảnh nào bị bỏ, và mọi tệp
   * trong cuộc trò chuyện được gửi lên model ở MỌI lượt — đúng thứ tệp này sinh
   * ra để chặn. Biểu hiện với người dùng: đính một tệp mới rồi hỏi "tóm tắt file
   * này", model trả lời về một tệp cũ hoàn toàn khác.
   */
  it("dùng dung lượng THẬT của object, không suy từ địa chỉ", () => {
    const messages = [
      storedImage("u0", pathFor(0)),
      assistantText("a0", "xong"),
      storedImage("u1", pathFor(1)),
      assistantText("a1", "xong"),
      storedImage("u2", pathFor(2)),
      assistantText("a2", "xong"),
      userText("u3", "câu hỏi mới, không kèm gì"),
    ];

    const sizes = new Map([
      [pathFor(0), 3_000_000],
      [pathFor(1), 3_000_000],
      [pathFor(2), 3_000_000],
    ]);

    const windowed = applyHistoryWindow(messages, {
      maxAttachmentBytes: 4_000_000,
      attachmentSizes: sizes,
    });

    // Tệp gần nhất được giữ riêng. Hai tệp 3MB còn lại không thể cùng nằm dưới trần
    // 4MB — một cái phải rụng.
    expect(fileCount(windowed[4])).toBe(1);
    expect(fileCount(windowed[2])).toBe(1);
    expect(fileCount(windowed[0])).toBe(0);
  });

  /**
   * Không biết dung lượng thì coi như 0 — object không tồn tại trong
   * `storage.objects` thì nó cũng chẳng tải về được, nên nó không tiêu tốn gì.
   */
  it("thiếu dung lượng thì tính 0, không đoán bừa", () => {
    const messages = [
      storedImage("u0", pathFor(0)),
      assistantText("a0", "xong"),
      userText("u1", "câu mới"),
    ];

    const windowed = applyHistoryWindow(messages, {
      maxAttachmentBytes: 10,
      attachmentSizes: new Map(),
    });

    expect(fileCount(windowed[0])).toBe(1);
  });
});

describe("applyHistoryWindow — trần tổng số chữ", () => {
  it("bỏ các lượt cũ nhất, và vẫn mở đầu bằng tin của người dùng", () => {
    const messages = [
      userText("u0", "a".repeat(40)),
      assistantText("a0", "b".repeat(40)),
      userText("u1", "c".repeat(40)),
      assistantText("a1", "d".repeat(40)),
      userText("u2", "e".repeat(40)),
    ];
    const ids = (maxTextChars: number) => applyHistoryWindow(messages, { maxTextChars }).map((m) => m.id);

    expect(ids(200)).toEqual(["u0", "a0", "u1", "a1", "u2"]);
    expect(ids(199)).toEqual(["u1", "a1", "u2"]);
    // Trần rơi giữa một lượt: câu trả lời mồ côi phải bị bỏ theo câu hỏi của nó.
    expect(ids(90)).toEqual(["u2"]);
  });

  it("tin vừa gửi luôn được giữ, kể cả khi một mình nó vượt trần", () => {
    expect(applyHistoryWindow([userText("u0", "dài quá")], { maxTextChars: 1 })).toHaveLength(1);
  });

  it("mặc định chặn ba mươi tin ở mức tối đa", () => {
    const messages = Array.from({ length: 30 }, (_, i) => userText(`u${i}`, "x".repeat(20_000)));
    expect(applyHistoryWindow(messages)).toHaveLength(6);
  });
});
