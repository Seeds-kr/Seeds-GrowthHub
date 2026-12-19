import { Router, type IRouter } from "express";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import {
  db,
  meetingsTable,
  meetingCategoriesTable,
  documentsTable,
  MEETING_TYPES,
  MEETING_VISIBILITIES,
  opsTasksTable,
  OPS_TASK_PRIORITIES,
  usersTable,
  opsProjectsTable,
} from "@workspace/db";
import { requireAdmin } from "../lib/auth";
import { templateBodyFor } from "../lib/meeting-templates";

const router: IRouter = Router();

const CreateMeeting = z.object({
  title: z.string().trim().min(1).max(200),
  meetingType: z.enum(MEETING_TYPES).optional(),
  meetingDate: z.string().min(1), // ISO date/time
  participants: z.array(z.string().trim().min(1).max(120)).max(200).optional(),
  bodyMd: z.string().max(60000).optional(),
  decisionsMd: z.string().max(20000).optional(),
  visibility: z.enum(MEETING_VISIBILITIES).optional(),
  linkedObjectType: z.string().trim().max(40).nullable().optional(),
  linkedObjectId: z.number().int().positive().nullable().optional(),
  // 관련 운영 프로젝트(설계 09 §8)
  opsProjectId: z.number().int().positive().nullable().optional(),
  // 사용자가 만든 유형(없으면 일반) · 계정에서 고른 참석자 · 처음 내용을 채울 템플릿 문서(2026-12-19)
  categoryId: z.number().int().positive().nullable().optional(),
  participantUserIds: z.array(z.number().int().positive()).max(200).optional(),
  templateId: z.number().int().positive().nullable().optional(),
  // 자동 저장 충돌 확인 — 내가 마지막으로 본 updatedAt. 그새 다른 사람이 고쳤으면 409.
  baseUpdatedAt: z.string().datetime({ offset: true }).optional(),
});

async function categoryExists(id: number | null | undefined) {
  if (!id) return true;
  const [c] = await db.select({ id: meetingCategoriesTable.id }).from(meetingCategoriesTable).where(eq(meetingCategoriesTable.id, id)).limit(1);
  return !!c;
}

/** 참석자 계정 id → 이름. 지운 계정은 빠진다. */
async function participantUsers(ids: number[]) {
  if (!ids.length) return [];
  const rows = await db.select({ id: usersTable.id, name: usersTable.name }).from(usersTable).where(inArray(usersTable.id, ids));
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => byId.get(id)).filter((x): x is { id: number; name: string } => !!x);
}

async function opsProjectExists(id: number | null | undefined) {
  if (!id) return true;
  const [p] = await db.select({ id: opsProjectsTable.id }).from(opsProjectsTable).where(eq(opsProjectsTable.id, id)).limit(1);
  return !!p;
}

function serializeMeeting(m: typeof meetingsTable.$inferSelect) {
  return {
    ...m,
    meetingDate: m.meetingDate.toISOString(),
    createdAt: m.createdAt.toISOString(),
    updatedAt: m.updatedAt.toISOString(),
  };
}

router.get("/admin/meetings", requireAdmin, async (req, res) => {
  const opsProjectId = Number(req.query.opsProjectId);
  const rows = await db
    .select({ m: meetingsTable, categoryName: meetingCategoriesTable.name })
    .from(meetingsTable)
    .leftJoin(meetingCategoriesTable, eq(meetingsTable.categoryId, meetingCategoriesTable.id))
    .where(Number.isInteger(opsProjectId) && opsProjectId > 0 ? eq(meetingsTable.opsProjectId, opsProjectId) : undefined)
    .orderBy(desc(meetingsTable.meetingDate));
  res.json({ items: rows.map((r) => ({ ...serializeMeeting(r.m), categoryName: r.categoryName ?? null })), total: rows.length });
});

