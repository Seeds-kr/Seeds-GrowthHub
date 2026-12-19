import { pgTable, serial, text, integer, timestamp, index } from "drizzle-orm/pg-core";
import { cohortsTable } from "./cohorts";
import { usersTable } from "./users";

/**
 * 모집 공고 (설계 08). 지원서는 언제나 어느 공고에 낸 것이다.
 *
 * 전에는 공고가 없어 지원 폼이 1년 내내 열려 있었고, 지원서가 어느 기수 모집인지
 * 알 수 없었다. 공고가 기간·대상 기수·열림/마감을 갖는다.
 *
 * 지원을 받는가 = status 'open' 이고, 기간을 정했다면 그 안일 것(isAccepting).
 * 기간이 지나면 status 를 따로 바꾸지 않아도 받지 않는다 — 운영진이 "마감" 을
 * 깜빡해도 새벽에 지원서가 들어오지 않게.
 */
export const RECRUITMENT_STATUSES = ["draft", "open", "closed"] as const;
export type RecruitmentStatus = (typeof RECRUITMENT_STATUSES)[number];

export const RECRUITMENT_KINDS = ["regular", "rolling"] as const;
export type RecruitmentKind = (typeof RECRUITMENT_KINDS)[number];

export const recruitmentsTable = pgTable(
  "recruitments",
  {
    id: serial("id").primaryKey(),
    title: text("title").notNull(),
    kind: text("kind").notNull().default("regular").$type<RecruitmentKind>(),
    // 합격자를 학생으로 전환하면 이 기수에 자동으로 넣는다. 비워 두면 손으로 넣는다.
    cohortId: integer("cohort_id").references(() => cohortsTable.id, { onDelete: "set null" }),
    descriptionMd: text("description_md"),
    opensAt: timestamp("opens_at", { withTimezone: true }),
    closesAt: timestamp("closes_at", { withTimezone: true }),
    status: text("status").notNull().default("draft").$type<RecruitmentStatus>(),
    // 면접(설계 10 §4). 칸에 장소·링크를 따로 안 적으면 이것을 쓴다.
    interviewLocationOrLink: text("interview_location_or_link"),
    // 지원자가 고른 면접 칸을 바꾸거나 취소할 수 있는 마감 — 칸 시작 몇 시간 전까지.
    interviewChangeCutoffHours: integer("interview_change_cutoff_hours").notNull().default(24),
    createdBy: integer("created_by").references(() => usersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("recruitments_status_idx").on(t.status)],
);

export type Recruitment = typeof recruitmentsTable.$inferSelect;

/** 지금 지원을 받는가. 서버·화면이 같은 판정을 쓰도록 여기 하나만 둔다. */
export function isAccepting(
  r: Pick<Recruitment, "status" | "opensAt" | "closesAt">,
  now: Date = new Date(),
): boolean {
  if (r.status !== "open") return false;
  if (r.opensAt && now < r.opensAt) return false;
  if (r.closesAt && now >= r.closesAt) return false;
  return true;
}
