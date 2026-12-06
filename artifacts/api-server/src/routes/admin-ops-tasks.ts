import { Router, type IRouter } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import {
  db,
  opsTasksTable,
  OPS_TASK_STATUSES,
  OPS_TASK_PRIORITIES,
  usersTable,
  meetingsTable,
  opsProjectsTable,
  anchoredDate,
  DUE_ANCHORS,
} from "@workspace/db";
import { requireAdmin } from "../lib/auth";

const router: IRouter = Router();

const CreateTask = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(8000).optional(),
  status: z.enum(OPS_TASK_STATUSES).optional(),
  priority: z.enum(OPS_TASK_PRIORITIES).optional(),
  assigneeId: z.number().int().positive().nullable().optional(),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "dueDate must be YYYY-MM-DD")
    .nullable()
    .optional(),
  sourceMeetingId: z.number().int().positive().nullable().optional(),
  linkedObjectType: z.string().trim().max(40).nullable().optional(),
  linkedObjectId: z.number().int().positive().nullable().optional(),
  // 운영 프로젝트(설계 09)
  projectId: z.number().int().positive().nullable().optional(),
  dueAnchor: z.enum(DUE_ANCHORS).nullable().optional(),
  dueOffsetDays: z.number().int().min(-365).max(365).nullable().optional(),
  resultUrl: z.string().trim().max(2000).nullable().optional(),
});

/**
 * 날짜 규칙: 기준(dueAnchor)을 주면 서버가 프로젝트 기준일로 dueDate 를 계산한다.
 * 날짜를 직접 주면 기준을 푼다 — 둘 다 남으면 기준일을 옮길 때 손으로 정한 날짜가 덮인다.
 * 돌려주는 값: 넣을 칸들, 또는 오류 문구.
 */
async function resolveDue(
  d: { projectId?: number | null; dueAnchor?: string | null; dueOffsetDays?: number | null; dueDate?: string | null },
  current?: { projectId: number | null; dueAnchor: string | null; dueOffsetDays: number | null },
): Promise<Record<string, unknown> | string> {
  const projectId = d.projectId !== undefined ? d.projectId : current?.projectId ?? null;
  if (projectId) {
    const [p] = await db.select({ id: opsProjectsTable.id }).from(opsProjectsTable).where(eq(opsProjectsTable.id, projectId)).limit(1);
    if (!p) return "없는 운영 프로젝트입니다.";
  }
  if (d.dueAnchor) {
    if (!projectId) return "기준일 날짜는 운영 프로젝트의 할 일에만 쓸 수 있습니다.";
    const [p] = await db.select().from(opsProjectsTable).where(eq(opsProjectsTable.id, projectId)).limit(1);
    const offset = d.dueOffsetDays ?? current?.dueOffsetDays ?? 0;
    return { dueAnchor: d.dueAnchor, dueOffsetDays: offset, dueDate: anchoredDate(p!, d.dueAnchor as any, offset) };
  }
  if (d.dueDate !== undefined || d.dueAnchor === null) return { dueAnchor: null, dueOffsetDays: null };
  if (d.dueOffsetDays !== undefined && current?.dueAnchor && projectId) {
    const [p] = await db.select().from(opsProjectsTable).where(eq(opsProjectsTable.id, projectId)).limit(1);
    return { dueOffsetDays: d.dueOffsetDays, dueDate: anchoredDate(p!, current.dueAnchor as any, d.dueOffsetDays ?? 0) };
  }
  return {};
}

