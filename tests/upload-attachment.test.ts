import { beforeEach, describe, expect, it, vi } from "vitest";
import { pathFromAttachmentHref } from "@/lib/attachment-source";

/**
 * Nạp tệp lên Storage từ phía trình duyệt.
 *
 * Ranh giới giả lập là Supabase (Auth + Storage). Phần dựng đường dẫn, kiểm
 * kiểu tệp và ghép địa chỉ trả về thì chạy thật.
 */

const uploads: { path: string; contentType?: string; fileName: string }[] = [];
let userId: string | null = "11111111-1111-1111-1111-111111111111";
let uploadError: Error | null = null;

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      getUser: async () => ({
        data: { user: userId ? { id: userId } : null },
        error: userId ? null : new Error("no session"),
      }),
    },
    storage: {
      from: () => ({
        upload: async (path: string, file: File, opts?: { contentType?: string }) => {
          uploads.push({ path, contentType: opts?.contentType, fileName: file.name });
          if (uploadError) return { data: null, error: uploadError };
          return { data: { path }, error: null };
        },
      }),
    },
  }),
}));

const CHAT = "33333333-3333-3333-3333-333333333333";

function png(name = "anh.png") {
  return new File([new Uint8Array([1, 2, 3])], name, { type: "image/png" });
}

async function lib() {
  return import("@/lib/upload-attachment");
}

beforeEach(() => {
  uploads.length = 0;
  userId = "11111111-1111-1111-1111-111111111111";
  uploadError = null;
});

describe("uploadAttachments", () => {
  it("nạp lên đúng thư mục của người dùng, trong đoạn chat hiện tại", async () => {
    const { uploadAttachments } = await lib();
    await uploadAttachments([png()], CHAT);

    expect(uploads).toHaveLength(1);
    expect(uploads[0].path.startsWith(`${userId}/${CHAT}/`)).toBe(true);
    expect(uploads[0].contentType).toBe("image/png");
  });

  /**
   * Địa chỉ trả về phải đi ngược lại được thành đúng đường dẫn vừa nạp — server
   * sẽ làm chính phép nghịch đó để biết ghi gì vào database. Lệch nhau là ảnh
   * lưu xong nhưng trỏ vào hư không.
   */
  it("trả về địa chỉ đi ngược lại được thành đúng đường dẫn đã nạp", async () => {
    const { uploadAttachments } = await lib();
    const parts = await uploadAttachments([png()], CHAT);

    expect(parts).toHaveLength(1);
    expect(parts[0].type).toBe("file");
    expect(parts[0].mediaType).toBe("image/png");
    expect(parts[0].filename).toBe("anh.png");
    expect(pathFromAttachmentHref(parts[0].url)).toBe(uploads[0].path);
  });

  /**
   * TÊN GỐC không được đi vào đường dẫn: nó do người dùng đặt và chứa được
   * `../`, dấu cách, ký tự Unicode. Nó vẫn phải được GIỮ để hiện ra và để đặt
   * tên lúc tải xuống — chỉ là ở trường `filename`, không phải trong đường dẫn.
   */
  it("tên tệp lạ không lọt vào đường dẫn nhưng vẫn được giữ để hiển thị", async () => {
    const { uploadAttachments } = await lib();
    const parts = await uploadAttachments([png("../../hô hấp ký.png")], CHAT);

    expect(uploads[0].path).not.toContain("..");
    expect(uploads[0].path).not.toContain(" ");
    expect(parts[0].filename).toBe("../../hô hấp ký.png");
  });

  it("mỗi tệp một đường dẫn riêng, kể cả khi trùng tên", async () => {
    const { uploadAttachments } = await lib();
    await uploadAttachments([png(), png()], CHAT);

    expect(new Set(uploads.map((u) => u.path)).size).toBe(2);
  });

  it("kiểu tệp chưa được duyệt thì ném lỗi và KHÔNG nạp gì", async () => {
    const { uploadAttachments } = await lib();
    const exe = new File([new Uint8Array([1])], "a.exe", { type: "application/x-msdownload" });

    await expect(uploadAttachments([exe], CHAT)).rejects.toThrow();
    expect(uploads).toHaveLength(0);
  });

  it("chưa đăng nhập thì ném lỗi và KHÔNG nạp gì", async () => {
    const { uploadAttachments } = await lib();
    userId = null;

    await expect(uploadAttachments([png()], CHAT)).rejects.toThrow();
    expect(uploads).toHaveLength(0);
  });

  /**
   * Nạp hỏng phải ném lỗi chứ KHÔNG được trả về một part trỏ tới tệp không tồn
   * tại — nếu không, tin nhắn vẫn gửi đi và ảnh vỡ vĩnh viễn trong lịch sử.
   */
  it("nạp hỏng thì ném lỗi, không trả về part rỗng", async () => {
    const { uploadAttachments } = await lib();
    uploadError = new Error("storage down");

    await expect(uploadAttachments([png()], CHAT)).rejects.toThrow(/Không tải lên được/);
  });

  it("bị policy từ chối thì báo hết mức 50 MB, không báo lỗi chung chung", async () => {
    const { uploadAttachments, UploadQuotaError } = await lib();
    uploadError = new Error("new row violates row-level security policy");

    await expect(uploadAttachments([png()], CHAT)).rejects.toBeInstanceOf(UploadQuotaError);
    await expect(uploadAttachments([png()], CHAT)).rejects.toThrow(/50 MB trong 24 giờ/);
  });
});
