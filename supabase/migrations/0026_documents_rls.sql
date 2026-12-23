-- RLS cho `documents` và `document_chunks`. Viết TAY, cùng lý do với 0024.
--
-- Bật RLS và KHÔNG khai policy nào: các đoạn chứa nội dung tệp của người dùng,
-- nên không ai đọc được qua anon key nằm sẵn trong bundle client. App đọc bằng
-- Drizzle qua DATABASE_URL (BYPASSRLS) và luôn lọc theo user_id và chat_id.
ALTER TABLE "documents" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "document_chunks" ENABLE ROW LEVEL SECURITY;
