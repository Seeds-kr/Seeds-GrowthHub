import { Router, type IRouter } from "express";
import { and, asc, desc, eq, gt, inArray, sql } from "drizzle-orm";
import {
  db,
  applicationsTable,
  interviewSlotsTable,
  interviewsTable,
  recruitmentsTable,
  studentsTable,
} from "@workspace/db";
import { requireApplicant } from "../lib/auth";
import { mailInterviewBooked, PURGE_DAYS } from "../lib/recruit-mail";

/**
 * 지원자 화면(설계 10 §2·§4). 지원하며 만든 계정으로 자기 지원서만 본다.
 *
 * 면접 칸 목록에는 남은 자리만 보이고 장소·링크는 안 보인다. 링크는 칸을 고른
 * 본인에게만(`/applicant/me` 의 interview) 보인다.
 */
const router: IRouter = Router();

/** 예약으로 세는 면접 상태. 취소·미정은 자리를 차지하지 않는다. */
const HOLDS = ["scheduled", "completed", "no_show"] as const;

async function myApplication(userId: number) {
  const [row] = await db
    .select({ app: applicationsTable, rec: recruitmentsTable })
    .from(applicationsTable)
    .leftJoin(recruitmentsTable, eq(applicationsTable.recruitmentId, recruitmentsTable.id))
    .where(eq(applicationsTable.userId, userId))
    .orderBy(desc(applicationsTable.id))
    .limit(1);
  return row ?? null;
}

const canBook = (app: { applicationStatus: string; finalDecision: string }) =>
  app.finalDecision === "pending" && (app.applicationStatus === "interview" || app.applicationStatus === "interview_scheduled");

async function myInterview(applicationId: number) {
  const [iv] = await db
    .select({ iv: interviewsTable, slot: interviewSlotsTable })
    .from(interviewsTable)
    .leftJoin(interviewSlotsTable, eq(interviewsTable.slotId, interviewSlotsTable.id))
    .where(eq(interviewsTable.applicationId, applicationId))
    .limit(1);
  return iv ?? null;
}

/** 지금 고른 칸을 바꾸거나 취소할 수 있는가 — 칸 시작 cutoff 시간 전까지. */
const changeOpen = (startsAt: Date | null, cutoffHours: number, now = new Date()) =>
  !startsAt || startsAt.getTime() - cutoffHours * 3600_000 > now.getTime();

router.get("/applicant/me", requireApplicant, async (req, res) => {
  const me = req.sessionUser!;
  const row = await myApplication(me.id);
  if (!row) {
    res.json({ name: me.name, email: me.email, application: null, interview: null, canBook: false });
    return;
  }
  const { app, rec } = row;
  const cutoff = rec?.interviewChangeCutoffHours ?? 24;
  const ivRow = await myInterview(app.id);
  const booked = ivRow && ivRow.iv.status === "scheduled" && ivRow.iv.scheduledAt ? ivRow : null;
  const purgeOn =
    app.decidedAt && (app.finalDecision === "rejected" || app.finalDecision === "withdrawn")
      ? new Date(app.decidedAt.getTime() + PURGE_DAYS * 86_400_000).toISOString()
      : null;
  const [converted] = await db
    .select({ id: studentsTable.id })
    .from(studentsTable)
    .where(eq(studentsTable.applicationId, app.id))
    .limit(1);
  res.json({
    name: me.name,
    email: me.email,
    application: {
      id: app.id,
      recruitmentTitle: rec?.title ?? null,
      submittedAt: app.submittedAt.toISOString(),
      stage: app.applicationStatus,
      finalDecision: app.finalDecision,
      decidedAt: app.decidedAt ? app.decidedAt.toISOString() : null,
      purgeOn,
      converted: !!converted,
    },
    interview: booked
      ? {
          startsAt: booked.iv.scheduledAt!.toISOString(),
          durationMin: booked.slot?.durationMin ?? null,
          locationOrLink: booked.iv.locationOrLink,
          slotId: booked.iv.slotId,
          canChange: !!booked.iv.slotId && changeOpen(booked.iv.scheduledAt, cutoff),
          changeCutoffHours: cutoff,
        }
      : null,
    canBook: canBook(app),
  });
});

router.get("/applicant/interview-slots", requireApplicant, async (req, res) => {
  const row = await myApplication(req.sessionUser!.id);
  if (!row || !row.app.recruitmentId || !canBook(row.app)) {
    res.json({ items: [] });
    return;
  }
  const mine = await myInterview(row.app.id);
  const slots = await db
    .select({
      id: interviewSlotsTable.id,
      startsAt: interviewSlotsTable.startsAt,
      durationMin: interviewSlotsTable.durationMin,
      capacity: interviewSlotsTable.capacity,
      taken: sql<number>`(select count(*)::int from ${interviewsTable} i where i.slot_id = "interview_slots"."id" and i.status in ('scheduled','completed','no_show'))`,
    })
    .from(interviewSlotsTable)
    .where(and(eq(interviewSlotsTable.recruitmentId, row.app.recruitmentId), gt(interviewSlotsTable.startsAt, new Date())))
    .orderBy(asc(interviewSlotsTable.startsAt));
  const mySlot = mine && mine.iv.status === "scheduled" ? mine.iv.slotId : null;
  res.json({
    items: slots.map((s) => ({
      id: s.id,
      startsAt: s.startsAt.toISOString(),
      durationMin: s.durationMin,
      remaining: Math.max(0, s.capacity - s.taken),
      mine: s.id === mySlot,
    })),
  });
});

