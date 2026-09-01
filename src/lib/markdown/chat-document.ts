import type { MessageAttachment, MessageSource } from "@/db/schema";

/**
 * Dựng bản xuất Markdown của một cuộc trò chuyện.
 *
 * KHÁC HẲN hai bộ xuất kia ở một điểm quyết định: nó gần như không dựng gì.
 * Model vốn đã trả lời bằng markdown, và `messages.content` lưu đúng chuỗi thô
 * đó — nên việc ở đây là GHÉP LẠI kèm tiêu đề, không phân tích, không đổi định
 * dạng. PDF và Word thì phải phân tích cây cú pháp rồi dựng sang định dạng của
 * chúng, và đó là lý do hai tệp kia dài gấp nhiều lần tệp này.
 *
 * Hệ quả có lợi: khối mã ra nguyên văn nên dán vào đâu cũng chạy, và công thức
 * LaTeX giữ nguyên `$...$` thay vì bị đổi sang chữ như trong PDF/Word.
 *
 * MỘT ĐIỀU ĐÃ CÂN NHẮC: tin nhắn của người dùng cũng được chép nguyên văn, nên
 * nếu họ gõ "## gì đó" thì trong tệp nó thành một tiêu đề thật. Không thoát ký
 * tự, vì thoát sẽ làm hỏng những người dán markdown vào chat một cách có chủ
 * đích — và họ là số đông ở một app lập trình. Cấu trúc vẫn đọc được nhờ các
 * mốc `## Người dùng` / `## NovaChat`.
 */

export type MarkdownMessage = {
  id: string;
  role: string;
  content: string;
  attachments?: MessageAttachment[] | null;
  sources?: MessageSource[] | null;
};

/** Ngày in trong tệp. Cùng múi giờ với hai bản xuất kia. */
const TIMEZONE = "Asia/Ho_Chi_Minh";

function formatDate(date: Date): string {
  return new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeZone: TIMEZONE }).format(date);
}

export function buildChatMarkdown({
  title,
  createdAt,
  messages,
  truncated,
}: {
  title: string;
  createdAt: Date;
  messages: MarkdownMessage[];
  truncated: boolean;
}): string {
  const khoi: string[] = [`# ${title}`, `*NovaChat AI — ${formatDate(createdAt)}*`];

  if (truncated) {
    // Nói ra chứ không cắt im lặng: im lặng là để người đọc tin rằng họ đang
    // cầm bản đầy đủ. Cùng lý do với dòng "đã bị cắt bớt" ở PDF và Word.
    khoi.push("> Cuộc trò chuyện này quá dài nên bản xuất đã bị **cắt bớt**.");
  }

  for (const message of messages) {
    const noiDung = message.content.trim();
    const dinhKem = message.attachments ?? [];

    // Tin nhắn vừa không có chữ vừa không có tệp thì không có gì để in — để lại
    // một mục trống chỉ làm tệp khó đọc.
    if (!noiDung && dinhKem.length === 0) continue;

    khoi.push(`## ${message.role === "user" ? "Người dùng" : "NovaChat"}`);

    if (dinhKem.length > 0) {
      // Chỉ ghi TÊN. Markdown không nhúng được ảnh vào trong tệp như hai bản
      // xuất kia, và đường dẫn ảnh của app là link ký ngắn hạn (60 giây) nên
      // chép ra tệp cũng vô dụng ngay sau đó. Ghi tên là lựa chọn trung thực
      // nhất: người đọc biết chỗ đó CÓ một tấm ảnh, và biết tên để đi tìm.
      const ten = dinhKem.map((tep) => tep.filename ?? "tệp đính kèm").join(", ");
      khoi.push(`> 📎 Tệp đính kèm: ${ten}`);
    }

    if (noiDung) khoi.push(noiDung);

    if (message.sources?.length) {
      const links = message.sources.map((nguon) => `[${nguon.title}](${nguon.url})`).join(" · ");
      khoi.push(`**Nguồn:** ${links}`);
    }
  }

  // Một dòng trống giữa các khối, và kết thúc bằng xuống dòng: thiếu nó thì
  // nhiều công cụ nối tệp lại sẽ dính dòng cuối vào dòng đầu của tệp sau.
  return `${khoi.join("\n\n")}\n`;
}
