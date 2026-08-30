CREATE TABLE "error_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"context" text NOT NULL,
	"message" text NOT NULL,
	"stack" text,
	"user_id" uuid,
	"fingerprint" text NOT NULL,
	"seen" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE INDEX "error_log_occurred_at_idx" ON "error_log" USING btree ("occurred_at");--> statement-breakpoint
CREATE INDEX "error_log_seen_idx" ON "error_log" USING btree ("seen");