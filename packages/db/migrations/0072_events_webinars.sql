CREATE TYPE "public"."person_connections_status" AS ENUM('requested', 'accepted', 'declined');--> statement-breakpoint
CREATE TYPE "public"."webinars_provider" AS ENUM('native', 'webinargeek');--> statement-breakpoint
ALTER TYPE "public"."webinar_registrations_source" ADD VALUE 'booking';--> statement-breakpoint
ALTER TYPE "public"."webinar_registrations_source" ADD VALUE 'provider';--> statement-breakpoint
CREATE TABLE "person_cards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" uuid NOT NULL,
	"headline" text DEFAULT '' NOT NULL,
	"looking_for" text DEFAULT '' NOT NULL,
	"topics" text[] DEFAULT '{}'::text[] NOT NULL,
	"link_url" text,
	"shares_email" boolean DEFAULT true NOT NULL,
	"shares_phone" boolean DEFAULT false NOT NULL,
	"code" text NOT NULL,
	"hidden_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "person_cards_text_ck" CHECK (char_length("person_cards"."headline") <= 140 and char_length("person_cards"."looking_for") <= 200),
	CONSTRAINT "person_cards_link_ck" CHECK ("person_cards"."link_url" is null or ("person_cards"."link_url" like 'https://%' and length("person_cards"."link_url") <= 300))
);
--> statement-breakpoint
CREATE TABLE "person_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"requester_person_id" uuid NOT NULL,
	"recipient_person_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"status" "person_connections_status" DEFAULT 'requested' NOT NULL,
	"note" text,
	"responded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "person_connections_not_self_ck" CHECK ("person_connections"."requester_person_id" <> "person_connections"."recipient_person_id"),
	CONSTRAINT "person_connections_note_ck" CHECK ("person_connections"."note" is null or char_length("person_connections"."note") <= 300),
	CONSTRAINT "person_connections_responded_ck" CHECK (("person_connections"."status" = 'requested') = ("person_connections"."responded_at" is null))
);
--> statement-breakpoint
ALTER TABLE "webinar_polls" DROP CONSTRAINT "webinar_polls_options_ck";--> statement-breakpoint
ALTER TABLE "webinars" DROP CONSTRAINT "ck_webinars_video";--> statement-breakpoint
ALTER TABLE "webinars" DROP CONSTRAINT "ck_webinars_live_video";--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "registration_answers" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "networking_opted_in_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "registration_questions" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "networking_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "networking_topics" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "series_id" uuid;--> statement-breakpoint
ALTER TABLE "webinar_registrations" ADD COLUMN "booking_id" uuid;--> statement-breakpoint
ALTER TABLE "webinar_registrations" ADD COLUMN "provider_subscription_id" text;--> statement-breakpoint
ALTER TABLE "webinars" ADD COLUMN "provider" "webinars_provider" DEFAULT 'native' NOT NULL;--> statement-breakpoint
ALTER TABLE "webinars" ADD COLUMN "provider_synced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "webinars" ADD COLUMN "provider_sync_error" text;--> statement-breakpoint
ALTER TABLE "person_cards" ADD CONSTRAINT "person_cards_person_id_persons_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."persons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_connections" ADD CONSTRAINT "person_connections_requester_person_id_persons_id_fk" FOREIGN KEY ("requester_person_id") REFERENCES "public"."persons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_connections" ADD CONSTRAINT "person_connections_recipient_person_id_persons_id_fk" FOREIGN KEY ("recipient_person_id") REFERENCES "public"."persons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_connections" ADD CONSTRAINT "person_connections_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "person_cards_person_uq" ON "person_cards" USING btree ("person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "person_cards_code_uq" ON "person_cards" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "person_connections_pair_uq" ON "person_connections" USING btree (least("requester_person_id", "recipient_person_id"),greatest("requester_person_id", "recipient_person_id"));--> statement-breakpoint
CREATE INDEX "person_connections_requester_idx" ON "person_connections" USING btree ("requester_person_id");--> statement-breakpoint
CREATE INDEX "person_connections_recipient_idx" ON "person_connections" USING btree ("recipient_person_id");--> statement-breakpoint
CREATE INDEX "person_connections_session_idx" ON "person_connections" USING btree ("session_id");--> statement-breakpoint
ALTER TABLE "webinar_registrations" ADD CONSTRAINT "webinar_registrations_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "webinar_registrations_booking_uq" ON "webinar_registrations" USING btree ("booking_id") WHERE "webinar_registrations"."booking_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "webinar_registrations_subscription_uq" ON "webinar_registrations" USING btree ("webinar_id","provider_subscription_id") WHERE "webinar_registrations"."provider_subscription_id" is not null;--> statement-breakpoint
ALTER TABLE "webinar_polls" ADD CONSTRAINT "webinar_polls_options_ck" CHECK (jsonb_typeof("webinar_polls"."options") = 'array' and jsonb_array_length("webinar_polls"."options") between 1 and 40);--> statement-breakpoint
ALTER TABLE "webinars" ADD CONSTRAINT "ck_webinars_video" CHECK ("webinars"."provider" <> 'native' or "webinars"."status" = 'draft' or "webinars"."mode" = 'live' or "webinars"."recording_video_id" is not null);--> statement-breakpoint
ALTER TABLE "webinars" ADD CONSTRAINT "ck_webinars_live_video" CHECK ("webinars"."provider" <> 'native' or "webinars"."status" in ('draft','cancelled') or "webinars"."mode" <> 'live' or "webinars"."youtube_video_id" is not null);