/* 회의 유형 — 노션 선택 칸처럼 그 자리에서 만들고 지운다. 없으면 「일반」. */
router.get("/admin/meeting-categories", requireAdmin, async (_req, res) => {
  const rows = await db.select().from(meetingCategoriesTable).orderBy(asc(meetingCategoriesTable.sortOrder), asc(meetingCategoriesTable.id));
  res.json({ items: rows.map((r) => ({ id: r.id, name: r.name })) });
});
const CategoryBody = z.object({ name: z.string().trim().min(1).max(40) }).strict();
router.post("/admin/meeting-categories", requireAdmin, async (req, res) => {
  const parsed = CategoryBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "유형 이름을 1~40자로 적어 주세요." }); return; }
  if (parsed.data.name === "일반") { res.status(409).json({ error: "「일반」 은 기본 유형이라 따로 만들지 않아도 됩니다." }); return; }
  const [existing] = await db.select().from(meetingCategoriesTable).where(eq(meetingCategoriesTable.name, parsed.data.name)).limit(1);
  if (existing) { res.json({ id: existing.id, name: existing.name }); return; }
  const [row] = await db.insert(meetingCategoriesTable).values({ name: parsed.data.name }).returning();
  res.status(201).json({ id: row.id, name: row.name });
});
router.patch("/admin/meeting-categories/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const parsed = CategoryBody.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) { res.status(400).json({ error: "입력을 확인해 주세요." }); return; }
  try {
    const [row] = await db.update(meetingCategoriesTable).set({ name: parsed.data.name }).where(eq(meetingCategoriesTable.id, id)).returning();
    if (!row) { res.status(404).json({ error: "Not found" }); return; }
    res.json({ id: row.id, name: row.name });
  } catch {
    res.status(409).json({ error: "같은 이름의 유형이 있습니다." });
  }
});
router.delete("/admin/meeting-categories/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) { res.status(404).json({ error: "Not found" }); return; }
  // 이 유형을 쓰던 회의록은 FK(on delete set null)로 「일반」 이 된다.
  const del = await db.delete(meetingCategoriesTable).where(eq(meetingCategoriesTable.id, id)).returning({ id: meetingCategoriesTable.id });
  if (!del.length) { res.status(404).json({ error: "Not found" }); return; }
  res.json({ ok: true });
});

router.get("/admin/meetings/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  const [row] = await db
    .select()
    .from(meetingsTable)
    .where(eq(meetingsTable.id, id));
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  const actionItems = await db
    .select()
    .from(opsTasksTable)
    .where(eq(opsTasksTable.sourceMeetingId, id))
    .orderBy(desc(opsTasksTable.createdAt));
  const [cat] = row.categoryId
    ? await db.select({ name: meetingCategoriesTable.name }).from(meetingCategoriesTable).where(eq(meetingCategoriesTable.id, row.categoryId)).limit(1)
    : [];
  res.json({
    ...serializeMeeting(row),
    categoryName: cat?.name ?? null,
    participantUsers: await participantUsers(row.participantUserIds),
    actionItems: actionItems.map((t) => ({
      ...t,
      dueDate: t.dueDate ?? null,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
    })),
  });
});

router.post("/admin/meetings", requireAdmin, async (req, res) => {
  const parsed = CreateMeeting.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  if (!(await opsProjectExists(d.opsProjectId))) {
    res.status(400).json({ error: "없는 운영 프로젝트입니다." });
    return;
  }
  const date = new Date(d.meetingDate);
  if (Number.isNaN(date.getTime())) {
    res.status(400).json({ error: "Invalid meetingDate" });
    return;
  }
  const meetingType = d.meetingType ?? "general";
  if (!(await categoryExists(d.categoryId))) {
    res.status(400).json({ error: "없는 회의 유형입니다." });
    return;
  }
  // 처음 내용: 직접 준 본문 > 고른 템플릿 문서 > 옛 유형의 템플릿(일반).
  let body = d.bodyMd;
  if (body === undefined && d.templateId) {
    const [t] = await db
      .select({ c: documentsTable.contentMd })
      .from(documentsTable)
      .where(and(eq(documentsTable.id, d.templateId), eq(documentsTable.isTemplate, true)))
      .limit(1);
    if (!t) { res.status(400).json({ error: "없는 템플릿입니다." }); return; }
    body = t.c;
  }
  const [row] = await db
    .insert(meetingsTable)
    .values({
      title: d.title,
      meetingType,
      categoryId: d.categoryId ?? null,
      meetingDate: date,
      participants: d.participants ?? [],
      participantUserIds: [...new Set(d.participantUserIds ?? [])],
      // ADR-006: a new meeting starts from its type's template (editable by
      // ops at /admin/documents, so no deploy is needed to change it).
      bodyMd: body ?? (await templateBodyFor(meetingType)),
      decisionsMd: d.decisionsMd ?? "",
      visibility: d.visibility ?? "admin_only",
      linkedObjectType: d.linkedObjectType ?? null,
      linkedObjectId: d.linkedObjectId ?? null,
      opsProjectId: d.opsProjectId ?? null,
      createdBy: req.sessionUser!.id,
    })
    .returning();
  res.status(201).json(serializeMeeting(row));
});

