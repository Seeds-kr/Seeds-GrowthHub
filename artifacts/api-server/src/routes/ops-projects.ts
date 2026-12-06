import { Router, type IRouter } from "express";
import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import {
  db,
  opsProjectsTable,
  opsTasksTable,
  usersTable,
  recruitmentsTable,
  meetingsTable,
  documentsTable,
  anchoredDate,
  OPS_PROJECT_STATUSES,
  type OpsProject,
} from "@workspace/db";
import { requireAdmin } from "../lib/auth";
import { OPS_PROJECT_TEMPLATES, BLANK_LABELS, findTemplate } from "../lib/ops-project-templates";
import { createTrackersFromTemplate } from "./trackers";

/**
 * 운영 프로젝트 (설계 09). 할 일은 ops_tasks 를 그대로 쓴다 — 작업 보드가 모든 프로젝트의
 * 할 일을 모아 보는 화면이 된다. 여기는 묶음(기간·책임자·템플릿)과 기준일 날짜 계산만 맡는다.
 */
const router: IRouter = Router();
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");

const labels = (p: Pick<OpsProject, "templateKey">) => {
  const t = findTemplate(p.templateKey);
  return t ? { startLabel: t.startLabel, endLabel: t.endLabel } : BLANK_LABELS;
};

/** 기준일에 묶인 할 일의 날짜를 다시 계산한다. 기준일을 옮기면 할 일이 같이 움직인다. */
export async function recomputeDue(projectId: number) {
  const [p] = await db.select().from(opsProjectsTable).where(eq(opsProjectsTable.id, projectId)).limit(1);
  if (!p) return;
  const tasks = await db
    .select({ id: opsTasksTable.id, anchor: opsTasksTable.dueAnchor, offset: opsTasksTable.dueOffsetDays })
    .from(opsTasksTable)
    .where(and(eq(opsTasksTable.projectId, projectId), isNotNull(opsTasksTable.dueAnchor)));
  for (const t of tasks) {
    await db
      .update(opsTasksTable)
      .set({ dueDate: anchoredDate(p, t.anchor!, t.offset ?? 0), updatedAt: new Date() })
      .where(eq(opsTasksTable.id, t.id));
  }
}

async function applyTemplate(p: OpsProject, key: string, userId: number) {
  const t = findTemplate(key);
  if (!t) return 0;
  // 현황표도 함께(설계 09 §7). 연락처록에 없는 대상은 넣고 연결한다.
  if (t.trackers?.length) await createTrackersFromTemplate(p.id, t.trackers);
  if (t.tasks.length === 0) return 0;
  await db.insert(opsTasksTable).values(
    t.tasks.map((x) => ({
      title: x.title,
      priority: x.priority ?? "medium",
      projectId: p.id,
      dueAnchor: x.anchor,
      dueOffsetDays: x.offset,
      dueDate: anchoredDate(p, x.anchor, x.offset),
      createdBy: userId,
    })),
  );
  return t.tasks.length;
}

router.get("/admin/ops-project-templates", requireAdmin, (_req, res) => {
  res.json({
    items: OPS_PROJECT_TEMPLATES.map(({ tasks, trackers, ...t }) => ({ ...t, taskCount: tasks.length, trackerCount: trackers?.length ?? 0 })),
  });
});

router.get("/admin/ops-projects", requireAdmin, async (_req, res) => {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
  const open = sql`${opsTasksTable.status} not in ('done','canceled')`;
  const rows = await db
    .select({
      p: opsProjectsTable,
      ownerName: usersTable.name,
      total: sql<number>`count(${opsTasksTable.id}) filter (where ${opsTasksTable.status} <> 'canceled')::int`,
      done: sql<number>`count(${opsTasksTable.id}) filter (where ${opsTasksTable.status} = 'done')::int`,
      overdue: sql<number>`count(${opsTasksTable.id}) filter (where ${open} and ${opsTasksTable.dueDate} < ${today})::int`,
      nextDue: sql<string | null>`min(${opsTasksTable.dueDate}) filter (where ${open} and ${opsTasksTable.dueDate} >= ${today})`,
    })
    .from(opsProjectsTable)
    .leftJoin(usersTable, eq(usersTable.id, opsProjectsTable.ownerId))
    .leftJoin(opsTasksTable, eq(opsTasksTable.projectId, opsProjectsTable.id))
    .groupBy(opsProjectsTable.id, usersTable.name)
    .orderBy(asc(sql`case ${opsProjectsTable.status} when 'active' then 0 when 'planning' then 1 when 'done' then 2 else 3 end`), desc(opsProjectsTable.id));
  res.json({
    items: rows.map(({ p, ownerName, ...c }) => ({
      ...p,
      ...labels(p),
      ownerName: ownerName ?? null,
      counts: { total: c.total, done: c.done, overdue: c.overdue },
      nextDue: c.nextDue ?? null,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    })),
  });
});

