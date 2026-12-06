import { pgTable, serial, integer, text, timestamp, date, boolean, index, unique } from "drizzle-orm/pg-core";
import { usersTable } from "./users";
import { opsProjectsTable } from "./ops-projects";

/**
 * 연락처록과 현황표 (설계 09 §7).
 *
 * 연락처록(contacts)은 **프로젝트가 끝나도 남는다** — 학생회·플랫폼·기관 연락처는 다음 기수에
 * 다시 쓴다. 현황표(trackers)는 운영 프로젝트마다 생기고, 그 행(tracker_items)이 연락처록의
 * 대상을 가리키며 "이번에 어디까지 했나" 만 담는다. 그래서 상태는 프로젝트마다 새로 시작하고
 * 연락처는 계속 쌓인다.
 */
export const CONTACT_KINDS = [
  "platform",          // 대학생 대외활동 플랫폼
  "it_community",      // IT 특화 커뮤니티
  "curation",          // IT 동아리 큐레이션
  "everytime",         // 대학 에브리타임
  "student_council",   // 단과대·학과 학생회
  "university_office", // 대학 유관 기관
  "sns",               // SNS 채널
  "network",           // 인적 네트워크·타 동아리
  "other",
] as const;
export type ContactKind = (typeof CONTACT_KINDS)[number];
export const PRIORITIES = ["P0", "P1", "P2"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const contactsTable = pgTable(
  "contacts",
  {
    id: serial("id").primaryKey(),
    kind: text("kind").notNull().$type<ContactKind>(),
    name: text("name").notNull(),
    university: text("university"),
    campus: text("campus"),
    department: text("department"),
    priority: text("priority").$type<Priority>(),
    // 연락 수단(인스타그램 DM·이메일·카카오 채널·홈페이지·전화 …)과 값. 자유 입력.
    contactMethod: text("contact_method"),
    contactValue: text("contact_value"),
    url: text("url"),
    notes: text("notes").notNull().default(""),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("contacts_kind_idx").on(t.kind),
    // 같은 구분 안에서 이름(+대학·학과)이 같으면 같은 대상 — 템플릿이 두 번 넣지 않게.
    // 대학·학과가 빈 플랫폼도 겹치면 막아야 하므로 NULL 을 같은 값으로 본다(PG15+).
    unique("contacts_identity_uq").on(t.kind, t.name, t.university, t.department).nullsNotDistinct(),
  ],
);
export type Contact = typeof contactsTable.$inferSelect;

export const trackersTable = pgTable(
  "trackers",
  {
    id: serial("id").primaryKey(),
    projectId: integer("project_id").notNull().references(() => opsProjectsTable.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    // 상태 단계(순서대로). 첫 단계가 새 행의 기본값.
    statuses: text("statuses").array().notNull(),
    // 이 중 무엇을 "끝" 으로 셀까 — 진행률 = 끝난 행 / 전체.
    doneStatuses: text("done_statuses").array().notNull().default([]),
    // 행마다 체크할 단계(예: 에브리타임 1차·2차·마감). 없으면 빈 배열.
    checkpoints: text("checkpoints").array().notNull().default([]),
    // 새 행을 연락처록에서 고를 때 보여줄 구분(없으면 자유 입력만).
    contactKind: text("contact_kind").$type<ContactKind>(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("trackers_project_idx").on(t.projectId)],
);
export type Tracker = typeof trackersTable.$inferSelect;

export const trackerItemsTable = pgTable(
  "tracker_items",
  {
    id: serial("id").primaryKey(),
    trackerId: integer("tracker_id").notNull().references(() => trackersTable.id, { onDelete: "cascade" }),
    // 연락처록의 대상(있으면). 지워져도 행은 남고 label 로 보인다.
    contactId: integer("contact_id").references(() => contactsTable.id, { onDelete: "set null" }),
    label: text("label").notNull(),
    priority: text("priority").$type<Priority>(),
    assigneeId: integer("assignee_id").references(() => usersTable.id, { onDelete: "set null" }),
    status: text("status").notNull(),
    checks: text("checks").array().notNull().default([]),
    date: date("date"),
    linkUrl: text("link_url"),
    note: text("note").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("tracker_items_tracker_idx").on(t.trackerId), index("tracker_items_contact_idx").on(t.contactId)],
);
export type TrackerItem = typeof trackerItemsTable.$inferSelect;
