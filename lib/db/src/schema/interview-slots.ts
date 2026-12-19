import { pgTable, serial, text, integer, timestamp, index } from "drizzle-orm/pg-core";
import { recruitmentsTable } from "./recruitments";
import { usersTable } from "./users";

/**
 * 면접 칸(설계 10 §4). 운영진이 공고마다 열어 두고, 서류 합격자가 선착순으로 고른다.
 * 고른 기록은 `interviews.slot_id` 다(지원서 하나에 면접 하나).
 *
 * 정원 확인은 고를 때 이 행을 FOR UPDATE 로 잠그고 센다 — 마지막 한 자리를
 * 두 사람이 동시에 고르는 경우를 막는다.
 */
export const interviewSlotsTable = pgTable(
  "interview_slots",
  {
    id: serial("id").primaryKey(),
    recruitmentId: integer("recruitment_id")
      .notNull()
      .references(() => recruitmentsTable.id, { onDelete: "cascade" }),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    durationMin: integer("duration_min").notNull().default(20),
    capacity: integer("capacity").notNull().default(1),
    // 비우면 공고의 기본 장소·링크(recruitments.interview_location_or_link).
    locationOrLink: text("location_or_link"),
    note: text("note"),
    createdBy: integer("created_by").references(() => usersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("interview_slots_recruitment_idx").on(t.recruitmentId, t.startsAt)],
);

export type InterviewSlot = typeof interviewSlotsTable.$inferSelect;
