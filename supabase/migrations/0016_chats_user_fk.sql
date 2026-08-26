-- Khoá ngoại thật từ chats.user_id tới auth.users(id), ON DELETE CASCADE.
--
-- TRƯỚC ĐÂY dự án CỐ Ý không có khoá này, với lý do `auth` là schema do Supabase
-- quản lý. Lý do đó nghe hợp lý nhưng cái giá thì có thật: xoá một tài khoản
-- bằng dashboard Supabase để lại toàn bộ đoạn chat của họ nằm trong database
-- vĩnh viễn — không ai đăng nhập vào được, không đường nào trong app với tới.
-- Đo ngày 26/08/2026: 74 đoạn chat, 216 tin nhắn, 25 MB đính kèm, thuộc 16 tài
-- khoản không còn tồn tại. Đó là 65% dung lượng bảng messages lúc bấy giờ.
--
-- Server action deleteAccount() dọn đúng thứ tự, nhưng nó chỉ bảo vệ được MỘT
-- đường xoá. Dashboard, SQL tay, hay bất kỳ công cụ nào khác đều đi vòng qua
-- code của app. Khoá ngoại thì không đi vòng được: database tự bảo đảm.
--
-- Supabase khuyến khích trỏ tới auth.users(id) — đây là cách làm chuẩn cho bảng
-- thuộc về người dùng, không phải một thủ thuật.
--
-- LƯU Ý khi chạy: lệnh này THẤT BẠI nếu còn bất kỳ hàng nào trong chats có
-- user_id không tồn tại trong auth.users. Phải dọn sạch hàng mồ côi trước.
--
-- KHÔNG thay thế phần kiểm quyền trong code. Khoá ngoại lo tính toàn vẹn khi
-- XOÁ; việc chặn người này đọc chat người kia vẫn phải là eq(chats.userId,
-- user.id) ở mọi route và action, đúng như AGENTS.md ghi.
ALTER TABLE "chats"
  ADD CONSTRAINT "chats_user_id_auth_users_id_fk"
  FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;