router.get("/admin/ops-projects/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) { res.status(404).json({ error: "Not found" }); return; }
  const [row] = await db
    .select({ p: opsProjectsTable, ownerName: usersTable.name, recruitmentTitle: recruitmentsTable.title })
    .from(opsProjectsTable)
    .leftJoin(usersTable, eq(usersTable.id, opsProjectsTable.ownerId))
    .leftJoin(recruitmentsTable, eq(recruitmentsTable.id, opsProjectsTable.recruitmentId))
    .where(eq(opsProjectsTable.id, id))
    .limit(1);
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  const tasks = await db
    .select({ t: opsTasksTable, assigneeName: usersTable.name })
    .from(opsTasksTable)
    .leftJoin(usersTable, eq(usersTable.id, opsTasksTable.assigneeId))
    .where(eq(opsTasksTable.projectId, id))
    .orderBy(sql`${opsTasksTable.dueDate} asc nulls last`, asc(opsTasksTable.id));
  // 관련 회의·문서(설계 09 §8) — 회의는 최근 것부터, 문서는 고친 순.
  const meetings = await db
    .select({ id: meetingsTable.id, title: meetingsTable.title, meetingType: meetingsTable.meetingType, meetingDate: meetingsTable.meetingDate })
    .from(meetingsTable)
    .where(eq(meetingsTable.opsProjectId, id))
    .orderBy(desc(meetingsTable.meetingDate));
  const documents = await db
    .select({ id: documentsTable.id, title: documentsTable.title, docType: documentsTable.docType, updatedAt: documentsTable.updatedAt })
    .from(documentsTable)
    .where(and(eq(documentsTable.opsProjectId, id), isNull(documentsTable.archivedAt)))
    .orderBy(desc(documentsTable.updatedAt));
  res.json({
    ...row.p,
    ...labels(row.p),
    meetings: meetings.map((m) => ({ ...m, meetingDate: m.meetingDate.toISOString() })),
    documents: documents.map((d) => ({ ...d, updatedAt: d.updatedAt.toISOString() })),
    ownerName: row.ownerName ?? null,
    recruitmentTitle: row.recruitmentTitle ?? null,
    createdAt: row.p.createdAt.toISOString(),
    updatedAt: row.p.updatedAt.toISOString(),
    tasks: tasks.map(({ t, assigneeName }) => ({
      ...t,
      assigneeName: assigneeName ?? null,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
    })),
  });
});

const Body = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(8000).optional(),
    status: z.enum(OPS_PROJECT_STATUSES).optional(),
    ownerId: z.number().int().positive().nullable().optional(),
    startDate: Day.nullable().optional(),
    endDate: Day.nullable().optional(),
    recruitmentId: z.number().int().positive().nullable().optional(),
    templateKey: z.string().max(60).nullable().optional(),
  })
  .strict();

