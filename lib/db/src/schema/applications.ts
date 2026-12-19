import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  timestamp,
} from "drizzle-orm/pg-core";
import { recruitmentsTable } from "./recruitments";
import { usersTable } from "./users";

// Legacy MVP1 status (kept for backward compatibility).
export const APPLICATION_STATUSES = [
  "submitted",
  "reviewing",
  "interview",
  "accepted",
  "rejected",
  "waitlisted",
  "withdrawn",
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

/** 지원서 유입 경로 선택지. 순서가 곧 화면 순서다. 표시 이름은 화면(lib/referral.ts)에 있다. */
export const REFERRAL_SOURCES = [
  "campus_platform",   // 대학생 대외활동 플랫폼
  "it_community",      // IT 특화 커뮤니티
  "club_curation",     // IT 동아리 정보 큐레이션
  "everytime",         // 에브리타임
  "student_council",   // 단과대·학과 학생회 공지
  "university_office", // 대학 유관 기관 공지
  "instagram",
  "linkedin",
  "kakao_discord",     // 카카오톡 및 디스코드
  "referral",          // 기존 회원 및 지인 추천
  "other_club",        // 타 동아리
  "other",
] as const;
export type ReferralSource = (typeof REFERRAL_SOURCES)[number];

// MVP2 lifecycle status (richer pipeline tracking).
export const APPLICATION_LIFECYCLE_STATUSES = [
  "submitted",
  "document_review",
  "document_review_completed",
  "interview",
  "interview_scheduled",
  "interview_completed",
  "final_decision_made",
  "withdrawn",
] as const;
export type ApplicationLifecycleStatus =
  (typeof APPLICATION_LIFECYCLE_STATUSES)[number];

export const FINAL_DECISIONS = [
  "pending",
  "accepted",
  "rejected",
  "waitlisted",
  "withdrawn",
] as const;
export type FinalDecision = (typeof FINAL_DECISIONS)[number];

export const applicationsTable = pgTable("applications", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  phone: text("phone").notNull(),
  school: text("school").notNull(),
  grade: text("grade").notNull(),
  birthYear: integer("birth_year").notNull(),
  interestArea: text("interest_area").notNull(),
  motivation: text("motivation").notNull(),
  experience: text("experience").notNull(),
  problemAwareness: text("problem_awareness").notNull(),
  expectation: text("expectation").notNull(),
  privacyConsent: boolean("privacy_consent").notNull(),
  // Legacy MVP1 status (still used by /admin/applications PATCH).
  // `status` 컬럼은 2026-08-11 에 제거했다(이슈 #4).
  //
  // 단계(`applicationStatus`)와 결과(`finalDecision`)를 한 열거형에 섞고 있었다.
  // `/final-decision` 이 결과만 갱신하고 이건 그대로 둬서, 합격 처리한 지원서가
  // 목록·대시보드에서 계속 "제출 완료" 로 보였다. 두 축을 갈라 각각 쓰는 주체를
  // 하나로 두는 것으로 대신한다.
  // MVP2 lifecycle status.
  applicationStatus: text("application_status")
    .notNull()
    .default("submitted")
    .$type<ApplicationLifecycleStatus>(),
  // MVP2 final decision.
  finalDecision: text("final_decision")
    .notNull()
    .default("pending")
    .$type<FinalDecision>(),
  adminNote: text("admin_note"),
  // 유입 경로(설계 08 §6) — "처음 어디서 알게 됐나"(하나)·세부(직접 입력)·접한 곳 전부(복수).
  // 채널별 지원·면접·합격·전환 수를 세는 원자료다. 이 칸 이전 지원서는 비어 있다.
  referralSource: text("referral_source").$type<ReferralSource>(),
  referralDetail: text("referral_detail"),
  referralSources: text("referral_sources").array().notNull().default([]).$type<ReferralSource[]>(),
  // 어느 모집 공고에 낸 지원서인가(설계 08). 공고 이전 지원서는 비어 있다.
  recruitmentId: integer("recruitment_id").references(() => recruitmentsTable.id, {
    onDelete: "restrict",
  }),
  // 지원하며 만든 계정(설계 10 §2). 옛 지원서·계정 없이 낸 지원서는 비어 있다.
  // 불합격 계정을 지우면(정기 작업) 연결만 풀린다.
  userId: integer("user_id").references(() => usersTable.id, { onDelete: "set null" }),
  // 최종 결정(합격·불합격·철회…)이 마지막으로 내려진 때. 불합격·철회 계정 삭제 기한의 기준.
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  submittedAt: timestamp("submitted_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type Application = typeof applicationsTable.$inferSelect;
export type InsertApplication = typeof applicationsTable.$inferInsert;
