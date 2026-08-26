import { readFileSync, writeFileSync } from "node:fs";
import dotenv from "dotenv";
import postgres from "postgres";
const env = dotenv.parse(readFileSync(".env.local"));
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
const sql = postgres(env.DATABASE_URL, { prepare: false, max: 1 });

// Chỉ ĐỌC. Không xoá gì trong tệp này.
const orphans = await sql`
  select c.id, c.user_id, c.title, c.created_at
  from chats c left join auth.users u on u.id = c.user_id
  where u.id is null order by c.created_at`;

const backup = [];
for (const c of orphans) {
  const msgs = await sql`
    select id, role, content, attachments, model, feedback, feedback_reason, created_at
    from messages where chat_id = ${c.id} order by created_at asc`;
  backup.push({ chat: c, messages: msgs });
}

const out = "C:/Users/DUC/Downloads/NovaChat-sao-luu-chat-mo-coi.json";
writeFileSync(out, JSON.stringify(backup, null, 1));

const bytes = readFileSync(out).length;
console.log('Đã sao lưu ' + backup.length + ' đoạn chat, '
  + backup.reduce((n, b) => n + b.messages.length, 0) + ' tin nhắn');
console.log('Tệp: ' + out);
console.log('Dung lượng: ' + (bytes/1024/1024).toFixed(1) + ' MB');
console.log('\nChủ sở hữu (tài khoản đã bị xoá):');
const byUser = {};
for (const b of backup) byUser[b.chat.user_id] = (byUser[b.chat.user_id] ?? 0) + 1;
for (const [uid, n] of Object.entries(byUser)) console.log('   ' + uid + '  ' + n + ' chat');
await sql.end();
