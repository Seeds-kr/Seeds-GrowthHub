CREATE TABLE "contacts" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"university" text,
	"campus" text,
	"department" text,
	"priority" text,
	"contact_method" text,
	"contact_value" text,
	"url" text,
	"notes" text DEFAULT '' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contacts_identity_uq" UNIQUE NULLS NOT DISTINCT("kind","name","university","department")
);
--> statement-breakpoint
CREATE TABLE "tracker_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"tracker_id" integer NOT NULL,
	"contact_id" integer,
	"label" text NOT NULL,
	"priority" text,
	"assignee_id" integer,
	"status" text NOT NULL,
	"checks" text[] DEFAULT '{}' NOT NULL,
	"date" date,
	"link_url" text,
	"note" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trackers" (
	"id" serial PRIMARY KEY NOT NULL,
	"project_id" integer NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"statuses" text[] NOT NULL,
	"done_statuses" text[] DEFAULT '{}' NOT NULL,
	"checkpoints" text[] DEFAULT '{}' NOT NULL,
	"contact_kind" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tracker_items" ADD CONSTRAINT "tracker_items_tracker_id_trackers_id_fk" FOREIGN KEY ("tracker_id") REFERENCES "public"."trackers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracker_items" ADD CONSTRAINT "tracker_items_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracker_items" ADD CONSTRAINT "tracker_items_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trackers" ADD CONSTRAINT "trackers_project_id_ops_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."ops_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contacts_kind_idx" ON "contacts" USING btree ("kind");--> statement-breakpoint
CREATE INDEX "tracker_items_tracker_idx" ON "tracker_items" USING btree ("tracker_id");--> statement-breakpoint
CREATE INDEX "tracker_items_contact_idx" ON "tracker_items" USING btree ("contact_id");--> statement-breakpoint
CREATE INDEX "trackers_project_idx" ON "trackers" USING btree ("project_id");