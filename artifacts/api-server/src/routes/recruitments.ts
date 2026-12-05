import { Router, type IRouter } from "express";
import { asc, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import {
  db,
  recruitmentsTable,
  applicationsTable,
  studentsTable,
  cohortsTable,
  isAccepting,
  RECRUITMENT_KINDS,
  RECRUITMENT_STATUSES,
  type Recruitment,
} from "@workspace/db";
import { requireOpsRole } from "../lib/auth";

/**
 * 모집 공고 (설계 08).
 *
 * 공개: 지금 받는 공고만 — 지원 화면·모집 화면이 쓴다.
 * 운영진: recruiting 담당 + program_lead. 공고를 만들고 열고 마감한다.
 */
const requireRecruiting = requireOpsRole("recruiting");
const router: IRouter = Router();

const iso = (d: Date | null) => (d ? d.toISOString() : null);

function publicShape(r: Recruitment) {
  return {
    id: r.id,
    title: r.title,
    kind: r.kind,
    descriptionMd: r.descriptionMd,
    opensAt: iso(r.opensAt),
    closesAt: iso(r.closesAt),
  };
}

router.get("/recruitments/open", async (_req, res) => {
  const rows = await db
    .select()
    .from(recruitmentsTable)
    .where(eq(recruitmentsTable.status, "open"))
    .orderBy(asc(recruitmentsTable.closesAt), asc(recruitmentsTable.id));
  res.set("cache-control", "no-store");
  res.json({ items: rows.filter((r) => isAccepting(r)).map(publicShape) });
});

/** 화면에 보일 상태. 'open' 이어도 기간 밖이면 "시작 전"/"기간 끝남" 이다. */
function phase(r: Recruitment, now = new Date()) {
  if (r.status === "draft") return "draft";
  if (r.status === "closed") return "closed";
  if (r.opensAt && now < r.opensAt) return "scheduled";
  if (r.closesAt && now >= r.closesAt) return "ended";
  return "open";
}

router.get("/admin/recruitments", requireRecruiting, async (_req, res) => {
  const rows = await db
    .select({
      r: recruitmentsTable,
      cohortName: cohortsTable.name,
      total: sql<number>`(select count(*)::int from ${applicationsTable} a where a.recruitment_id = ${recruitmentsTable.id})`,
      pending: sql<number>`(select count(*)::int from ${applicationsTable} a where a.recruitment_id = ${recruitmentsTable.id} and a.final_decision = 'pending')`,
      accepted: sql<number>`(select count(*)::int from ${applicationsTable} a where a.recruitment_id = ${recruitmentsTable.id} and a.final_decision = 'accepted')`,
      converted: sql<number>`(select count(*)::int from ${applicationsTable} a join ${studentsTable} s on s.application_id = a.id where a.recruitment_id = ${recruitmentsTable.id})`,
    })
    .from(recruitmentsTable)
    .leftJoin(cohortsTable, eq(recruitmentsTable.cohortId, cohortsTable.id))
    .orderBy(desc(recruitmentsTable.id));
  res.json({
    items: rows.map(({ r, cohortName, ...counts }) => ({
      ...publicShape(r),
      status: r.status,
      phase: phase(r),
      accepting: isAccepting(r),
      cohortId: r.cohortId,
      cohortName: cohortName ?? null,
      counts,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    })),
  });
});

const DateTime = z.string().datetime({ offset: true }).nullable().optional();
const Body = z
  .object({
    title: z.string().trim().min(1).max(200),
    kind: z.enum(RECRUITMENT_KINDS).optional(),
    cohortId: z.number().int().positive().nullable().optional(),
    descriptionMd: z.string().max(20000).nullable().optional(),
    opensAt: DateTime,
    closesAt: DateTime,
    status: z.enum(RECRUITMENT_STATUSES).optional(),
  })
  .strict();

function checkWindow(opensAt?: string | null, closesAt?: string | null) {
  if (opensAt && closesAt && new Date(closesAt) <= new Date(opensAt)) {
    return "마감 시각이 시작 시각보다 뒤여야 합니다.";
  }
  return null;
}

async function cohortExists(id: number | null | undefined) {
  if (!id) return true;
  const [c] = await db.select({ id: cohortsTable.id }).from(cohortsTable).where(eq(cohortsTable.id, id)).limit(1);
  return !!c;
}

router.post("/admin/recruitments", requireRecruiting, async (req, res) => {
  const parsed = Body.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "입력을 확인해 주세요.", details: parsed.error.issues.slice(0, 5) });
    return;
  }
  const d = parsed.data;
  const bad = checkWindow(d.opensAt, d.closesAt);
  if (bad) { res.status(400).json({ error: bad }); return; }
  if (!(await cohortExists(d.cohortId))) { res.status(400).json({ error: "없는 기수입니다." }); return; }
  const [row] = await db
    .insert(recruitmentsTable)
    .values({
      title: d.title,
      kind: d.kind ?? "regular",
      cohortId: d.cohortId ?? null,
      descriptionMd: d.descriptionMd ?? null,
      opensAt: d.opensAt ? new Date(d.opensAt) : null,
      closesAt: d.closesAt ? new Date(d.closesAt) : null,
      status: d.status ?? "draft",
      createdBy: req.sessionUser!.id,
    })
    .returning();
  res.status(201).json({ ...publicShape(row), status: row.status, phase: phase(row), accepting: isAccepting(row), cohortId: row.cohortId });
});

