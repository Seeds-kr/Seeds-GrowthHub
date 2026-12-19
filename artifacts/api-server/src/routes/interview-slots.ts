import { Router, type IRouter } from "express";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import {
  db,
  applicationsTable,
  interviewSlotsTable,
  interviewsTable,
  recruitmentsTable,
} from "@workspace/db";
import { requireOpsRole } from "../lib/auth";

/**
 * 면접 칸 관리(설계 10 §4). 모집 담당이 공고마다 칸을 열고, 서류 합격자가 고른다.
 * 고르기는 routes/applicant.ts.
 */
const requireRecruiting = requireOpsRole("recruiting");
const router: IRouter = Router();
const HOLDS = ["scheduled", "completed", "no_show"] as const;

router.get("/admin/recruitments/:id/interview-slots", requireRecruiting, async (req, res) => {
  const recId = Number(req.params.id);
  if (!Number.isInteger(recId)) { res.status(404).json({ error: "Not found" }); return; }
  const [rec] = await db.select().from(recruitmentsTable).where(eq(recruitmentsTable.id, recId)).limit(1);
  if (!rec) { res.status(404).json({ error: "Not found" }); return; }
  const slots = await db
    .select()
    .from(interviewSlotsTable)
    .where(eq(interviewSlotsTable.recruitmentId, recId))
    .orderBy(asc(interviewSlotsTable.startsAt));
  const ids = slots.map((s) => s.id);
  const bookings = ids.length
    ? await db
        .select({
          slotId: interviewsTable.slotId,
          applicationId: interviewsTable.applicationId,
          status: interviewsTable.status,
          name: applicationsTable.name,
        })
        .from(interviewsTable)
        .innerJoin(applicationsTable, eq(interviewsTable.applicationId, applicationsTable.id))
        .where(and(inArray(interviewsTable.slotId, ids), inArray(interviewsTable.status, [...HOLDS])))
    : [];
  // 서류 합격했는데 아직 시간을 안 고른 사람 — 운영진이 독촉할 대상.
  const waiting = await db
    .select({ id: applicationsTable.id, name: applicationsTable.name })
    .from(applicationsTable)
    .where(
      and(
        eq(applicationsTable.recruitmentId, recId),
        eq(applicationsTable.applicationStatus, "interview"),
        eq(applicationsTable.finalDecision, "pending"),
      ),
    );
  res.json({
    recruitment: {
      id: rec.id,
      title: rec.title,
      interviewLocationOrLink: rec.interviewLocationOrLink,
      interviewChangeCutoffHours: rec.interviewChangeCutoffHours,
    },
    items: slots.map((s) => ({
      id: s.id,
      startsAt: s.startsAt.toISOString(),
      durationMin: s.durationMin,
      capacity: s.capacity,
      locationOrLink: s.locationOrLink,
      note: s.note,
      bookings: bookings
        .filter((b) => b.slotId === s.id)
        .map((b) => ({ applicationId: b.applicationId, name: b.name, status: b.status })),
    })),
    waiting,
  });
});

const Hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const CreateBody = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    from: Hm,
    to: Hm,
    durationMin: z.number().int().min(5).max(240),
    capacity: z.number().int().min(1).max(50).default(1),
    locationOrLink: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

