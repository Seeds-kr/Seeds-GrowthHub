import { Router, type IRouter } from "express";
import { asc, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import {
  db,
  recruitmentsTable,
  applicationsTable,
  studentsTable,
  cohortsTable,
  interviewsTable,
  evaluationAssignmentsTable,
  evaluationsTable,
  isAccepting,
  REFERRAL_SOURCES,
  RECRUITMENT_KINDS,
  RECRUITMENT_STATUSES,
  type Recruitment,
  type Rubric,
} from "@workspace/db";
import { rubricFor } from "../lib/rubric";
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

// 아래 하위 쿼리들은 바깥 표의 칸을 "표"."칸" 으로 직접 쓴다. drizzle 은 조인이 없는 select 에서
// ${table.id} 를 표 이름 없이 "id" 로 내보내는데, 하위 쿼리 안에서는 그게 하위 쿼리 쪽 표의 id 로
// 해석된다(2026-12-06 발견 — 유입 경로 성과의 면접 진출·전환 수가 지원서가 아닌 면접·학생 번호와
// 비교되고 있었다). 조인이 있어도 같은 방식으로 맞춘다.
router.get("/admin/recruitments", requireRecruiting, async (_req, res) => {
  const rows = await db
    .select({
      r: recruitmentsTable,
      cohortName: cohortsTable.name,
      total: sql<number>`(select count(*)::int from ${applicationsTable} a where a.recruitment_id = "recruitments"."id")`,
      pending: sql<number>`(select count(*)::int from ${applicationsTable} a where a.recruitment_id = "recruitments"."id" and a.final_decision = 'pending')`,
      accepted: sql<number>`(select count(*)::int from ${applicationsTable} a where a.recruitment_id = "recruitments"."id" and a.final_decision = 'accepted')`,
      converted: sql<number>`(select count(*)::int from ${applicationsTable} a join ${studentsTable} s on s.application_id = a.id where a.recruitment_id = "recruitments"."id")`,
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
      ...adminExtra(r),
      counts,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    })),
  });
});

/**
 * 유입 경로별 성과(설계 08 §6, 홍보 계획 13-1). 지원서 한 장을 "처음 알게 된 곳" 하나로 센다.
 *   지원 · 면접 진출(면접 기록이 있거나 단계가 면접 이후) · 최종 합격 · 학생 전환
 * "접한 곳 전부"(복수 응답)는 겹치므로 따로 센다(mentions) — 합계가 지원 수와 같지 않다.
 */
router.get("/admin/recruitments/:id/funnel", requireRecruiting, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) { res.status(404).json({ error: "Not found" }); return; }
  const [rec] = await db.select({ id: recruitmentsTable.id }).from(recruitmentsTable).where(eq(recruitmentsTable.id, id)).limit(1);
  if (!rec) { res.status(404).json({ error: "Not found" }); return; }
  const rows = await db
    .select({
      source: applicationsTable.referralSource,
      total: sql<number>`count(*)::int`,
      // 면접 진출 = 면접이 잡혔거나 끝났다 · 면접 단계 평가가 배정됐다 · 단계가 면접 이후다.
      // 단계만 보면 안 된다 — 결과를 정하면 단계가 'final_decision_made' 로 덮여, 면접을 본
      // 합격자가 빠진다(2026-12-06 O12 가 잡음).
      interviewed: sql<number>`count(*) filter (where ${applicationsTable.applicationStatus} in ('interview','interview_scheduled','interview_completed')
        or exists (select 1 from ${interviewsTable} i where i.application_id = "applications"."id" and i.status in ('scheduled','completed','no_show'))
        or exists (select 1 from ${evaluationAssignmentsTable} e where e.application_id = "applications"."id" and e.stage = 'interview'))::int`,
      accepted: sql<number>`count(*) filter (where ${applicationsTable.finalDecision} = 'accepted')::int`,
      converted: sql<number>`count(*) filter (where exists (select 1 from ${studentsTable} s where s.application_id = "applications"."id"))::int`,
    })
    .from(applicationsTable)
    .where(eq(applicationsTable.recruitmentId, id))
    .groupBy(applicationsTable.referralSource);
  const mentionRows = await db.execute(sql`
    select src, count(*)::int as n
    from ${applicationsTable}, unnest(${applicationsTable.referralSources}) as src
    where ${applicationsTable.recruitmentId} = ${id}
    group by src`);
  const mentions = new Map((mentionRows.rows as { src: string; n: number }[]).map((r) => [r.src, r.n]));
  const bySource = new Map(rows.map((r) => [r.source ?? "unknown", r]));
  const zero = { total: 0, interviewed: 0, accepted: 0, converted: 0 };
  const items = [...REFERRAL_SOURCES, "unknown" as const]
    .map((source) => {
      const r = bySource.get(source);
      return {
        source,
        total: r?.total ?? zero.total,
        interviewed: r?.interviewed ?? zero.interviewed,
        accepted: r?.accepted ?? zero.accepted,
        converted: r?.converted ?? zero.converted,
        mentions: mentions.get(source) ?? 0,
      };
    })
    // 응답 없음(unknown)은 실제로 있을 때만 보인다.
    .filter((r) => r.source !== "unknown" || r.total > 0);
  const sum = (k: "total" | "interviewed" | "accepted" | "converted") => items.reduce((a, r) => a + r[k], 0);
  res.json({
    items,
    totals: { total: sum("total"), interviewed: sum("interviewed"), accepted: sum("accepted"), converted: sum("converted") },
  });
});

