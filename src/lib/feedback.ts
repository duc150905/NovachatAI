/**
 * Trần độ dài của lý do "không thích", dùng CHUNG cho ô nhập ở client và bước
 * cắt chuỗi ở server.
 *
 * Một nguồn duy nhất vì hai bên phải khớp tuyệt đối: client cho gõ nhiều hơn
 * server giữ thì người dùng thấy chữ mình gõ biến mất sau khi gửi, mà không có
 * gì báo cho họ biết.
 *
 * 1000 chứ không phải 200 như bản đầu: 200 ký tự đủ cho một nhãn chọn sẵn,
 * nhưng không đủ để kể "câu trả lời bịa ra một hàm không tồn tại trong thư
 * viện" — mà đó mới là phản hồi đáng đọc. Vẫn là một trần cứng, nên một request
 * tự ghép tay không nhét được vào DB một chuỗi vài trăm KB.
 */
export const MAX_FEEDBACK_REASON_LENGTH = 1000;
