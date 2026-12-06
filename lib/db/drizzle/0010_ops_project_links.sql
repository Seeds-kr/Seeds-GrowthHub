ALTER TABLE "meetings" ADD COLUMN "ops_project_id" integer;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "ops_project_id" integer;--> statement-breakpoint
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_ops_project_id_ops_projects_id_fk" FOREIGN KEY ("ops_project_id") REFERENCES "public"."ops_projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_ops_project_id_ops_projects_id_fk" FOREIGN KEY ("ops_project_id") REFERENCES "public"."ops_projects"("id") ON DELETE set null ON UPDATE no action;