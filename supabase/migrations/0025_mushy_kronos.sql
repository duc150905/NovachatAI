-- Hai dòng đầu và tiền tố "extensions" ở cột embedding được viết TAY.
--
-- Supabase để các extension trong schema `extensions`, nên pgvector cũng vào đó.
-- `IF NOT EXISTS` ở schema là cho Postgres test: Supabase đã có sẵn schema này.
CREATE SCHEMA IF NOT EXISTS "extensions";--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS "vector" WITH SCHEMA "extensions";--> statement-breakpoint
CREATE TABLE "document_chunks" (
	"document_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"page_from" integer,
	"page_to" integer,
	"content" text NOT NULL,
	"embedding" "extensions"."halfvec"(1024) NOT NULL,
	CONSTRAINT "document_chunks_document_id_position_pk" PRIMARY KEY("document_id","position")
);
--> statement-breakpoint
CREATE TABLE "documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"chat_id" uuid NOT NULL,
	"path" text NOT NULL,
	"embedding_model" text NOT NULL,
	"chunker_version" integer NOT NULL,
	"total_pages" integer,
	"chunk_count" integer NOT NULL,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "documents_source_unique" UNIQUE("chat_id","path","embedding_model","chunker_version")
);
--> statement-breakpoint
ALTER TABLE "document_chunks" ADD CONSTRAINT "document_chunks_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_chat_id_chats_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."chats"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "documents_user_id_last_used_at_idx" ON "documents" USING btree ("user_id","last_used_at");