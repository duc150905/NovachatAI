DROP INDEX "messages_chat_id_idx";--> statement-breakpoint
CREATE INDEX "chats_user_id_pinned_created_at_idx" ON "chats" USING btree ("user_id","pinned","created_at");--> statement-breakpoint
CREATE INDEX "messages_chat_id_created_at_idx" ON "messages" USING btree ("chat_id","created_at");