/** 날짜 + 시작~끝을 칸 길이로 잘라 한 번에 만든다(서울 시간). */
router.post("/admin/recruitments/:id/interview-slots", requireRecruiting, async (req, res) => {
  const recId = Number(req.params.id);
  if (!Number.isInteger(recId)) { res.status(404).json({ error: "Not found" }); return; }
  const parsed = CreateBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "입력을 확인해 주세요." }); return; }
  const d = parsed.data;
  const [rec] = await db.select({ id: recruitmentsTable.id }).from(recruitmentsTable).where(eq(recruitmentsTable.id, recId)).limit(1);
  if (!rec) { res.status(404).json({ error: "Not found" }); return; }
  const start = new Date(`${d.date}T${d.from}:00+09:00`);
  const end = new Date(`${d.date}T${d.to}:00+09:00`);
  if (!(end > start)) { res.status(400).json({ error: "끝나는 시각이 시작보다 뒤여야 합니다." }); return; }
  const step = d.durationMin * 60_000;
  const starts: Date[] = [];
  for (let t = start.getTime(); t + step <= end.getTime(); t += step) starts.push(new Date(t));
  if (starts.length === 0) { res.status(400).json({ error: "시간 범위가 칸 길이보다 짧습니다." }); return; }
  if (starts.length > 100) { res.status(400).json({ error: "한 번에 100칸까지 만들 수 있습니다." }); return; }
  const rows = await db
    .insert(interviewSlotsTable)
    .values(
      starts.map((s) => ({
        recruitmentId: recId,
        startsAt: s,
        durationMin: d.durationMin,
        capacity: d.capacity,
        locationOrLink: d.locationOrLink || null,
        createdBy: req.sessionUser!.id,
      })),
    )
    .returning({ id: interviewSlotsTable.id });
  res.status(201).json({ created: rows.length });
});

const PatchBody = z
  .object({
    capacity: z.number().int().min(1).max(50).optional(),
    locationOrLink: z.string().trim().max(500).nullable().optional(),
    note: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

router.patch("/admin/interview-slots/:id", requireRecruiting, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) { res.status(404).json({ error: "Not found" }); return; }
  const parsed = PatchBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "입력을 확인해 주세요." }); return; }
  const d = parsed.data;
  const [slot] = await db.select().from(interviewSlotsTable).where(eq(interviewSlotsTable.id, id)).limit(1);
  if (!slot) { res.status(404).json({ error: "Not found" }); return; }
  const [{ taken }] = await db
    .select({ taken: sql<number>`count(*)::int` })
    .from(interviewsTable)
    .where(and(eq(interviewsTable.slotId, id), inArray(interviewsTable.status, [...HOLDS])));
  if (d.capacity !== undefined && d.capacity < taken) {
    res.status(409).json({ error: `이미 ${taken}명이 고른 칸입니다. 정원을 그보다 줄일 수 없습니다.` });
    return;
  }
  await db.transaction(async (tx) => {
    await tx
      .update(interviewSlotsTable)
      .set({
        ...(d.capacity !== undefined && { capacity: d.capacity }),
        ...(d.locationOrLink !== undefined && { locationOrLink: d.locationOrLink || null }),
        ...(d.note !== undefined && { note: d.note || null }),
      })
      .where(eq(interviewSlotsTable.id, id));
    // 링크를 바꾸면 이미 고른 사람의 면접 기록(지원자·평가자 화면이 읽는 곳)도 같이 바꾼다.
    if (d.locationOrLink !== undefined) {
      let place = d.locationOrLink || null;
      if (!place) {
        const [rec] = await tx
          .select({ v: recruitmentsTable.interviewLocationOrLink })
          .from(recruitmentsTable)
          .where(eq(recruitmentsTable.id, slot.recruitmentId))
          .limit(1);
        place = rec?.v ?? null;
      }
      await tx
        .update(interviewsTable)
        .set({ locationOrLink: place, updatedAt: new Date() })
        .where(eq(interviewsTable.slotId, id));
    }
  });
  res.json({ ok: true });
});

router.delete("/admin/interview-slots/:id", requireRecruiting, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) { res.status(404).json({ error: "Not found" }); return; }
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(interviewsTable)
    .where(eq(interviewsTable.slotId, id));
  if (n > 0) {
    res.status(409).json({ error: "이 시간을 고른 지원자가 있어 지울 수 없습니다. 지원자가 다른 시간으로 옮긴 뒤 지워 주세요." });
    return;
  }
  const del = await db.delete(interviewSlotsTable).where(eq(interviewSlotsTable.id, id)).returning({ id: interviewSlotsTable.id });
  if (!del.length) { res.status(404).json({ error: "Not found" }); return; }
  res.json({ ok: true });
});

export default router;
