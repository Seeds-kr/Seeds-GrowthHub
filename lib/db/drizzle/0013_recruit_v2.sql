CREATE TABLE "interview_availability" (
	"id" serial PRIMARY KEY NOT NULL,
	"recruitment_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "interview_interviewers" (
	"id" serial PRIMARY KEY NOT NULL,
	"application_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"source" text DEFAULT 'auto' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mail_templates" (
	"key" text PRIMARY KEY NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"updated_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "evaluations" ADD COLUMN "scores" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "recruitments" ADD COLUMN "review_ends_on" date;--> statement-breakpoint
ALTER TABLE "recruitments" ADD COLUMN "doc_result_on" date;--> statement-breakpoint
ALTER TABLE "recruitments" ADD COLUMN "final_result_on" date;--> statement-breakpoint
ALTER TABLE "recruitments" ADD COLUMN "interview_start_on" date;--> statement-breakpoint
ALTER TABLE "recruitments" ADD COLUMN "interview_end_on" date;--> statement-breakpoint
ALTER TABLE "recruitments" ADD COLUMN "interview_day_start" text DEFAULT '10:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "recruitments" ADD COLUMN "interview_day_end" text DEFAULT '22:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "recruitments" ADD COLUMN "interview_slot_min" integer DEFAULT 20 NOT NULL;--> statement-breakpoint
ALTER TABLE "recruitments" ADD COLUMN "availability_deadline" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "recruitments" ADD COLUMN "min_evaluations" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "recruitments" ADD COLUMN "min_interviewers" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "recruitments" ADD COLUMN "rubric" jsonb;--> statement-breakpoint
ALTER TABLE "interview_availability" ADD CONSTRAINT "interview_availability_recruitment_id_recruitments_id_fk" FOREIGN KEY ("recruitment_id") REFERENCES "public"."recruitments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview_availability" ADD CONSTRAINT "interview_availability_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview_interviewers" ADD CONSTRAINT "interview_interviewers_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview_interviewers" ADD CONSTRAINT "interview_interviewers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail_templates" ADD CONSTRAINT "mail_templates_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "interview_availability_unique" ON "interview_availability" USING btree ("recruitment_id","user_id","starts_at");--> statement-breakpoint
CREATE INDEX "interview_availability_cell_idx" ON "interview_availability" USING btree ("recruitment_id","starts_at");--> statement-breakpoint
CREATE UNIQUE INDEX "interview_interviewers_unique" ON "interview_interviewers" USING btree ("application_id","user_id");--> statement-breakpoint
-- 옛 다섯 칸 점수를 scores 로 옮긴다(설계 11 §1). 옛 칸은 그대로 둔다.
UPDATE "evaluations" SET "scores" = jsonb_strip_nulls(jsonb_build_object(
  'motivation', "motivation_score",
  'problemAwareness', "problem_awareness_score",
  'initiative', "initiative_score",
  'collaboration', "collaboration_score",
  'fit', "fit_score"
)) WHERE "scores" = '{}'::jsonb;
