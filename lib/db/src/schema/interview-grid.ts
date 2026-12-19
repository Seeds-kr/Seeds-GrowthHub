import { pgTable, serial, text, integer, timestamp, uniqueIndex, index } from "drizzle-orm/pg-core";
import { recruitmentsTable } from "./recruitments";
import { usersTable } from "./users";
import { applicationsTable } from "./applications";

/**
 * 면접관 되는 시간(설계 11 §3). 한 줄 = 한 사람이 되는 한 칸(칸 시작 시각).
 * 운영진·멘토가 공고의 면접 기간 표 위에 칠한다. 되는 사람이 최소 인원 이상인 칸이 지원자에게 열린다.
 */
export const interviewAvailabilityTable = pgTable(
  "interview_availability",
  {
    id: serial("id").primaryKey(),
    recruitmentId: integer("recruitment_id").notNull().references(() => recruitmentsTable.id, { onDelete: "cascade" }),
    userId: integer("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("interview_availability_unique").on(t.recruitmentId, t.userId, t.startsAt),
    index("interview_availability_cell_idx").on(t.recruitmentId, t.startsAt),
  ],
);

/** 그 면접에 들어가는 사람. 예약 때 그 칸에 되는 사람 전원(auto), 나중에 붙은 사람(joined). */
export const INTERVIEWER_SOURCES = ["auto", "joined"] as const;
export type InterviewerSource = (typeof INTERVIEWER_SOURCES)[number];
export const interviewInterviewersTable = pgTable(
  "interview_interviewers",
  {
    id: serial("id").primaryKey(),
    applicationId: integer("application_id").notNull().references(() => applicationsTable.id, { onDelete: "cascade" }),
    userId: integer("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
    source: text("source").notNull().default("auto").$type<InterviewerSource>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("interview_interviewers_unique").on(t.applicationId, t.userId)],
);

/** 메일 문구 덮어쓰기(설계 11 §4). 없으면 코드의 기본 문구(lib/recruit-mail). */
export const mailTemplatesTable = pgTable("mail_templates", {
  key: text("key").primaryKey(),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  updatedBy: integer("updated_by").references(() => usersTable.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
