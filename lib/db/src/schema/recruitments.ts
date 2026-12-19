import { pgTable, serial, text, integer, timestamp, index, date, jsonb } from "drizzle-orm/pg-core";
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
    // ── 일정(설계 11 §0). 날짜는 "다음에 할 일" 표시용 — 발표는 사람이 버튼으로 한다. ──
    reviewEndsOn: date("review_ends_on"),
    docResultOn: date("doc_result_on"),
    finalResultOn: date("final_result_on"),
    // 면접 기간·하루 시간대·한 칸. 면접관은 이 표 위에 되는 시간을 칠한다(설계 11 §3).
    interviewStartOn: date("interview_start_on"),
    interviewEndOn: date("interview_end_on"),
    interviewDayStart: text("interview_day_start").notNull().default("10:00"),
    interviewDayEnd: text("interview_day_end").notNull().default("22:00"),
    interviewSlotMin: integer("interview_slot_min").notNull().default(20),
    availabilityDeadline: timestamp("availability_deadline", { withTimezone: true }),
    // 평가가 이만큼 모이면 '서류 검토 완료'. 면접 칸은 되는 면접관이 이만큼 이상일 때 열린다.
    minEvaluations: integer("min_evaluations").notNull().default(1),
    minInterviewers: integer("min_interviewers").notNull().default(1),
    // 평가 기준 {document: 항목[], interview: 항목[]} — 비면 코드 기본값(lib/rubric).
    rubric: jsonb("rubric").$type<Rubric | null>(),
    createdBy: integer("created_by").references(() => usersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("recruitments_status_idx").on(t.status)],
);

export type Recruitment = typeof recruitmentsTable.$inferSelect;

/** 평가 항목(설계 11). key 는 점수 저장 키라 바꾸지 않는다 — 이름·설명·기준 문장만 고친다. */
export type RubricItem = { key: string; label: string; description?: string; anchors?: { "1"?: string; "3"?: string; "5"?: string } };
export type Rubric = { document: RubricItem[]; interview: RubricItem[] };

export const DEFAULT_RUBRIC: Rubric = {
  document: [
    { key: "motivation", label: "동기", description: "왜 Seeds 에 지원했고 무엇을 이루려 하는가" },
    { key: "problemAwareness", label: "문제 인식", description: "풀고 싶은 문제를 구체적으로 보고 있는가" },
    { key: "initiative", label: "주도성", description: "스스로 만들어 보고 끝까지 해 본 경험" },
    { key: "collaboration", label: "협업", description: "팀으로 일한 경험과 태도" },
    { key: "fit", label: "적합도", description: "10개월 활동에 몰입할 수 있는가" },
  ],
  interview: [
    { key: "communication", label: "의사소통", description: "생각을 분명하게 말하고 질문을 잘 이해하는가" },
    { key: "problemSolving", label: "문제 해결", description: "모르는 것을 만났을 때 어떻게 접근하는가" },
    { key: "attitude", label: "태도", description: "배우려는 자세, 성실함" },
    { key: "teamwork", label: "팀워크", description: "다른 사람과 함께 일할 수 있는가" },
  ],
};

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
