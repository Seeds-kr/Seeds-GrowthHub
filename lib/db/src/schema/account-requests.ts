import { pgTable, serial, text, timestamp, integer, index } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

/**
 * 운영진·멘토 가입 신청(설계 10 §5). 본인이 /join 에서 신청하고 총괄이 수락·거절한다.
 *
 * 신청은 users 가 아니다 — 수락 전에는 로그인되지 않는다. 수락하면 신청 때 정한
 * 비밀번호 해시로 users 를 만든다. 거절하면 해시를 지운다.
 */
export const ACCOUNT_REQUEST_KINDS = ["admin", "mentor"] as const;
export type AccountRequestKind = (typeof ACCOUNT_REQUEST_KINDS)[number];
export const ACCOUNT_REQUEST_STATUSES = ["pending", "approved", "rejected"] as const;
export type AccountRequestStatus = (typeof ACCOUNT_REQUEST_STATUSES)[number];

export const accountRequestsTable = pgTable(
  "account_requests",
  {
    id: serial("id").primaryKey(),
    kind: text("kind").notNull().$type<AccountRequestKind>(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    passwordHash: text("password_hash"),
    phone: text("phone"),
    affiliation: text("affiliation"),
    roleTitle: text("role_title"),
    bio: text("bio"),
    status: text("status").notNull().default("pending").$type<AccountRequestStatus>(),
    reviewedBy: integer("reviewed_by").references(() => usersTable.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    rejectReason: text("reject_reason"),
    // 수락해 만든 계정.
    userId: integer("user_id").references(() => usersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("account_requests_status_idx").on(t.status), index("account_requests_email_idx").on(t.email)],
);

export type AccountRequest = typeof accountRequestsTable.$inferSelect;
