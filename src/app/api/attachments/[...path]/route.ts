import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ATTACHMENTS_BUCKET, parseAttachmentPath } from "@/lib/storage-paths";
import { logError } from "@/lib/error-log";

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
 * AI ĐƯỢC XEM THÌ ĐỂ POLICY QUYẾT ĐỊNH, ROUTE KHÔNG TỰ PHÁN XỬ.
 *
 * `createSignedUrl` chỉ ký khi người gọi có quyền SELECT trên object đó, nên
 * "ký được" và "được phép xem" là cùng một câu trả lời. Hai policy trong
 * docs/supabase-storage-setup.sql chia nhau việc:
 *
 *   attachments_owner_select   — chủ sở hữu, mọi tệp trong thư mục của mình
 *   attachments_shared_select  — BẤT KỲ AI, kể cả chưa đăng nhập, với ảnh thuộc
 *                                một cuộc trò chuyện đã chia sẻ công khai và có
 *                                trước thời điểm chia sẻ
 *
 * Vì thế route KHÔNG kiểm quyền sở hữu nữa. Kiểm ở đây sẽ phá đúng tính năng
 * chia sẻ: người xem một link công khai theo định nghĩa là không sở hữu tấm ảnh
 * họ đang xem, và phần lớn còn chưa đăng nhập.
 *
 * PHÉP KIỂM DUY NHẤT CÒN LẠI Ở ĐÂY LÀ VỀ HÌNH DẠNG: đường dẫn phải đúng khuôn
 * `<uuid>/<uuid>/<uuid>.<ext>`. Đó là thứ đứng vào chỗ `isSafeAttachmentUrl` để
 * lại — trước khi có Storage, server không bao giờ đi lấy một địa chỉ do client
 * chọn; giờ nó có, và chính phép kiểm hình dạng này bảo đảm địa chỉ ấy không
 * thể trỏ ra ngoài bucket. Nó chạy TRƯỚC khi chạm mạng, nên rác không tốn một
 * lượt gọi Storage nào.
 *
 * Cái giá đã biết: một đường dẫn đúng khuôn nhưng không có quyền vẫn tốn một
 * lượt gọi Storage để nhận lời từ chối. Chấp nhận được — đường dẫn mang ba uuid
 * nên đoán trúng là chuyện không xảy ra, và không có cách nào biết một tệp có
 * được chia sẻ hay không mà không hỏi.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path: segments } = await params;

  // `segments` đã được Next giải mã phần trăm, nên ghép lại là ra đúng đường
  // dẫn thật trong bucket.
  const path = segments.join("/");

  // Chặn TRƯỚC khi chạm mạng. Mọi dạng `..`, đường dẫn tuyệt đối, tên object
  // không phải uuid đều rụng ở đây — xem parseAttachmentPath.
  if (parseAttachmentPath(path) === null) {
    return new Response("Not found", { status: 404 });
  }

  // KHÔNG kiểm phiên đăng nhập. Người xem một link chia sẻ công khai thường
  // không có phiên nào cả, và policy `attachments_shared_select` sinh ra để
  // phục vụ đúng họ. Client này mang theo cookie nếu có, nên Supabase tự biết
  // người gọi là `authenticated` hay `anon`.
  const supabase = await createClient();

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
    // Đây là chỗ RLS lên tiếng: không có quyền thì Supabase không ký, và lối
    // ra duy nhất là 404. Ghi log nguyên văn, trả về câu chung chung — thông
    // báo của Storage phân biệt "không có tệp" với "không có quyền", và đó
    // đúng là thứ không nên nói cho người đang dò.
    // Không kèm userId: route này CỐ Ý phục vụ cả người xem trang chia sẻ đã
    // đăng xuất, nên ở đây thường không có ai để ghi (xem AGENTS.md).
    await logError("api/attachments", error ?? new Error("Storage không trả về URL đã ký"), {
      detail: `path=${path}`,
    });
    return new Response("Not found", { status: 404 });
  }

  const response = NextResponse.redirect(data.signedUrl);
  // KHÔNG cho lưu đệm lần chuyển hướng. URL đích sống 60 giây; trình duyệt giữ
  // lại rồi dùng lại sau đó sẽ đi tới một địa chỉ đã hết hạn, và ảnh vỡ mà
  // không ai hiểu vì sao. Bản thân các byte ảnh thì Storage tự đặt header đệm.
  response.headers.set("Cache-Control", "no-store");
  return response;
}
