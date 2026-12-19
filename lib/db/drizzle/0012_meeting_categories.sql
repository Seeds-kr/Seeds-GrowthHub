CREATE TABLE "meeting_categories" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "participant_user_ids" integer[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "category_id" integer;--> statement-breakpoint
CREATE UNIQUE INDEX "meeting_categories_name_unique" ON "meeting_categories" USING btree ("name");--> statement-breakpoint
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_category_id_meeting_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."meeting_categories"("id") ON DELETE set null ON UPDATE no action;