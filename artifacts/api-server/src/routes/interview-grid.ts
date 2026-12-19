import { Router, type IRouter } from "express";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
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
 * 되는 사람이 최소 인원 이상인 칸이 서류 합격자에게 열린다. 칠했다고 면접관이 되지는 않는다 —
 * 예약된 지원자를 보고 스스로 「나도 들어가기」(2026-12-19 사용자 결정, 강제 지정 없음).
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
  const appIds = booked.map((b) => b.applicationId);
  const ivRows = appIds.length
    ? await db
        .select({ applicationId: interviewInterviewersTable.applicationId, userId: interviewInterviewersTable.userId, name: usersTable.name })
        .from(interviewInterviewersTable)
        .innerJoin(usersTable, eq(interviewInterviewersTable.userId, usersTable.id))
        .where(inArray(interviewInterviewersTable.applicationId, appIds))
    : [];
  type Booked = { applicationId: number; name: string; interviewers: { userId: number; name: string }[]; iJoined: boolean };
  const cells: Record<string, { count: number; names: string[]; mine: boolean; booked: Booked[] }> = {};
  for (const [k, ids] of avail) {
    cells[k] = { count: ids.length, names: ids.map((i) => names.get(i) ?? `#${i}`), mine: ids.includes(me.id), booked: [] };
  }
  for (const b of booked) {
    const k = b.startsAt.toISOString();
    cells[k] ??= { count: 0, names: [], mine: false, booked: [] };
    const ivs = ivRows.filter((r) => r.applicationId === b.applicationId).map((r) => ({ userId: r.userId, name: r.name }));
    cells[k].booked.push({ applicationId: b.applicationId, name: b.name, interviewers: ivs, iJoined: ivs.some((x) => x.userId === me.id) });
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

const MineBody = z
  .object({ cells: z.array(z.string().datetime({ offset: true })).max(5000), confirmBooked: z.boolean().optional() })
  .strict();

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
  // 지우는 칸 중 예약이 잡힌 칸 — 경고하고, 그래도 지우면 그 면접에서 나도 빠진다(2026-12-19).
  const before = await db
    .select({ startsAt: interviewAvailabilityTable.startsAt })
    .from(interviewAvailabilityTable)
    .where(and(eq(interviewAvailabilityTable.recruitmentId, recId), eq(interviewAvailabilityTable.userId, me.id)));
  const wantSet = new Set(want);
  const removed = before.map((b) => b.startsAt).filter((d) => !wantSet.has(d.toISOString()));
  const hit = removed.length
    ? await db
        .select({ startsAt: interviewSlotsTable.startsAt, applicationId: interviewsTable.applicationId, name: applicationsTable.name })
        .from(interviewsTable)
        .innerJoin(interviewSlotsTable, eq(interviewsTable.slotId, interviewSlotsTable.id))
        .innerJoin(applicationsTable, eq(interviewsTable.applicationId, applicationsTable.id))
        .where(and(eq(interviewSlotsTable.recruitmentId, recId), inArray(interviewSlotsTable.startsAt, removed), inArray(interviewsTable.status, [...HOLDS])))
    : [];
  if (hit.length && !parsed.data.confirmBooked) {
    res.status(409).json({
      error: "지우려는 시간에 예약된 면접이 있습니다.",
      code: "booked_cells",
      items: hit.map((h) => ({ startsAt: h.startsAt.toISOString(), applicationId: h.applicationId, name: h.name })),
    });
    return;
  }
  await db.transaction(async (tx) => {
    if (hit.length) {
      await tx
        .delete(interviewInterviewersTable)
        .where(and(eq(interviewInterviewersTable.userId, me.id), inArray(interviewInterviewersTable.applicationId, hit.map((h) => h.applicationId))));
    }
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
  res.json({ ok: true, count: want.length, leftInterviews: hit.length });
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

/** 「빠지기」 — 자원해서 들어간 것이니 언제든 빠질 수 있다. 면접관 0명은 화면이 '면접관 없음'으로 알린다. */
router.delete("/interview-grid/applications/:id/join", requireAdminOrMentor, async (req, res) => {
  const appId = Number(req.params.id);
  if (!Number.isInteger(appId)) { res.status(404).json({ error: "Not found" }); return; }
  await db
    .delete(interviewInterviewersTable)
    .where(and(eq(interviewInterviewersTable.applicationId, appId), eq(interviewInterviewersTable.userId, req.sessionUser!.id)));
  res.json({ items: await interviewersOf(appId) });
});

export default router;
