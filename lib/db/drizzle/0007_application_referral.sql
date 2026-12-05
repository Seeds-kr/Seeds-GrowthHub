ALTER TABLE "applications" ADD COLUMN "referral_source" text;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "referral_detail" text;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "referral_sources" text[] DEFAULT '{}' NOT NULL;