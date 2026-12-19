import { Router, type IRouter } from "express";
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import {
  db,
  applicationsTable,
  hasOpsRole,
  interviewAvailabilityTable,
  interviewInterviewersTable,
  interviewSlotsTable,
  interviewsTable,
  recruitmentsTable,
  usersTable,
} from "@workspace/db";
import { requireAdminOrMentor } from "../lib/auth";
import { HOLDS, availabilityByCell, gridCells } from "../lib/interview-grid";

/**
 * 면접관 시간 칠하기(설계 11 §3). 운영진·멘토 누구나 공고의 면접 표에 되는 시간을 칠한다.
 * 칠한 사람이 곧 면접관이고, 되는 사람이 최소 인원 이상인 칸이 서류 합격자에게 열린다.
 */
const router: IRouter = Router();

router.get("/interview-grid/recruitments", requireAdminOrMentor, async (_req, res) => {
  const rows = await db
    .select({
      id: recruitmentsTable.id,
      title: recruitmentsTable.title,
      status: recruitmentsTable.status,
      interviewStartOn: recruitmentsTable.interviewStartOn,
      interviewEndOn: recruitmentsTable.interviewEndOn,
      availabilityDeadline: recruitmentsTable.availabilityDeadline,
    })
    .from(recruitmentsTable)
    .where(isNotNull(recruitmentsTable.interviewStartOn))
    .orderBy(desc(recruitmentsTable.id));
  res.json({ items: rows.map((r) => ({ ...r, availabilityDeadline: r.availabilityDeadline?.toISOString() ?? null })) });
});

const canEditNow = (rec: { availabilityDeadline: Date | null }, user: Parameters<typeof hasOpsRole>[0]) =>
  !rec.availabilityDeadline || rec.availabilityDeadline.getTime() > Date.now() || hasOpsRole(user, "program_lead");

router.get("/interview-grid/:recId", requireAdminOrMentor, async (req, res) => {
  const recId = Number(req.params.recId);
  if (!Number.isInteger(recId)) { res.status(404).json({ error: "Not found" }); return; }
  const [rec] = await db.select().from(recruitmentsTable).where(eq(recruitmentsTable.id, recId)).limit(1);
  if (!rec) { res.status(404).json({ error: "Not found" }); return; }
  const me = req.sessionUser!;
  const { days, times } = gridCells(rec);
  const avail = await availabilityByCell(recId);
  const userIds = [...new Set([...avail.values()].flat())];
  const names = new Map(
    userIds.length
      ? (await db.select({ id: usersTable.id, name: usersTable.name }).from(usersTable).where(inArray(usersTable.id, userIds))).map((u) => [u.id, u.name])
      : [],
  );
  // 예약: 칸 시작 시각 → 지원자·면접관
  const booked = await db
    .select({ startsAt: interviewSlotsTable.startsAt, applicationId: interviewsTable.applicationId, name: applicationsTable.name })
    .from(interviewsTable)
    .innerJoin(interviewSlotsTable, eq(interviewsTable.slotId, interviewSlotsTable.id))
    .innerJoin(applicationsTable, eq(interviewsTable.applicationId, applicationsTable.id))
    .where(and(eq(interviewSlotsTable.recruitmentId, recId), inArray(interviewsTable.status, [...HOLDS])));
  const cells: Record<string, { count: number; names: string[]; mine: boolean; booked: { applicationId: number; name: string }[] }> = {};
  for (const [k, ids] of avail) {
    cells[k] = { count: ids.length, names: ids.map((i) => names.get(i) ?? `#${i}`), mine: ids.includes(me.id), booked: [] };
  }
  for (const b of booked) {
    const k = b.startsAt.toISOString();
    cells[k] ??= { count: 0, names: [], mine: false, booked: [] };
    cells[k].booked.push({ applicationId: b.applicationId, name: b.name });
  }
  res.json({
    recruitment: {
      id: rec.id,
      title: rec.title,
      interviewStartOn: rec.interviewStartOn,
      interviewEndOn: rec.interviewEndOn,
      interviewDayStart: rec.interviewDayStart,
      interviewDayEnd: rec.interviewDayEnd,
      interviewSlotMin: rec.interviewSlotMin,
      minInterviewers: rec.minInterviewers,
      availabilityDeadline: rec.availabilityDeadline?.toISOString() ?? null,
    },
    days,
    times,
    cells,
    canEdit: canEditNow(rec, me),
    people: [...names.values()].length,
  });
});