/** 모집 공고를 연결했는데 날짜를 비웠으면 공고의 시작·마감(서울 날짜)을 가져온다. */
async function datesFromRecruitment(recruitmentId: number | null | undefined) {
  if (!recruitmentId) return null;
  const [r] = await db
    .select({ opensAt: recruitmentsTable.opensAt, closesAt: recruitmentsTable.closesAt })
    .from(recruitmentsTable)
    .where(eq(recruitmentsTable.id, recruitmentId))
    .limit(1);
  if (!r) return undefined;
  const d = (x: Date | null) => (x ? x.toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" }) : null);
  return { startDate: d(r.opensAt), endDate: d(r.closesAt) };
}

router.post("/admin/ops-projects", requireAdmin, async (req, res) => {
  const parsed = Body.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "입력을 확인해 주세요.", details: parsed.error.issues.slice(0, 5) }); return; }
  const d = parsed.data;
  if (d.templateKey && !findTemplate(d.templateKey)) { res.status(400).json({ error: "없는 템플릿입니다." }); return; }
  const fromRec = await datesFromRecruitment(d.recruitmentId);
  if (fromRec === undefined) { res.status(400).json({ error: "없는 모집 공고입니다." }); return; }
  const startDate = d.startDate ?? fromRec?.startDate ?? null;
  const endDate = d.endDate ?? fromRec?.endDate ?? null;
  if (startDate && endDate && endDate < startDate) { res.status(400).json({ error: "종료일이 시작일보다 앞입니다." }); return; }
  const [p] = await db
    .insert(opsProjectsTable)
    .values({
      title: d.title,
      description: d.description ?? "",
      status: d.status ?? "planning",
      ownerId: d.ownerId ?? null,
      startDate,
      endDate,
      recruitmentId: d.recruitmentId ?? null,
      templateKey: d.templateKey ?? null,
      createdBy: req.sessionUser!.id,
    })
    .returning();
  const created = d.templateKey ? await applyTemplate(p, d.templateKey, req.sessionUser!.id) : 0;
  res.status(201).json({ ...p, ...labels(p), createdTasks: created });
});

router.patch("/admin/ops-projects/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) { res.status(404).json({ error: "Not found" }); return; }
  const parsed = Body.partial().strict().safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "입력을 확인해 주세요.", details: parsed.error.issues.slice(0, 5) }); return; }
  const [cur] = await db.select().from(opsProjectsTable).where(eq(opsProjectsTable.id, id)).limit(1);
  if (!cur) { res.status(404).json({ error: "Not found" }); return; }
  const d = parsed.data;
  if (d.templateKey && !findTemplate(d.templateKey)) { res.status(400).json({ error: "없는 템플릿입니다." }); return; }
  const startDate = d.startDate !== undefined ? d.startDate : cur.startDate;
  const endDate = d.endDate !== undefined ? d.endDate : cur.endDate;
  if (startDate && endDate && endDate < startDate) { res.status(400).json({ error: "종료일이 시작일보다 앞입니다." }); return; }
  const [p] = await db
    .update(opsProjectsTable)
    .set({ ...d, updatedAt: new Date() })
    .where(eq(opsProjectsTable.id, id))
    .returning();
  if (startDate !== cur.startDate || endDate !== cur.endDate) await recomputeDue(id);
  res.json({ ...p, ...labels(p) });
});

router.post("/admin/ops-projects/:id/apply-template", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const key = String(req.body?.templateKey ?? "");
  const [p] = await db.select().from(opsProjectsTable).where(eq(opsProjectsTable.id, id)).limit(1);
  if (!p) { res.status(404).json({ error: "Not found" }); return; }
  if (!findTemplate(key)) { res.status(400).json({ error: "없는 템플릿입니다." }); return; }
  const created = await applyTemplate(p, key, req.sessionUser!.id);
  if (!p.templateKey) await db.update(opsProjectsTable).set({ templateKey: key, updatedAt: new Date() }).where(eq(opsProjectsTable.id, id));
  res.status(201).json({ createdTasks: created });
});

// 할 일이 있으면 지우지 않는다 — 할 일과 그 기록을 잃는다. '보관' 으로 대신한다.
router.delete("/admin/ops-projects/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) { res.status(404).json({ error: "Not found" }); return; }
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(opsTasksTable).where(eq(opsTasksTable.projectId, id));
  if (n > 0) { res.status(409).json({ error: `할 일 ${n}개가 있는 프로젝트는 지울 수 없습니다. 보관해 주세요.` }); return; }
  const del = await db.delete(opsProjectsTable).where(eq(opsProjectsTable.id, id)).returning({ id: opsProjectsTable.id });
  if (!del.length) { res.status(404).json({ error: "Not found" }); return; }
  res.json({ ok: true });
});

export default router;
