import { and, eq, inArray, sql } from "drizzle-orm";
import {
  db,
  interviewAvailabilityTable,
  interviewInterviewersTable,
  interviewSlotsTable,
  interviewsTable,
  type Recruitment,
} from "@workspace/db";

/**
 * 면접 시간 표(설계 11 §3). 공고의 면접 기간 × 하루 시간대 × 한 칸 길이로 칸을 자른다(서울 시간).
 * 칸은 시작 시각(ISO)으로 부른다.
 */
export function gridCells(rec: Pick<Recruitment, "interviewStartOn" | "interviewEndOn" | "interviewDayStart" | "interviewDayEnd" | "interviewSlotMin">) {
  if (!rec.interviewStartOn || !rec.interviewEndOn) return { days: [] as string[], times: [] as string[], cells: [] as Date[] };
  const days: string[] = [];
  const start = new Date(`${rec.interviewStartOn}T00:00:00+09:00`);
  const end = new Date(`${rec.interviewEndOn}T00:00:00+09:00`);
  for (let t = start.getTime(); t <= end.getTime() && days.length < 62; t += 86_400_000) {
    days.push(new Date(t).toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" }));
  }
  const step = Math.max(5, rec.interviewSlotMin);
  const [sh, sm] = rec.interviewDayStart.split(":").map(Number);
  const [eh, em] = rec.interviewDayEnd.split(":").map(Number);
  const times: string[] = [];
  for (let m = sh * 60 + sm; m + step <= eh * 60 + em; m += step) {
    times.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  }
  const cells: Date[] = [];
  for (const d of days) for (const t of times) cells.push(new Date(`${d}T${t}:00+09:00`));
  return { days, times, cells };
}

/** 칸마다 되는 사람(user id 목록). */
export async function availabilityByCell(recruitmentId: number) {
  const rows = await db
    .select({ userId: interviewAvailabilityTable.userId, startsAt: interviewAvailabilityTable.startsAt })
    .from(interviewAvailabilityTable)
    .where(eq(interviewAvailabilityTable.recruitmentId, recruitmentId));
  const m = new Map<string, number[]>();
  for (const r of rows) {
    const k = r.startsAt.toISOString();
    m.set(k, [...(m.get(k) ?? []), r.userId]);
  }
  return m;
}

/** 예약으로 세는 면접 상태. 취소·미정은 자리를 차지하지 않는다. */
export const HOLDS = ["scheduled", "completed", "no_show"] as const;

/** 칸 시작 시각별 예약 수(그 공고의 면접 칸 기준). */
export async function bookingsByCell(recruitmentId: number) {
  const rows = await db
    .select({ startsAt: interviewSlotsTable.startsAt, capacity: interviewSlotsTable.capacity, n: sql<number>`count(${interviewsTable.id})::int` })
    .from(interviewSlotsTable)
    .leftJoin(interviewsTable, and(eq(interviewsTable.slotId, interviewSlotsTable.id), inArray(interviewsTable.status, [...HOLDS])))
    .where(eq(interviewSlotsTable.recruitmentId, recruitmentId))
    .groupBy(interviewSlotsTable.id);
  const m = new Map<string, { taken: number; capacity: number }>();
  for (const r of rows) {
    const k = r.startsAt.toISOString();
    const cur = m.get(k) ?? { taken: 0, capacity: 0 };
    m.set(k, { taken: cur.taken + r.n, capacity: cur.capacity + r.capacity });
  }
  return m;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * 예약한 칸에 되는 사람 전원을 그 면접의 면접관으로(auto). 칸을 바꾸면 auto 는 새로 잡고,
 * 스스로 붙은(joined) 사람은 그대로 둔다.
 */
export async function assignInterviewers(tx: Tx, applicationId: number, recruitmentId: number, startsAt: Date) {
  await tx
    .delete(interviewInterviewersTable)
    .where(and(eq(interviewInterviewersTable.applicationId, applicationId), eq(interviewInterviewersTable.source, "auto")));
  const avail = await tx
    .select({ userId: interviewAvailabilityTable.userId })
    .from(interviewAvailabilityTable)
    .where(and(eq(interviewAvailabilityTable.recruitmentId, recruitmentId), eq(interviewAvailabilityTable.startsAt, startsAt)));
  if (avail.length) {
    await tx
      .insert(interviewInterviewersTable)
      .values(avail.map((a) => ({ applicationId, userId: a.userId, source: "auto" as const })))
      .onConflictDoNothing();
  }
}

export async function clearAutoInterviewers(tx: Tx, applicationId: number) {
  await tx
    .delete(interviewInterviewersTable)
    .where(and(eq(interviewInterviewersTable.applicationId, applicationId), eq(interviewInterviewersTable.source, "auto")));
}
