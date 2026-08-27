CREATE TABLE "user_settings" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"custom_instructions" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
