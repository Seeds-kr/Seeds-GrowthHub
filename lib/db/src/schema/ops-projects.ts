import { pgTable, serial, integer, text, timestamp, date, index } from "drizzle-orm/pg-core";
import { usersTable } from "./users";
import { recruitmentsTable } from "./recruitments";

/**
 * 운영 프로젝트 (설계 09). 운영진이 하는 일 한 덩어리 — "2027 1기 모집 홍보", "3월 정기모임".
 *
 * 학생 팀 프로젝트(projects)와 다르다: 팀원·멘토·산출물이 없고, 할 일(ops_tasks)과
 * 기간만 있다. 섞으면 학생 화면·통계·홈 숫자에 운영 업무가 끼어든다.
 *
 * 할 일 날짜는 시작일·종료일 기준으로 둘 수 있다("시작 21일 전"). 기준일을 옮기면
 * 할 일 날짜가 같이 움직인다(routes/ops-projects.ts recomputeDue).
 */
export const OPS_PROJECT_STATUSES = ["planning", "active", "done", "archived"] as const;
export type OpsProjectStatus = (typeof OPS_PROJECT_STATUSES)[number];

export const opsProjectsTable = pgTable(
  "ops_projects",
  {
    id: serial("id").primaryKey(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    status: text("status").notNull().default("planning").$type<OpsProjectStatus>(),
    ownerId: integer("owner_id").references(() => usersTable.id, { onDelete: "set null" }),
    startDate: date("start_date"),
    endDate: date("end_date"),
    // 모집 홍보처럼 모집 공고와 함께 가는 일이면 연결해 둔다(기간을 가져오고, 성과를 같이 본다).
    recruitmentId: integer("recruitment_id").references(() => recruitmentsTable.id, { onDelete: "set null" }),
    // 어느 템플릿으로 만들었나 — 기준일 이름("모집 시작일")을 템플릿에서 가져온다.
    templateKey: text("template_key"),
    createdBy: integer("created_by").references(() => usersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("ops_projects_status_idx").on(t.status)],
);
export type OpsProject = typeof opsProjectsTable.$inferSelect;

/** 할 일 날짜의 기준. mid = 시작·종료의 가운데 날(내림). */
export const DUE_ANCHORS = ["start", "mid", "end"] as const;
export type DueAnchor = (typeof DUE_ANCHORS)[number];

/** 기준 + 며칠 → 날짜(YYYY-MM-DD). 기준일이 없으면 null. 서버·화면이 같은 계산을 쓴다. */
export function anchoredDate(
  p: { startDate: string | null; endDate: string | null },
  anchor: DueAnchor,
  offsetDays: number,
): string | null {
  const toDay = (s: string | null) => (s ? Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 86_400_000 : null);
  const s = toDay(p.startDate), e = toDay(p.endDate);
  const base = anchor === "start" ? s : anchor === "end" ? e : s !== null && e !== null ? Math.floor((s + e) / 2) : null;
  if (base === null) return null;
  return new Date((base + offsetDays) * 86_400_000).toISOString().slice(0, 10);
}
