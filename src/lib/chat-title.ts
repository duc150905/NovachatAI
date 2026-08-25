/**
 * Tên mặc định của một đoạn chat vừa tạo.
 *
 * Một nguồn duy nhất vì hai nơi phải khớp nhau TUYỆT ĐỐI: `createChatSession`
 * ghi tên này xuống, còn route chat đọc nó để biết đã tới lúc đặt tên thật hay
 * chưa. Lệch một ký tự thì tính năng tự đặt tên im lặng ngừng hoạt động — không
 * lỗi, không cảnh báo, chỉ là mọi đoạn chat mãi mãi mang tên mặc định.
 *
 * Không đặt trong `actions.ts` được: file đó khai `"use server"`, mà file
 * "use server" chỉ được export hàm async.
 */
export const DEFAULT_CHAT_TITLE = "Cuộc trò chuyện mới";