class Refuse extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

router.post("/applicant/interview-slots/:id/book", requireApplicant, async (req, res) => {
  const slotId = Number(req.params.id);
  if (!Number.isInteger(slotId)) { res.status(404).json({ error: "Not found" }); return; }
  const me = req.sessionUser!;
  const row = await myApplication(me.id);
  if (!row || !row.app.recruitmentId || !canBook(row.app)) {
    res.status(409).json({ error: "지금은 면접 시간을 고를 수 없습니다.", code: "not_bookable" });
    return;
  }
  const { app, rec } = row;
  const cutoff = rec?.interviewChangeCutoffHours ?? 24;
  try {
    const booked = await db.transaction(async (tx) => {
      // 칸 행을 잠그고 센다 — 마지막 한 자리를 두 사람이 동시에 고르지 못하게.
      const [slot] = await tx
        .select()
        .from(interviewSlotsTable)
        .where(eq(interviewSlotsTable.id, slotId))
        .for("update");
      if (!slot || slot.recruitmentId !== app.recruitmentId) throw new Refuse(404, "not_found", "없는 면접 시간입니다.");
      if (slot.startsAt.getTime() <= Date.now()) throw new Refuse(409, "slot_past", "이미 지난 시간입니다.");

      const [cur] = await tx.select().from(interviewsTable).where(eq(interviewsTable.applicationId, app.id)).limit(1);
      if (cur && cur.status === "scheduled" && cur.slotId === slotId) return { slot, same: true };
      if (cur && cur.status === "scheduled" && cur.slotId && !changeOpen(cur.scheduledAt, cutoff)) {
        throw new Refuse(409, "change_closed", `면접 시작 ${cutoff}시간 전부터는 시간을 바꿀 수 없습니다. 운영진에게 연락해 주세요.`);
      }
      const [{ taken }] = await tx
        .select({ taken: sql<number>`count(*)::int` })
        .from(interviewsTable)
        .where(and(eq(interviewsTable.slotId, slotId), inArray(interviewsTable.status, [...HOLDS])));
      if (taken >= slot.capacity) throw new Refuse(409, "slot_full", "방금 다른 분이 이 시간을 골랐습니다. 다른 시간을 골라 주세요.");

      const place = slot.locationOrLink ?? rec?.interviewLocationOrLink ?? null;
      const now = new Date();
      await tx
        .insert(interviewsTable)
        .values({ applicationId: app.id, slotId, scheduledAt: slot.startsAt, locationOrLink: place, status: "scheduled" })
        .onConflictDoUpdate({
          target: interviewsTable.applicationId,
          set: { slotId, scheduledAt: slot.startsAt, locationOrLink: place, status: "scheduled", updatedAt: now },
        });
      await tx
        .update(applicationsTable)
        .set({ applicationStatus: "interview_scheduled", updatedAt: now })
        .where(eq(applicationsTable.id, app.id));
      return { slot, place, same: false };
    });
    if (!booked.same) {
      void mailInterviewBooked(
        { email: me.email, name: me.name, applicationId: app.id, userId: me.id },
        booked.slot.startsAt,
        booked.slot.durationMin,
        booked.place ?? null,
      );
    }
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof Refuse) { res.status(err.status).json({ error: err.message, code: err.code }); return; }
    throw err;
  }
});

router.delete("/applicant/interview", requireApplicant, async (req, res) => {
  const row = await myApplication(req.sessionUser!.id);
  if (!row || !canBook(row.app)) { res.status(409).json({ error: "취소할 면접이 없습니다.", code: "not_bookable" }); return; }
  const cutoff = row.rec?.interviewChangeCutoffHours ?? 24;
  const mine = await myInterview(row.app.id);
  if (!mine || mine.iv.status !== "scheduled" || !mine.iv.slotId) {
    res.status(409).json({ error: "취소할 면접이 없습니다.", code: "not_booked" });
    return;
  }
  if (!changeOpen(mine.iv.scheduledAt, cutoff)) {
    res.status(409).json({ error: `면접 시작 ${cutoff}시간 전부터는 취소할 수 없습니다. 운영진에게 연락해 주세요.`, code: "change_closed" });
    return;
  }
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(interviewsTable)
      .set({ slotId: null, scheduledAt: null, locationOrLink: null, status: "not_scheduled", updatedAt: now })
      .where(eq(interviewsTable.applicationId, row.app.id));
    await tx
      .update(applicationsTable)
      .set({ applicationStatus: "interview", updatedAt: now })
      .where(eq(applicationsTable.id, row.app.id));
  });
  res.json({ ok: true });
});

export default router;
