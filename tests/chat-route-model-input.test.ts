import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { chats, messages as dbMessages, userSettings } from "@/db/schema";
import { eq, sql as drizzleSql } from "drizzle-orm";
import { BASE_SYSTEM_PROMPT } from "@/lib/system-prompt";
import type { ModelMessage, UIMessage } from "ai";

/**
 * Route CÓ THẬT SỰ cắt lịch sử trước khi gửi lên model không — và có giữ
 * nguyên bản đầy đủ cho màn hình người dùng không.
 *
 * `history-window.test.ts` đã chứng minh hàm cắt chạy đúng. Nó KHÔNG chứng
 * minh route gọi tới hàm đó, và cũng không chặn được lỗi ngược lại: ai đó đưa
 * luôn mảng đã cắt vào `originalMessages` cho gọn. Lỗi đó không làm đỏ bài test
 * nào, không sai kiểu, và triệu chứng của nó là tin nhắn cũ biến mất khỏi giao
 * diện giữa lúc đang trò chuyện — rất xa chỗ gây ra.
 */

let currentUserId = "";

/** Nội dung giả của các object trên Storage, khoá theo đường dẫn. */
const storageFiles = new Map<string, Buffer>();

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: currentUserId } }, error: null }),
    },
    storage: {
      from: () => ({
        download: async (path: string) => {
          const buf = storageFiles.get(path);
          if (!buf) return { data: null, error: new Error("not found") };
          return { data: new Blob([new Uint8Array(buf)]), error: null };
        },
      }),
    },
  }),
}));

/** Những gì route đưa cho AI SDK, bắt lại tại ranh giới. */
const captured: {
  modelMessages: ModelMessage[] | null;
  originalMessages: UIMessage[] | undefined;
  system: string | undefined;
} = { modelMessages: null, originalMessages: undefined, system: undefined };

/**
 * Giả lập ĐÚNG hai hàm chạm mạng, giữ nguyên phần còn lại của `ai` qua
 * `importOriginal` — `convertToModelMessages` và `isFileUIPart` phải là hàng
 * thật, vì chính kết quả của chúng là thứ bài test này đọc.
 */
vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>();
  return {
    ...actual,
    streamText: (options: { messages: ModelMessage[]; system?: string }) => {
      captured.modelMessages = options.messages;
      captured.system = options.system;
      return {
        consumeStream: () => {},
        toUIMessageStream: (streamOptions: { originalMessages?: UIMessage[] }) => {
          captured.originalMessages = streamOptions.originalMessages;
          return new ReadableStream({ start: (controller) => controller.close() });
        },
      };
    },
    createUIMessageStreamResponse: () => new Response("ok"),
  };
});

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";

/** Data URL base64 có đúng `bytes` byte gốc — xem history-window.test.ts. */
function dataUrl(bytes: number): string {
  return `data:image/png;base64,${"A".repeat((bytes * 4) / 3)}`;
}

function countFileParts(messages: ModelMessage[]): number {
  return messages.reduce((total, message) => {
    if (!Array.isArray(message.content)) return total;
    return total + message.content.filter((part) => part.type === "file").length;
  }, 0);
}

async function seedChat(userId: string) {
  const [chat] = await testDb
    .insert(chats)
    .values({ userId, title: "Đoạn chat thử" })
    .returning();
  return chat.id;
}

async function postChat(chatId: string, messages: unknown[]) {
  const { POST } = await import("@/app/api/chat/route");
  return POST(
    new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages, chatId }),
    })
  );
}

beforeAll(async () => {
  await ensureTestSchema();
});
beforeEach(async () => {
  await resetTables();
  captured.modelMessages = null;
  captured.originalMessages = undefined;
  captured.system = undefined;
  storageFiles.clear();
});
afterAll(async () => {
  await closeTestDb();
});

