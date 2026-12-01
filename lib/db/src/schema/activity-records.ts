import {
  pgTable,
  serial,
  integer,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { studentsTable } from "./students";
import { cohortsTable } from "./cohorts";
import { programsTable } from "./programs";
import { usersTable } from "./users";

// `sourceId` 가 어느 표의 id 인지는 `sourceType` 이 정한다. 그래서 한 유형에 두
// 표를 섞으면 안 된다. 2026-12-01 까지는 회고·팀 회의록·산출물이 전부 `project`
// 로 들어가, (학생, 유형, 번호) 중복 판정이 회고 7번과 산출물 7번을 같은 것으로
// 보고 뒤의 것을 조용히 버렸다. 링크도 만들 수 없었다("project 7" 이 무엇인지 모름).
// 셋을 나누고 기존 줄은 drizzle/0005 가 제목으로 옮겼다.
//
// `project` 는 남는다 — 운영진이 손으로 "프로젝트" 유형을 골라 넣은 기록이 있다.
export const ACTIVITY_SOURCES = [
  "session",
  "assignment",
  "project",
  "reflection",
  "team_meeting",
  "artifact",
  "feedback",
  "manual",
] as const;
export type ActivitySource = (typeof ACTIVITY_SOURCES)[number];

export const ACTIVITY_VISIBILITIES = [
  "private",
  "student_visible",
  "admin_only",
] as const;
export type ActivityVisibility = (typeof ACTIVITY_VISIBILITIES)[number];

export const activityRecordsTable = pgTable("activity_records", {
  id: serial("id").primaryKey(),
  studentId: integer("student_id")
    .notNull()
    .references(() => studentsTable.id, { onDelete: "cascade" }),
  cohortId: integer("cohort_id")
    .notNull()
    .references(() => cohortsTable.id, { onDelete: "cascade" }),
  programId: integer("program_id").references(() => programsTable.id, {
    onDelete: "set null",
  }),
  sourceType: text("source_type").notNull().$type<ActivitySource>(),
  sourceId: integer("source_id"),
  title: text("title").notNull(),
  description: text("description"),
  activityDate: timestamp("activity_date", { withTimezone: true })
    .notNull()
    .defaultNow(),
  visibility: text("visibility")
    .notNull()
    .default("admin_only")
    .$type<ActivityVisibility>(),
  createdBy: integer("created_by").references(() => usersTable.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
export type ActivityRecord = typeof activityRecordsTable.$inferSelect;
export type InsertActivityRecord = typeof activityRecordsTable.$inferInsert;