const DateTime = z.string().datetime({ offset: true }).nullable().optional();
const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional();
const Hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const RubricItemBody = z.object({
  key: z.string().trim().min(1).max(40).regex(/^[A-Za-z][A-Za-z0-9_]*$/),
  label: z.string().trim().min(1).max(40),
  description: z.string().trim().max(300).optional(),
  anchors: z.object({ "1": z.string().max(300).optional(), "3": z.string().max(300).optional(), "5": z.string().max(300).optional() }).optional(),
});
const RubricBody = z.object({ document: z.array(RubricItemBody).min(1).max(12), interview: z.array(RubricItemBody).min(1).max(12) });
const Body = z
  .object({
    title: z.string().trim().min(1).max(200),
    kind: z.enum(RECRUITMENT_KINDS).optional(),
    cohortId: z.number().int().positive().nullable().optional(),
    descriptionMd: z.string().max(20000).nullable().optional(),
    opensAt: DateTime,
    closesAt: DateTime,
    status: z.enum(RECRUITMENT_STATUSES).optional(),
    // 면접(설계 10 §4): 기본 장소·링크와, 지원자가 고른 칸을 바꾸·취소할 수 있는 마감(칸 시작 몇 시간 전).
    interviewLocationOrLink: z.string().trim().max(500).nullable().optional(),
    interviewChangeCutoffHours: z.number().int().min(0).max(24 * 14).optional(),
    // ── 일정·면접·평가(설계 11) ──
    reviewEndsOn: DateOnly,
    docResultOn: DateOnly,
    finalResultOn: DateOnly,
    interviewStartOn: DateOnly,
    interviewEndOn: DateOnly,
    interviewDayStart: Hm.optional(),
    interviewDayEnd: Hm.optional(),
    interviewSlotMin: z.number().int().min(5).max(120).optional(),
    availabilityDeadline: DateTime,
    minEvaluations: z.number().int().min(1).max(20).optional(),
    minInterviewers: z.number().int().min(1).max(10).optional(),
    rubric: RubricBody.nullable().optional(),
  })
  .strict();

