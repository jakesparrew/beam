CREATE TABLE "email_sections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"source_locale" "locale" NOT NULL,
	"content" jsonb NOT NULL,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_sections_name_ck" CHECK (length("email_sections"."name") between 1 and 80),
	CONSTRAINT "email_sections_source_ck" CHECK (jsonb_typeof("email_sections"."content" -> ("email_sections"."source_locale"::text)) = 'object')
);
--> statement-breakpoint
ALTER TABLE "email_sections" ADD CONSTRAINT "email_sections_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "email_sections_name_idx" ON "email_sections" USING btree ("name");