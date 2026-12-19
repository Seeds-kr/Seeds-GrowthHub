import { Router, type IRouter } from "express";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import {
  db,
  accountRequestsTable,
  ACCOUNT_REQUEST_KINDS,
  ACCOUNT_REQUEST_STATUSES,
  OPS_ROLES,
  peopleProfilesTable,
  usersTable,
  type OpsRole,
} from "@workspace/db";
import { hashPassword, requireOpsRole } from "../lib/auth";
import { audit } from "../lib/audit";
import { createRateLimit } from "../lib/rate-limit";
import { mailAccountRequestResult } from "../lib/recruit-mail";

/**
 * 운영진·멘토 가입 신청(설계 10 §5). 본인이 /join 에서 신청 → 총괄만 수락·거절.
 * 수락 전에는 users 가 아니라 로그인되지 않는다(로그인 화면은 "검토 중" 을 알려 준다 — admin.ts).
 */
const router: IRouter = Router();
// 총괄(program_lead)만. requireOpsRole 은 program_lead 를 언제나 통과시키므로 'program_lead' 로 걸면 총괄만 남는다.
const requireLead = requireOpsRole("program_lead");

const submitLimit = createRateLimit({
  windowMs: 60 * 60_000,
  max: 5,
  message: "신청이 너무 많습니다. 잠시 후 다시 시도해 주세요.",
});

const opt = (max: number) => z.string().trim().max(max).optional().transform((v) => v || null);
const SubmitBody = z
  .object({
    kind: z.enum(ACCOUNT_REQUEST_KINDS),
    name: z.string().trim().min(1).max(100),
    email: z.string().trim().email().max(320),
    password: z.string().min(8).max(200),
    phone: opt(30),
    affiliation: opt(200),
    roleTitle: opt(200),
    bio: opt(5000),
  })
  .strict();

router.post("/account-requests", submitLimit, async (req, res) => {
  const parsed = SubmitBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "입력을 확인해 주세요. 비밀번호는 8자 이상입니다." });
    return;
  }
  const d = parsed.data;
  const email = d.email.toLowerCase();
  const [taken] = await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.email, email)).limit(1);
  if (taken) {
    res.status(409).json({ error: "이미 가입된 이메일입니다. 로그인해 주세요.", code: "email_taken" });
    return;
  }
  const [pending] = await db
    .select({ id: accountRequestsTable.id })
    .from(accountRequestsTable)
    .where(and(eq(accountRequestsTable.email, email), eq(accountRequestsTable.status, "pending")))
    .limit(1);
  if (pending) {
    res.status(409).json({ error: "이미 검토 중인 신청이 있습니다. 총괄 운영진이 확인하면 메일로 알려 드립니다.", code: "already_requested" });
    return;
  }
  const [row] = await db
    .insert(accountRequestsTable)
    .values({
      kind: d.kind,
      name: d.name,
      email,
      passwordHash: await hashPassword(d.password),
      phone: d.phone,
      affiliation: d.affiliation,
      roleTitle: d.roleTitle,
      bio: d.bio,
    })
    .returning({ id: accountRequestsTable.id });
  res.status(201).json({ id: row.id });
});

const shape = (r: typeof accountRequestsTable.$inferSelect) => {
  const { passwordHash: _hash, ...rest } = r;
  return {
    ...rest,
    createdAt: r.createdAt.toISOString(),
    reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
  };
};

router.get("/admin/account-requests", requireLead, async (req, res) => {
  const st = String(req.query.status ?? "pending");
  const where = (ACCOUNT_REQUEST_STATUSES as readonly string[]).includes(st)
    ? eq(accountRequestsTable.status, st as (typeof ACCOUNT_REQUEST_STATUSES)[number])
    : undefined;
  const rows = await db.select().from(accountRequestsTable).where(where).orderBy(desc(accountRequestsTable.id)).limit(200);
  // 멘토 수락 때 이을 수 있는 프로필 — 계정 없는 멘토 프로필.
  const linkable = await db
    .select({ id: peopleProfilesTable.id, name: peopleProfilesTable.name, affiliation: peopleProfilesTable.affiliation })
    .from(peopleProfilesTable)
    .where(and(eq(peopleProfilesTable.kind, "mentor"), isNull(peopleProfilesTable.userId)));
  res.json({ items: rows.map(shape), linkableMentorProfiles: linkable });
});

/** 배지용 — 총괄이 아니면 0. 사람 메뉴 배지가 쓴다. */
router.get("/admin/account-requests/pending-count", requireLead, async (_req, res) => {
  const rows = await db
    .select({ id: accountRequestsTable.id })
    .from(accountRequestsTable)
    .where(eq(accountRequestsTable.status, "pending"));
  res.json({ count: rows.length });
});