describe("POST /api/chat — cửa sổ lịch sử", () => {
  it("bỏ ảnh cũ vượt trần trước khi gửi lên model, nhưng KHÔNG bỏ ảnh vừa gửi", async () => {
    const chatId = await seedChat(USER_A);
    currentUserId = USER_A;

    // 5MB — một mình đã vượt trần 4MB của lịch sử, nên phải bị bỏ.
    const messages = [
      {
        id: "u0",
        role: "user",
        parts: [
          { type: "text", text: "ảnh này là gì" },
          { type: "file", mediaType: "image/png", url: dataUrl(5 * 1024 * 1024) },
        ],
      },
      { id: "a0", role: "assistant", parts: [{ type: "text", text: "một con mèo" }] },
      {
        id: "u1",
        role: "user",
        parts: [
          { type: "text", text: "còn ảnh này" },
          { type: "file", mediaType: "image/png", url: dataUrl(1024) },
        ],
      },
    ];

    const res = await postChat(chatId, messages);
    expect(res.status).toBe(200);

    // Đúng MỘT tệp đi lên model: của lượt vừa gửi. Ảnh 5MB của lượt cũ đã rụng.
    expect(countFileParts(captured.modelMessages!)).toBe(1);
  });

  /**
   * Nửa còn lại, và là nửa dễ hỏng hơn: bản gửi cho model bị cắt, bản gửi về
   * client thì KHÔNG. Hai đường phải tách nhau.
   */
  it("client vẫn nhận đủ toàn bộ lịch sử, không phải bản đã cắt", async () => {
    const chatId = await seedChat(USER_A);
    currentUserId = USER_A;

    // Dài hơn hẳn trần 30 tin nhắn, để bản cắt và bản đầy đủ chắc chắn khác nhau.
    const messages = Array.from({ length: 60 }, (_, i) => ({
      id: `m${i}`,
      role: i % 2 === 0 ? "user" : "assistant",
      parts: [{ type: "text", text: `tin nhắn ${i}` }],
    }));

    const res = await postChat(chatId, messages);
    expect(res.status).toBe(200);

    expect(captured.modelMessages!.length).toBeLessThanOrEqual(30);
    expect(captured.originalMessages).toHaveLength(60);
  });
});

describe("POST /api/chat — lời dặn riêng", () => {
  const sampleMessages = [
    { id: "u1", role: "user", parts: [{ type: "text", text: "Xin chào" }] },
  ];

  it("chưa đặt lời dặn thì system prompt đúng bằng bản gốc", async () => {
    const chatId = await seedChat(USER_A);
    currentUserId = USER_A;

    await postChat(chatId, sampleMessages);

    expect(captured.system).toBe(BASE_SYSTEM_PROMPT);
  });

  /**
   * `user_settings` là bảng RIÊNG, nối vào bằng LEFT JOIN trong chính truy vấn
   * kiểm quyền sở hữu. Bài test này là thứ duy nhất chứng minh mối nối đó tồn
   * tại — một lỗi ở điều kiện JOIN sẽ không sai kiểu và không làm đỏ gì khác,
   * nó chỉ lặng lẽ khiến lời dặn của mọi người không bao giờ có tác dụng.
   */
  it("đã đặt lời dặn thì nó tới được model, sau prompt gốc", async () => {
    const chatId = await seedChat(USER_A);
    currentUserId = USER_A;
    await testDb
      .insert(userSettings)
      .values({ userId: USER_A, customInstructions: "Luôn trả lời bằng tiếng Anh." });

    await postChat(chatId, sampleMessages);

    expect(captured.system).toContain(BASE_SYSTEM_PROMPT);
    expect(captured.system).toContain("Luôn trả lời bằng tiếng Anh.");
    expect(captured.system!.trimEnd().endsWith("Luôn trả lời bằng tiếng Anh.")).toBe(true);
  });

  /**
   * LEFT JOIN nối user_settings theo `chats.user_id`. Viết nhầm điều kiện đó
   * thành một phép nối rộng hơn sẽ khiến lời dặn của người này rò sang cuộc trò
   * chuyện của người kia — im lặng, và không ai phát hiện ra.
   */
  it("lời dặn của người khác KHÔNG rò sang", async () => {
    const chatId = await seedChat(USER_A);
    currentUserId = USER_A;
    await testDb
      .insert(userSettings)
      .values({ userId: USER_B, customInstructions: "BÍ MẬT CỦA NGƯỜI KHÁC" });

    await postChat(chatId, sampleMessages);

    expect(captured.system).toBe(BASE_SYSTEM_PROMPT);
    expect(captured.system).not.toContain("BÍ MẬT");
  });
});

