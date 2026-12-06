CREATE TABLE "ops_projects" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'planning' NOT NULL,
	"owner_id" integer,
	"start_date" date,
	"end_date" date,
	"recruitment_id" integer,
	"template_key" text,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ops_tasks" ADD COLUMN "project_id" integer;--> statement-breakpoint
ALTER TABLE "ops_tasks" ADD COLUMN "due_anchor" text;--> statement-breakpoint
ALTER TABLE "ops_tasks" ADD COLUMN "due_offset_days" integer;--> statement-breakpoint
ALTER TABLE "ops_tasks" ADD COLUMN "result_url" text;--> statement-breakpoint
ALTER TABLE "ops_projects" ADD CONSTRAINT "ops_projects_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_projects" ADD CONSTRAINT "ops_projects_recruitment_id_recruitments_id_fk" FOREIGN KEY ("recruitment_id") REFERENCES "public"."recruitments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_projects" ADD CONSTRAINT "ops_projects_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ops_projects_status_idx" ON "ops_projects" USING btree ("status");--> statement-breakpoint
ALTER TABLE "ops_tasks" ADD CONSTRAINT "ops_tasks_project_id_ops_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."ops_projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ops_tasks_project_idx" ON "ops_tasks" USING btree ("project_id");