function serialize(t: typeof opsTasksTable.$inferSelect) {
  return {
    ...t,
    dueDate: t.dueDate ?? null,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

router.get("/admin/ops-tasks", requireAdmin, async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const assigneeIdRaw = req.query.assigneeId;
  const assigneeId =
    typeof assigneeIdRaw === "string" && assigneeIdRaw !== ""
      ? Number(assigneeIdRaw)
      : undefined;

  const conditions = [];
  if (status && (OPS_TASK_STATUSES as readonly string[]).includes(status)) {
    conditions.push(eq(opsTasksTable.status, status as (typeof OPS_TASK_STATUSES)[number]));
  }
  if (assigneeId && Number.isFinite(assigneeId)) {
    conditions.push(eq(opsTasksTable.assigneeId, assigneeId));
  }
  const projectId = Number(req.query.projectId);
  if (Number.isInteger(projectId) && projectId > 0) {
    conditions.push(eq(opsTasksTable.projectId, projectId));
  }
  const where = conditions.length ? and(...conditions) : undefined;

  // Join assignee + source meeting names for display.
  const rows = await db
    .select({
      t: opsTasksTable,
      assigneeName: usersTable.name,
      assigneeEmail: usersTable.email,
      assigneeActive: usersTable.isActive,
      meetingTitle: meetingsTable.title,
      projectTitle: opsProjectsTable.title,
    })
    .from(opsTasksTable)
    .leftJoin(usersTable, eq(usersTable.id, opsTasksTable.assigneeId))
    .leftJoin(meetingsTable, eq(meetingsTable.id, opsTasksTable.sourceMeetingId))
    .leftJoin(opsProjectsTable, eq(opsProjectsTable.id, opsTasksTable.projectId))
    .where(where)
    .orderBy(desc(opsTasksTable.createdAt));

  res.json({
    items: rows.map(({ t, assigneeName, assigneeEmail, assigneeActive, meetingTitle, projectTitle }) => ({
      ...serialize(t),
      assigneeName: assigneeName ?? null,
      assigneeEmail: assigneeEmail ?? null,
      assigneeActive: assigneeActive ?? null,
      sourceMeetingTitle: meetingTitle ?? null,
      projectTitle: projectTitle ?? null,
    })),
    total: rows.length,
  });
});

router.post("/admin/ops-tasks", requireAdmin, async (req, res) => {
  const parsed = CreateTask.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  if (d.assigneeId) {
    const [u] = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(eq(usersTable.id, d.assigneeId));
    if (!u) {
      res.status(400).json({ error: "Assignee not found" });
      return;
    }
  }
  if (d.sourceMeetingId) {
    const [m] = await db
      .select({ id: meetingsTable.id })
      .from(meetingsTable)
      .where(eq(meetingsTable.id, d.sourceMeetingId));
    if (!m) {
      res.status(400).json({ error: "Source meeting not found" });
      return;
    }
  }
  const due = await resolveDue(d);
  if (typeof due === "string") {
    res.status(400).json({ error: due });
    return;
  }
  const [row] = await db
    .insert(opsTasksTable)
    .values({
      title: d.title,
      description: d.description ?? "",
      status: d.status ?? "todo",
      priority: d.priority ?? "medium",
      assigneeId: d.assigneeId ?? null,
      dueDate: d.dueDate ?? null,
      sourceMeetingId: d.sourceMeetingId ?? null,
      linkedObjectType: d.linkedObjectType ?? null,
      linkedObjectId: d.linkedObjectId ?? null,
      projectId: d.projectId ?? null,
      resultUrl: d.resultUrl || null,
      ...due,
      createdBy: req.sessionUser!.id,
    })
    .returning();
  res.status(201).json(serialize(row));
});

router.patch("/admin/ops-tasks/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  const parsed = CreateTask.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  if (d.assigneeId) {
    const [u] = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(eq(usersTable.id, d.assigneeId));
    if (!u) {
      res.status(400).json({ error: "Assignee not found" });
      return;
    }
  }
  if (d.sourceMeetingId) {
    const [m] = await db
      .select({ id: meetingsTable.id })
      .from(meetingsTable)
      .where(eq(meetingsTable.id, d.sourceMeetingId));
    if (!m) {
      res.status(400).json({ error: "Source meeting not found" });
      return;
    }
  }
  const [cur] = await db
    .select({ projectId: opsTasksTable.projectId, dueAnchor: opsTasksTable.dueAnchor, dueOffsetDays: opsTasksTable.dueOffsetDays })
    .from(opsTasksTable)
    .where(eq(opsTasksTable.id, id))
    .limit(1);
  if (!cur) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  const due = await resolveDue(d, cur);
  if (typeof due === "string") {
    res.status(400).json({ error: due });
    return;
  }
  const updates: Record<string, unknown> = { updatedAt: new Date() };
  for (const [k, v] of Object.entries(d)) updates[k] = k === "resultUrl" ? v || null : v;
  Object.assign(updates, due);
  const [row] = await db
    .update(opsTasksTable)
    .set(updates)
    .where(eq(opsTasksTable.id, id))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json(serialize(row));
});

router.delete("/admin/ops-tasks/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  await db.delete(opsTasksTable).where(eq(opsTasksTable.id, id));
  res.status(204).end();
});

// Silence unused import warning if drizzle prunes
void sql;

export default router;