/** 평가가 이미 들어온 단계는 항목을 더하거나 뺄 수 없다(점수가 어긋난다) — 문구만 고친다. */
async function rubricLockError(recId: number, next: Rubric | null | undefined, cur: Recruitment): Promise<string | null> {
  if (next === undefined) return null;
  const before = rubricFor(cur);
  const after = rubricFor({ rubric: next });
  for (const [stage, part] of [["document_review", "document"], ["interview", "interview"]] as const) {
    const a = before[part].map((i) => i.key).sort().join(",");
    const b = after[part].map((i) => i.key).sort().join(",");
    if (a === b) continue;
    const [{ n }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(evaluationsTable)
      .innerJoin(applicationsTable, eq(evaluationsTable.applicationId, applicationsTable.id))
      .where(sql`${applicationsTable.recruitmentId} = ${recId} and ${evaluationsTable.stage} = ${stage}`);
    if (n > 0) return `${part === "document" ? "서류" : "면접"} 평가가 이미 ${n}건 들어와 항목을 더하거나 뺄 수 없습니다. 이름·설명·기준 문장만 고칠 수 있습니다.`;
  }
  return null;
}

/** 일정·면접·평가 칸을 DB 값으로(설계 11). 안 보낸 칸은 건드리지 않는다. */
function scheduleSet(d: z.infer<typeof Body> | Partial<z.infer<typeof Body>>) {
  return {
    ...(d.reviewEndsOn !== undefined && { reviewEndsOn: d.reviewEndsOn }),
    ...(d.docResultOn !== undefined && { docResultOn: d.docResultOn }),
    ...(d.finalResultOn !== undefined && { finalResultOn: d.finalResultOn }),
    ...(d.interviewStartOn !== undefined && { interviewStartOn: d.interviewStartOn }),
    ...(d.interviewEndOn !== undefined && { interviewEndOn: d.interviewEndOn }),
    ...(d.interviewDayStart !== undefined && { interviewDayStart: d.interviewDayStart }),
    ...(d.interviewDayEnd !== undefined && { interviewDayEnd: d.interviewDayEnd }),
    ...(d.interviewSlotMin !== undefined && { interviewSlotMin: d.interviewSlotMin }),
    ...(d.availabilityDeadline !== undefined && { availabilityDeadline: d.availabilityDeadline ? new Date(d.availabilityDeadline) : null }),
    ...(d.minEvaluations !== undefined && { minEvaluations: d.minEvaluations }),
    ...(d.minInterviewers !== undefined && { minInterviewers: d.minInterviewers }),
    ...(d.rubric !== undefined && { rubric: d.rubric }),
  };
}

/** 관리 화면에 돌려줄 일정·면접·평가 칸. */
function adminExtra(r: Recruitment) {
  return {
    interviewLocationOrLink: r.interviewLocationOrLink,
    interviewChangeCutoffHours: r.interviewChangeCutoffHours,
    reviewEndsOn: r.reviewEndsOn,
    docResultOn: r.docResultOn,
    finalResultOn: r.finalResultOn,
    interviewStartOn: r.interviewStartOn,
    interviewEndOn: r.interviewEndOn,
    interviewDayStart: r.interviewDayStart,
    interviewDayEnd: r.interviewDayEnd,
    interviewSlotMin: r.interviewSlotMin,
    availabilityDeadline: iso(r.availabilityDeadline),
    minEvaluations: r.minEvaluations,
    minInterviewers: r.minInterviewers,
    rubric: rubricFor(r),
    rubricCustom: !!r.rubric,
  };
}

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
      interviewLocationOrLink: d.interviewLocationOrLink || null,
      ...(d.interviewChangeCutoffHours !== undefined && { interviewChangeCutoffHours: d.interviewChangeCutoffHours }),
      ...scheduleSet(d),
      // 평가 기준을 안 보내면 가장 최근 공고의 기준을 이어받는다(설계 11 §0 — 지난 공고에서 복사).
      ...(d.rubric === undefined && { rubric: (await db.select({ r: recruitmentsTable.rubric }).from(recruitmentsTable).orderBy(desc(recruitmentsTable.id)).limit(1))[0]?.r ?? null }),
      createdBy: req.sessionUser!.id,
    })
    .returning();
  res.status(201).json({ ...publicShape(row), status: row.status, phase: phase(row), accepting: isAccepting(row), cohortId: row.cohortId, ...adminExtra(row) });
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
  const locked = await rubricLockError(id, d.rubric, cur);
  if (locked) { res.status(409).json({ error: locked, code: "rubric_locked" }); return; }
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
      ...(d.interviewLocationOrLink !== undefined && { interviewLocationOrLink: d.interviewLocationOrLink || null }),
      ...(d.interviewChangeCutoffHours !== undefined && { interviewChangeCutoffHours: d.interviewChangeCutoffHours }),
      ...scheduleSet(d),
      updatedAt: new Date(),
    })
    .where(eq(recruitmentsTable.id, id))
    .returning();
  res.json({ ...publicShape(row), status: row.status, phase: phase(row), accepting: isAccepting(row), cohortId: row.cohortId, ...adminExtra(row) });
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