router.patch("/admin/meetings/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  const parsed = CreateMeeting.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  const updates: Record<string, unknown> = { updatedAt: new Date() };
  const d = parsed.data;
  if (d.title !== undefined) updates.title = d.title;
  if (d.meetingType !== undefined) updates.meetingType = d.meetingType;
  if (d.meetingDate !== undefined) {
    const date = new Date(d.meetingDate);
    if (Number.isNaN(date.getTime())) {
      res.status(400).json({ error: "Invalid meetingDate" });
      return;
    }
    updates.meetingDate = date;
  }
  if (d.participants !== undefined) updates.participants = d.participants;
  if (d.participantUserIds !== undefined) updates.participantUserIds = [...new Set(d.participantUserIds)];
  if (d.categoryId !== undefined) {
    if (!(await categoryExists(d.categoryId))) {
      res.status(400).json({ error: "없는 회의 유형입니다." });
      return;
    }
    updates.categoryId = d.categoryId;
  }
  if (d.bodyMd !== undefined) updates.bodyMd = d.bodyMd;
  if (d.decisionsMd !== undefined) updates.decisionsMd = d.decisionsMd;
  if (d.visibility !== undefined) updates.visibility = d.visibility;
  if (d.linkedObjectType !== undefined) updates.linkedObjectType = d.linkedObjectType;
  if (d.linkedObjectId !== undefined) updates.linkedObjectId = d.linkedObjectId;
  if (d.opsProjectId !== undefined) {
    if (!(await opsProjectExists(d.opsProjectId))) {
      res.status(400).json({ error: "없는 운영 프로젝트입니다." });
      return;
    }
    updates.opsProjectId = d.opsProjectId;
  }
  // 자동 저장 충돌: 내가 본 뒤 다른 사람이 고쳤으면 덮지 않고 409 와 지금 내용을 돌려준다.
  // DB 는 마이크로초까지, 화면이 받은 값은 밀리초까지라 1ms 안이면 같은 판으로 본다.
  const where = d.baseUpdatedAt
    ? and(eq(meetingsTable.id, id), sql`abs(extract(epoch from (${meetingsTable.updatedAt} - ${new Date(d.baseUpdatedAt).toISOString()}::timestamptz))) < 0.001`)
    : eq(meetingsTable.id, id);
  const [row] = await db
    .update(meetingsTable)
    .set(updates)
    .where(where)
    .returning();
  if (!row) {
    const [cur] = await db.select().from(meetingsTable).where(eq(meetingsTable.id, id)).limit(1);
    if (cur && d.baseUpdatedAt) {
      res.status(409).json({ error: "그사이 다른 사람이 이 회의록을 고쳤습니다.", code: "conflict", current: serializeMeeting(cur) });
      return;
    }
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json(serializeMeeting(row));
});

router.delete("/admin/meetings/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  await db.delete(meetingsTable).where(eq(meetingsTable.id, id));
  res.status(204).end();
});

// Create action item (task) from a meeting.
const CreateActionItem = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(8000).optional(),
  assigneeId: z.number().int().positive().nullable().optional(),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "dueDate must be YYYY-MM-DD")
    .nullable()
    .optional(),
  priority: z.enum(OPS_TASK_PRIORITIES).optional(),
});

router.post(
  "/admin/meetings/:id/action-items",
  requireAdmin,
  async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const [meeting] = await db
      .select({ id: meetingsTable.id, opsProjectId: meetingsTable.opsProjectId })
      .from(meetingsTable)
      .where(eq(meetingsTable.id, id));
    if (!meeting) {
      res.status(404).json({ error: "Meeting not found" });
      return;
    }
    const parsed = CreateActionItem.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: "Invalid body", details: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    // Validate assignee exists if provided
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
    const [row] = await db
      .insert(opsTasksTable)
      .values({
        title: d.title,
        description: d.description ?? "",
        priority: d.priority ?? "medium",
        assigneeId: d.assigneeId ?? null,
        dueDate: d.dueDate ?? null,
        sourceMeetingId: id,
        // 운영 프로젝트의 회의면 그 액션 아이템은 프로젝트 할 일이기도 하다(설계 09 §8).
        projectId: meeting.opsProjectId ?? null,
        createdBy: req.sessionUser!.id,
      })
      .returning();
    res.status(201).json({
      ...row,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    });
  },
);

export default router;