router.patch("/admin/recruitments/:id", requireRecruiting, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) { res.status(404).json({ error: "Not found" }); return; }
  const parsed = Body.partial().strict().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "입력을 확인해 주세요.", details: parsed.error.issues.slice(0, 5) });
    return;
  }
  const [cur] = await db.select().from(recruitmentsTable).where(eq(recruitmentsTable.id, id)).limit(1);
  if (!cur) { res.status(404).json({ error: "Not found" }); return; }
  const d = parsed.data;
  const opensAt = d.opensAt !== undefined ? d.opensAt : iso(cur.opensAt);
  const closesAt = d.closesAt !== undefined ? d.closesAt : iso(cur.closesAt);
  const bad = checkWindow(opensAt, closesAt);
  if (bad) { res.status(400).json({ error: bad }); return; }
  if (d.cohortId !== undefined && !(await cohortExists(d.cohortId))) { res.status(400).json({ error: "없는 기수입니다." }); return; }
  const [row] = await db
    .update(recruitmentsTable)
    .set({
      ...(d.title !== undefined && { title: d.title }),
      ...(d.kind !== undefined && { kind: d.kind }),
      ...(d.cohortId !== undefined && { cohortId: d.cohortId }),
      ...(d.descriptionMd !== undefined && { descriptionMd: d.descriptionMd }),
      ...(d.opensAt !== undefined && { opensAt: d.opensAt ? new Date(d.opensAt) : null }),
      ...(d.closesAt !== undefined && { closesAt: d.closesAt ? new Date(d.closesAt) : null }),
      ...(d.status !== undefined && { status: d.status }),
      updatedAt: new Date(),
    })
    .where(eq(recruitmentsTable.id, id))
    .returning();
  res.json({ ...publicShape(row), status: row.status, phase: phase(row), accepting: isAccepting(row), cohortId: row.cohortId });
});

// 지원서가 하나라도 있으면 지우지 않는다 — 지원서가 어느 모집에 낸 것인지 잃는다. 마감으로 대신한다.
router.delete("/admin/recruitments/:id", requireRecruiting, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) { res.status(404).json({ error: "Not found" }); return; }
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(applicationsTable)
    .where(eq(applicationsTable.recruitmentId, id));
  if (n > 0) {
    res.status(409).json({ error: `지원서 ${n}건이 있는 모집은 지울 수 없습니다. 마감해 주세요.` });
    return;
  }
  const deleted = await db.delete(recruitmentsTable).where(eq(recruitmentsTable.id, id)).returning({ id: recruitmentsTable.id });
  if (deleted.length === 0) { res.status(404).json({ error: "Not found" }); return; }
  res.json({ ok: true });
});

export default router;
