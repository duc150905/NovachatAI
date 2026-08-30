import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ATTACHMENTS_BUCKET, isPathOwnedBy } from "@/lib/storage-paths";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Cấp quyền xem một tệp đính kèm nằm trong bucket riêng tư.
 *
 * VÌ SAO LÀ MỘT ROUTE, KHÔNG PHẢI SIGNED URL NHÚNG SẴN VÀO DỮ LIỆU: signed URL
 * có hạn dùng. Nhúng nó vào thứ gửi xuống trang nghĩa là một tab mở quá hạn sẽ
 * hiện toàn ảnh vỡ, và người dùng không có cách nào biết vì sao ngoài tải lại
 * trang. Kéo dài hạn không cứu được — chỉ dời cái hỏng ra xa, đổi lấy một URL
 * sống lâu lọt vào lịch sử duyệt web và log. Địa chỉ này thì ổn định; mỗi lượt
 * tải ảnh ký lại một URL mới.
 *
 * BA LỚP CHẶN, CỐ Ý CHỒNG NHAU:
 *
 *   1. Phải đăng nhập.
 *   2. `isPathOwnedBy` — đường dẫn phải nằm trong thư mục của chính người gọi.
 *   3. Policy `attachments_owner_select` trên `storage.objects` (xem
 *      docs/supabase-storage-setup.sql) — Supabase từ chối ký nếu người gọi
 *      không có quyền đọc object.
 *
 * Lớp 3 mới là lớp thi hành thật; lớp 2 là phòng vệ theo chiều sâu, và nó có
 * giá trị riêng: nó chặn TRƯỚC khi chạm mạng, nên một vòng lặp dò đường dẫn
 * không biến thành hàng nghìn lượt gọi Storage.
 *
 * Đây cũng chính là lớp đứng vào chỗ mà `isSafeAttachmentUrl` vừa rời đi. Trước
 * khi có Storage, server KHÔNG BAO GIỜ đi lấy một địa chỉ do client đưa; giờ nó
 * có, nên phép kiểm quyền sở hữu phải gánh vai trò chống SSRF.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path: segments } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return new Response("Unauthorized", { status: 401 });
  }

  // `segments` đã được Next giải mã phần trăm, nên ghép lại là ra đúng đường
  // dẫn thật trong bucket.
  const path = segments.join("/");

  // 404 chứ KHÔNG phải 403. 403 là một lời xác nhận rằng tệp đó có thật, và
  // biến route này thành công cụ dò xem ai có những tệp nào. Cùng lẽ với trang
  // /share trả 404 cho link đã xoá.
  if (!isPathOwnedBy(path, user.id)) {
    return new Response("Not found", { status: 404 });
  }

  /**
   * 60 giây: chỉ đủ để trình duyệt đi nốt lần chuyển hướng này.
   *
   * Không cần dài hơn — URL này không được lưu ở đâu cả, mỗi lượt xem lại đi
   * qua đây một lần. Càng ngắn thì một URL lỡ lọt ra ngoài càng sớm vô dụng.
   */
  const { data, error } = await supabase.storage
    .from(ATTACHMENTS_BUCKET)
    .createSignedUrl(path, 60);

  if (error || !data) {
    // Ghi log nguyên văn, trả về câu chung chung: thông báo của Storage phân
    // biệt "không có tệp" với "không có quyền", và đó đúng là thứ không nên
    // nói cho người đang dò.
    console.error("Không ký được URL cho tệp đính kèm:", { path, error });
    return new Response("Not found", { status: 404 });
  }

  const response = NextResponse.redirect(data.signedUrl);
  // KHÔNG cho lưu đệm lần chuyển hướng. URL đích sống 60 giây; trình duyệt giữ
  // lại rồi dùng lại sau đó sẽ đi tới một địa chỉ đã hết hạn, và ảnh vỡ mà
  // không ai hiểu vì sao. Bản thân các byte ảnh thì Storage tự đặt header đệm.
  response.headers.set("Cache-Control", "no-store");
  return response;
}