describe("POST /api/chat — đính kèm trên Storage", () => {
  const CHAT_UUID = "77777777-7777-7777-7777-777777777777";
  const OBJ = "88888888-8888-8888-8888-888888888888.png";
  const PNG = Buffer.from("gia-lam-anh-png");

  /** Gieo một object vào bảng storage.objects tối giản của test. */
  async function seedObject(path: string, size: number) {
    await testDb.execute(
      sqlRaw(path, size)
    );
    storageFiles.set(path, PNG);
  }

  function sqlRaw(path: string, size: number) {
    return drizzleSql`insert into storage.objects (bucket_id, name, metadata)
      values ('attachments', ${path}, ${JSON.stringify({ size })}::jsonb)`;
  }

  function messageWithHref(href: string) {
    return [
      {
        id: "u-store",
        role: "user",
        parts: [
          { type: "text", text: "ảnh này là gì" },
          { type: "file", mediaType: "image/png", filename: "a.png", url: href },
        ],
      },
    ];
  }

  /**
   * Đường đi đầy đủ của bước 7: client gửi lên một ĐỊA CHỈ, database phải lưu
   * một ĐƯỜNG DẪN kèm dung lượng thật.
   *
   * `bytes` lấy từ metadata của object chứ không từ thứ client gửi — cả trần
   * 15MB lẫn cửa sổ lịch sử đều cộng dồn con số đó.
   */
  it("lưu đính kèm dạng Storage với path và bytes đọc từ metadata", async () => {
    const chatId = await seedChat(USER_A);
    currentUserId = USER_A;
    const path = `${USER_A}/${CHAT_UUID}/${OBJ}`;
    await seedObject(path, 4242);

    const res = await postChat(chatId, messageWithHref(`/api/attachments/${path}`));
    expect(res.status).toBe(200);

    const [row] = await testDb
      .select({ attachments: dbMessages.attachments })
      .from(dbMessages)
      .where(eq(dbMessages.id, "u-store"));

    expect(row.attachments).toEqual([
      { mediaType: "image/png", filename: "a.png", path, bytes: 4242 },
    ]);
  });

  /**
   * Model phải nhận BYTES, không phải địa chỉ. Gemini không đi theo
   * `/api/attachments/...` — đó là đường dẫn tương đối của app, và kể cả tuyệt
   * đối thì cũng không mang theo phiên đăng nhập để qua policy.
   *
   * Thiếu bài test này, hỏng sẽ hiện ra dưới dạng "model trả lời bịa về tấm
   * ảnh" — thứ không có gì tự động bắt được.
   */
  it("model nhận được bytes đã nạp sẵn, không phải địa chỉ /api/attachments", async () => {
    const chatId = await seedChat(USER_A);
    currentUserId = USER_A;
    const path = `${USER_A}/${CHAT_UUID}/${OBJ}`;
    await seedObject(path, 15);

    await postChat(chatId, messageWithHref(`/api/attachments/${path}`));

    const serialized = JSON.stringify(captured.modelMessages);
    expect(serialized).not.toContain("/api/attachments");
    expect(serialized).toContain(PNG.toString("base64"));
  });


  /**
   * TỆP KHÔNG PHẢI ẢNH cũng phải tới được model.
   *
   * Gemini đọc PDF được. Nhưng đường nạp bytes dùng chung một hàm với hai bộ
   * XUẤT tài liệu, và ở đó "dùng được" nghĩa là "nhúng vào Word/PDF được" —
   * PDF thì không. Hệ quả: tệp bị lặng lẽ loại khỏi phần gửi lên model, người
   * dùng đính một file PDF rồi hỏi "tóm tắt giúp" và nhận về một câu trả lời
   * không hề nhắc tới file.
   *
   * Người dùng thật tìm ra lỗi này bằng cách gửi một file PDF kèm một tấm ảnh:
   * ảnh được mô tả, file thì như không tồn tại.
   */
  it("tệp PDF trên Storage cũng tới được model, không chỉ ảnh", async () => {
    const chatId = await seedChat(USER_A);
    currentUserId = USER_A;
    const path = `${USER_A}/${CHAT_UUID}/99999999-9999-9999-9999-999999999999.pdf`;
    await testDb.execute(
      drizzleSql`insert into storage.objects (bucket_id, name, metadata)
        values ('attachments', ${path}, ${JSON.stringify({ size: 8 })}::jsonb)`
    );
    storageFiles.set(path, Buffer.from("%PDF-1.4"));

    await postChat(chatId, [
      {
        id: "u-pdf",
        role: "user",
        parts: [
          { type: "text", text: "tóm tắt file này" },
          {
            type: "file",
            mediaType: "application/pdf",
            filename: "bao-cao.pdf",
            url: `/api/attachments/${path}`,
          },
        ],
      },
    ]);

    const serialized = JSON.stringify(captured.modelMessages);
    expect(serialized).toContain(Buffer.from("%PDF-1.4").toString("base64"));
  });


  /**
   * Cửa sổ lịch sử phải BỎ tệp cũ khi vượt trần — kiểm ở tầng route, vì lỗi đã
   * xảy ra nằm đúng ở mối nối: `applyHistoryWindow` đúng, `storedObjectSizes`
   * đúng, nhưng route không truyền dung lượng sang nên cửa sổ tính mỗi tệp
   * bằng độ dài địa chỉ (~99 byte) và không bỏ gì cả.
   *
   * Biểu hiện với người dùng: đính tệp mới, hỏi "tóm tắt file này", model trả
   * lời về một tệp cũ hoàn toàn khác.
   */
  it("tệp cũ vượt trần bị bỏ, chỉ tệp vừa gửi tới được model", async () => {
    const chatId = await seedChat(USER_A);
    currentUserId = USER_A;

    const oldPath = `${USER_A}/${CHAT_UUID}/aaaaaaaa-0000-4000-8000-000000000001.pdf`;
    const newPath = `${USER_A}/${CHAT_UUID}/aaaaaaaa-0000-4000-8000-000000000002.pdf`;

    // Tệp cũ 4,5MB — một mình đã vượt trần lịch sử 4MB, nên nó phải rụng. Tệp
    // mới thì nhỏ và được miễn trừ vì là lượt vừa gửi.
    for (const [path, size, body] of [
      [oldPath, 4_500_000, "PDF-CU"],
      [newPath, 20, "PDF-MOI"],
    ] as const) {
      await testDb.execute(
        drizzleSql`insert into storage.objects (bucket_id, name, metadata)
          values ('attachments', ${path}, ${JSON.stringify({ size })}::jsonb)`
      );
      storageFiles.set(path, Buffer.from(body));
    }

    const filePart = (path: string, name: string) => ({
      type: "file",
      mediaType: "application/pdf",
      filename: name,
      url: `/api/attachments/${path}`,
    });

    await postChat(chatId, [
      { id: "u-old", role: "user", parts: [{ type: "text", text: "tệp cũ" }, filePart(oldPath, "cu.pdf")] },
      { id: "a-old", role: "assistant", parts: [{ type: "text", text: "ok" }] },
      { id: "u-new", role: "user", parts: [{ type: "text", text: "tệp mới" }, filePart(newPath, "moi.pdf")] },
    ]);

    const serialized = JSON.stringify(captured.modelMessages);
    expect(serialized).toContain(Buffer.from("PDF-MOI").toString("base64"));
    expect(serialized).not.toContain(Buffer.from("PDF-CU").toString("base64"));
  });


  /**
   * Một tệp Word có thể KHÔNG CÓ CHỮ NÀO — chỉ toàn ảnh dán vào, kiểu bản scan.
   * Người dùng thật gặp đúng ca đó: tệp 843 KB, năm tấm JPEG, không một ký tự.
   * Model nhận được chuỗi "[ảnh][ảnh][ảnh][ảnh][ảnh]" và trả lời "bạn chưa đính
   * kèm tệp Word nào".
   *
   * Ảnh bên trong phải đi lên model — Gemini đọc ảnh được, và đó là cách duy
   * nhất để nó đọc được loại tài liệu này.
   */
  it("Word toàn ảnh: ảnh bên trong tới được model", async () => {
    const chatId = await seedChat(USER_A);
    currentUserId = USER_A;

    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", "<w:document><w:body><w:p/></w:body></w:document>");
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    zip.folder("word/media")!.file("image1.jpeg", jpeg);
    const docx = Buffer.from(await zip.generateAsync({ type: "nodebuffer" }));

    const path = `${USER_A}/${CHAT_UUID}/bbbbbbbb-0000-4000-8000-000000000001.docx`;
    await testDb.execute(
      drizzleSql`insert into storage.objects (bucket_id, name, metadata)
        values ('attachments', ${path}, ${JSON.stringify({ size: docx.length })}::jsonb)`
    );
    storageFiles.set(path, docx);

    await postChat(chatId, [
      {
        id: "u-docx-img",
        role: "user",
        parts: [
          { type: "text", text: "phân tích file word này" },
          {
            type: "file",
            mediaType:
              "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            filename: "scan.docx",
            url: `/api/attachments/${path}`,
          },
        ],
      },
    ]);

    const serialized = JSON.stringify(captured.modelMessages);
    expect(serialized).toContain(jpeg.toString("base64"));
    // KHÔNG gửi phần chữ rỗng: một chuỗi toàn dấu [ảnh] chính là thứ khiến
    // model kết luận rằng chẳng có tệp nào cả.
    expect(serialized).not.toContain(Buffer.from("[ảnh]", "utf8").toString("base64"));
  });

  /**
   * Đường dẫn của NGƯỜI KHÁC phải rụng hoàn toàn: không vào database, không lên
   * model. Policy của Storage đã chặn việc ĐỌC, nhưng cột `attachments` thì
   * Drizzle ghi bằng vai `postgres` (BYPASSRLS) — không có phép kiểm nào ở tầng
   * app thì một request tự ghép tay ghi được đường dẫn của người khác vào tin
   * nhắn của mình.
   *
   * LƯU Ý CHO NGƯỜI SỬA SAU: route có HAI phép kiểm quyền sở hữu — một ở bước
   * sanitize, một trong `getMessageAttachments` — và MỖI CÁI TỰ NÓ ĐỦ. Đã đo:
   * xoá riêng lẻ từng cái thì bài test này vẫn xanh; chỉ khi xoá cả hai nó mới
   * đỏ (và khi đó đường dẫn người khác thật sự được ghi xuống).
   *
   * Nghĩa là đừng dùng "suite vẫn xanh" làm bằng chứng rằng một trong hai là
   * thừa. Chúng là dự phòng chiều sâu, cố ý chồng nhau.
   */
  it("đường dẫn của người khác không được lưu và không lên model", async () => {
    const chatId = await seedChat(USER_A);
    currentUserId = USER_A;
    const foreign = `${USER_B}/${CHAT_UUID}/${OBJ}`;
    await seedObject(foreign, 999);

    const res = await postChat(chatId, messageWithHref(`/api/attachments/${foreign}`));
    expect(res.status).toBe(200);

    const [row] = await testDb
      .select({ attachments: dbMessages.attachments })
      .from(dbMessages)
      .where(eq(dbMessages.id, "u-store"));

    expect(row.attachments).toBeNull();
    expect(JSON.stringify(captured.modelMessages)).not.toContain(OBJ);
  });
});