const ApproveBody = z
  .object({
    opsRoles: z.array(z.enum(OPS_ROLES)).max(OPS_ROLES.length).optional(),
    // 멘토: 이을 기존 프로필. 없으면 신청 내용으로 새로 만든다.
    profileId: z.number().int().positive().nullable().optional(),
  })
  .strict();

class Refuse extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

router.post("/admin/account-requests/:id/approve", requireLead, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) { res.status(404).json({ error: "Not found" }); return; }
  const parsed = ApproveBody.safeParse(req.body ?? {});
  if (!parsed.success) { res.status(400).json({ error: "입력을 확인해 주세요." }); return; }
  const d = parsed.data;
  try {
    const out = await db.transaction(async (tx) => {
      const [r] = await tx.select().from(accountRequestsTable).where(eq(accountRequestsTable.id, id)).for("update");
      if (!r) throw new Refuse(404, "Not found");
      if (r.status !== "pending" || !r.passwordHash) throw new Refuse(409, "이미 처리된 신청입니다.");
      const [taken] = await tx.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.email, r.email)).limit(1);
      if (taken) throw new Refuse(409, "그사이 같은 이메일로 계정이 생겼습니다. 사람 화면에서 확인해 주세요.");
      const opsRoles: OpsRole[] = r.kind === "admin" ? [...new Set(d.opsRoles ?? [])] : [];
      const [user] = await tx
        .insert(usersTable)
        .values({ name: r.name, email: r.email, passwordHash: r.passwordHash, role: r.kind, isActive: true, opsRoles })
        .returning();
      if (r.kind === "mentor" && d.profileId) {
        const [p] = await tx
          .update(peopleProfilesTable)
          .set({ userId: user.id, updatedAt: new Date() })
          .where(and(eq(peopleProfilesTable.id, d.profileId), eq(peopleProfilesTable.kind, "mentor"), isNull(peopleProfilesTable.userId)))
          .returning({ id: peopleProfilesTable.id });
        if (!p) throw new Refuse(409, "고른 멘토 프로필에 이미 계정이 연결돼 있거나 없는 프로필입니다.");
      } else {
        // 신청 때 쓴 소속·직함·소개로 프로필을 만든다. 공개는 꺼 둔다 — 총괄이 확인하고 켠다.
        await tx.insert(peopleProfilesTable).values({
          kind: r.kind === "admin" ? "staff" : "mentor",
          userId: user.id,
          name: r.name,
          affiliation: r.affiliation,
          roleTitle: r.roleTitle,
          bio: r.bio,
          phone: r.phone,
          isPublic: false,
        });
      }
      await tx
        .update(accountRequestsTable)
        .set({ status: "approved", reviewedBy: req.sessionUser!.id, reviewedAt: new Date(), userId: user.id, passwordHash: null })
        .where(eq(accountRequestsTable.id, id));
      return { r, user, opsRoles };
    });
    audit({ action: "role_change", req, targetType: "user", targetId: out.user.id, after: { role: out.r.kind, opsRoles: out.opsRoles }, note: `가입 신청 #${id} 수락` });
    void mailAccountRequestResult({ email: out.r.email, name: out.r.name, requestId: id, userId: out.user.id }, out.r.kind, true);
    res.json({ ok: true, userId: out.user.id });
  } catch (err) {
    if (err instanceof Refuse) { res.status(err.status).json({ error: err.message }); return; }
    throw err;
  }
});

const RejectBody = z.object({ reason: z.string().trim().max(1000).optional() }).strict();

router.post("/admin/account-requests/:id/reject", requireLead, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) { res.status(404).json({ error: "Not found" }); return; }
  const parsed = RejectBody.safeParse(req.body ?? {});
  if (!parsed.success) { res.status(400).json({ error: "입력을 확인해 주세요." }); return; }
  const [r] = await db
    .update(accountRequestsTable)
    .set({
      status: "rejected",
      reviewedBy: req.sessionUser!.id,
      reviewedAt: new Date(),
      rejectReason: parsed.data.reason || null,
      passwordHash: null,
    })
    .where(and(eq(accountRequestsTable.id, id), eq(accountRequestsTable.status, "pending")))
    .returning();
  if (!r) { res.status(409).json({ error: "이미 처리됐거나 없는 신청입니다." }); return; }
  void mailAccountRequestResult({ email: r.email, name: r.name, requestId: id }, r.kind, false, r.rejectReason);
  res.json({ ok: true });
});

export default router;