const MineBody = z.object({ cells: z.array(z.string().datetime({ offset: true })).max(5000) }).strict();

/** 내 되는 시간을 통째로 바꾼다(표에서 칠한 상태 그대로). */
router.put("/interview-grid/:recId/mine", requireAdminOrMentor, async (req, res) => {
  const recId = Number(req.params.recId);
  if (!Number.isInteger(recId)) { res.status(404).json({ error: "Not found" }); return; }
  const parsed = MineBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "입력을 확인해 주세요." }); return; }
  const [rec] = await db.select().from(recruitmentsTable).where(eq(recruitmentsTable.id, recId)).limit(1);
  if (!rec) { res.status(404).json({ error: "Not found" }); return; }
  const me = req.sessionUser!;
  if (!canEditNow(rec, me)) {
    res.status(409).json({ error: "면접 시간 칠하기가 마감됐습니다. 바꾸려면 총괄 운영진에게 말해 주세요.", code: "deadline_passed" });
    return;
  }
  const valid = new Set(gridCells(rec).cells.map((c) => c.toISOString()));
  const want = [...new Set(parsed.data.cells.map((c) => new Date(c).toISOString()))].filter((c) => valid.has(c));
  await db.transaction(async (tx) => {
    await tx
      .delete(interviewAvailabilityTable)
      .where(and(eq(interviewAvailabilityTable.recruitmentId, recId), eq(interviewAvailabilityTable.userId, me.id)));
    if (want.length) {
      await tx
        .insert(interviewAvailabilityTable)
        .values(want.map((c) => ({ recruitmentId: recId, userId: me.id, startsAt: new Date(c) })))
        .onConflictDoNothing();
    }
  });
  res.json({ ok: true, count: want.length });
});

/* ── 그 면접의 면접관 ── */
async function interviewersOf(appId: number) {
  return db
    .select({ userId: interviewInterviewersTable.userId, name: usersTable.name, source: interviewInterviewersTable.source })
    .from(interviewInterviewersTable)
    .innerJoin(usersTable, eq(interviewInterviewersTable.userId, usersTable.id))
    .where(eq(interviewInterviewersTable.applicationId, appId));
}

router.get("/interview-grid/applications/:id/interviewers", requireAdminOrMentor, async (req, res) => {
  const appId = Number(req.params.id);
  if (!Number.isInteger(appId)) { res.status(404).json({ error: "Not found" }); return; }
  res.json({ items: await interviewersOf(appId) });
});

/** 「나도 들어가기」 — 예약된 면접에만. */
router.post("/interview-grid/applications/:id/join", requireAdminOrMentor, async (req, res) => {
  const appId = Number(req.params.id);
  if (!Number.isInteger(appId)) { res.status(404).json({ error: "Not found" }); return; }
  const [iv] = await db.select({ status: interviewsTable.status }).from(interviewsTable).where(eq(interviewsTable.applicationId, appId)).limit(1);
  if (!iv || iv.status !== "scheduled") { res.status(409).json({ error: "예약된 면접이 아닙니다." }); return; }
  await db.insert(interviewInterviewersTable).values({ applicationId: appId, userId: req.sessionUser!.id, source: "joined" }).onConflictDoNothing();
  res.json({ items: await interviewersOf(appId) });
});

/** 「빠지기」 — 마지막 한 명은 빠질 수 없다. */
router.delete("/interview-grid/applications/:id/join", requireAdminOrMentor, async (req, res) => {
  const appId = Number(req.params.id);
  if (!Number.isInteger(appId)) { res.status(404).json({ error: "Not found" }); return; }
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(interviewInterviewersTable)
    .where(eq(interviewInterviewersTable.applicationId, appId));
  if (n <= 1) { res.status(409).json({ error: "면접관이 한 명뿐이라 빠질 수 없습니다. 다른 사람이 먼저 들어가야 합니다." }); return; }
  await db
    .delete(interviewInterviewersTable)
    .where(and(eq(interviewInterviewersTable.applicationId, appId), eq(interviewInterviewersTable.userId, req.sessionUser!.id)));
  res.json({ items: await interviewersOf(appId) });
});

export default router;
