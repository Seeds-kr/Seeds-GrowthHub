import { Router, type IRouter } from "express";
import { and, asc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import {
  db,
  contactsTable,
  trackersTable,
  trackerItemsTable,
  opsProjectsTable,
  usersTable,
  CONTACT_KINDS,
  PRIORITIES,
  type ContactKind,
  type Tracker,
} from "@workspace/db";
import { requireAdmin } from "../lib/auth";
import type { TemplateTracker } from "../lib/ops-project-templates";

/**
 * 연락처록 · 현황표 (설계 09 §7). 운영진 전체(requireAdmin) — 작업 보드와 같은 범위.
 */
const router: IRouter = Router();
const Url = z.string().trim().max(2000);
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const idOf = (v: unknown) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};
const bad = (res: any, error: string, status = 400) => res.status(status).json({ error });

/* ─────────────── 연락처록 ─────────────── */

const ContactBody = z
  .object({
    kind: z.enum(CONTACT_KINDS),
    name: z.string().trim().min(1).max(200),
    university: z.string().trim().max(100).nullable().optional(),
    campus: z.string().trim().max(100).nullable().optional(),
    department: z.string().trim().max(200).nullable().optional(),
    priority: z.enum(PRIORITIES).nullable().optional(),
    contactMethod: z.string().trim().max(60).nullable().optional(),
    contactValue: z.string().trim().max(300).nullable().optional(),
    url: Url.nullable().optional(),
    notes: z.string().max(4000).optional(),
    isActive: z.boolean().optional(),
  })
  .strict();
const blankToNull = <T extends Record<string, unknown>>(o: T) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "string" && v.trim() === "" && k !== "notes" ? null : v])) as T;

/** 같은 대상(구분·이름·대학·학과)이 있으면 그것을, 없으면 새로 만든다. 템플릿·행 추가가 쓴다. */
export async function upsertContact(c: { kind: ContactKind; name: string; university?: string | null; campus?: string | null; department?: string | null; url?: string | null; priority?: string | null; contactMethod?: string | null; contactValue?: string | null }) {
  const key = { kind: c.kind, name: c.name.trim(), university: c.university?.trim() || null, department: c.department?.trim() || null };
  await db
    .insert(contactsTable)
    .values({ ...key, campus: c.campus?.trim() || null, url: c.url || null, priority: (c.priority as any) ?? null, contactMethod: c.contactMethod || null, contactValue: c.contactValue || null })
    .onConflictDoNothing();
  const [row] = await db
    .select()
    .from(contactsTable)
    .where(
      and(
        eq(contactsTable.kind, key.kind),
        eq(contactsTable.name, key.name),
        key.university ? eq(contactsTable.university, key.university) : isNull(contactsTable.university),
        key.department ? eq(contactsTable.department, key.department) : isNull(contactsTable.department),
      ),
    )
    .limit(1);
  return row;
}

router.get("/admin/contacts", requireAdmin, async (req, res) => {
  const kind = typeof req.query.kind === "string" && (CONTACT_KINDS as readonly string[]).includes(req.query.kind) ? (req.query.kind as ContactKind) : null;
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const conds = [];
  if (kind) conds.push(eq(contactsTable.kind, kind));
  if (q) {
    const like = `%${q}%`;
    conds.push(or(ilike(contactsTable.name, like), ilike(contactsTable.university, like), ilike(contactsTable.department, like), ilike(contactsTable.notes, like))!);
  }
  const rows = await db
    .select({
      c: contactsTable,
      // 어디서 썼고 마지막에 어디까지 갔나 — 다음 기수에 "지난번엔 거절" 을 보고 시작하게.
      uses: sql<number>`(select count(*)::int from ${trackerItemsTable} i where i.contact_id = ${contactsTable.id})`,
      lastStatus: sql<string | null>`(select i.status from ${trackerItemsTable} i where i.contact_id = ${contactsTable.id} order by i.updated_at desc limit 1)`,
      lastProject: sql<string | null>`(select p.title from ${trackerItemsTable} i join ${trackersTable} t on t.id = i.tracker_id join ${opsProjectsTable} p on p.id = t.project_id where i.contact_id = ${contactsTable.id} order by i.updated_at desc limit 1)`,
    })
    .from(contactsTable)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(asc(contactsTable.kind), sql`${contactsTable.priority} asc nulls last`, asc(contactsTable.university), asc(contactsTable.name));
  res.json({
    items: rows.map(({ c, ...x }) => ({ ...c, ...x, createdAt: c.createdAt.toISOString(), updatedAt: c.updatedAt.toISOString() })),
    total: rows.length,
  });
});

router.post("/admin/contacts", requireAdmin, async (req, res) => {
  const parsed = ContactBody.safeParse(req.body);
  if (!parsed.success) return bad(res, "입력을 확인해 주세요.");
  const d = blankToNull(parsed.data);
  const inserted = await db.insert(contactsTable).values({ ...d, notes: d.notes ?? "" }).onConflictDoNothing().returning();
  if (!inserted.length) return bad(res, "같은 대상이 이미 연락처록에 있습니다.", 409);
  res.status(201).json(inserted[0]);
});

router.patch("/admin/contacts/:id", requireAdmin, async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return bad(res, "Not found", 404);
  const parsed = ContactBody.partial().strict().safeParse(req.body);
  if (!parsed.success) return bad(res, "입력을 확인해 주세요.");
  try {
    const [row] = await db.update(contactsTable).set({ ...blankToNull(parsed.data), updatedAt: new Date() }).where(eq(contactsTable.id, id)).returning();
    if (!row) return bad(res, "Not found", 404);
    res.json(row);
  } catch (e: any) {
    if (e?.code === "23505") return bad(res, "같은 대상이 이미 연락처록에 있습니다.", 409);
    throw e;
  }
});

// 현황표에서 쓴 적이 있으면 지우지 않는다 — 기록이 이름만 남는다. '쓰지 않음' 으로 대신한다.
router.delete("/admin/contacts/:id", requireAdmin, async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return bad(res, "Not found", 404);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(trackerItemsTable).where(eq(trackerItemsTable.contactId, id));
  if (n > 0) return bad(res, `현황표 ${n}곳에서 쓴 대상이라 지울 수 없습니다. '쓰지 않음' 으로 바꿔 주세요.`, 409);
  const del = await db.delete(contactsTable).where(eq(contactsTable.id, id)).returning({ id: contactsTable.id });
  if (!del.length) return bad(res, "Not found", 404);
  res.json({ ok: true });
});

/* ─────────────── 현황표 ─────────────── */

const TrackerBody = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(2000).optional(),
    statuses: z.array(z.string().trim().min(1).max(40)).min(2).max(12),
    doneStatuses: z.array(z.string().trim().max(40)).max(12).optional(),
    checkpoints: z.array(z.string().trim().min(1).max(30)).max(8).optional(),
    contactKind: z.enum(CONTACT_KINDS).nullable().optional(),
    sortOrder: z.number().int().optional(),
  })
  .strict();

function checkTracker(d: { statuses?: string[]; doneStatuses?: string[] }, cur?: Tracker) {
  const statuses = d.statuses ?? cur?.statuses ?? [];
  if (new Set(statuses).size !== statuses.length) return "상태 이름이 겹칩니다.";
  const done = d.doneStatuses ?? cur?.doneStatuses ?? [];
  if (done.some((s) => !statuses.includes(s))) return "끝으로 셀 상태는 상태 목록 안에서 골라야 합니다.";
  return null;
}

/** 템플릿 현황표를 만든다(연락처록에 대상이 없으면 넣는다). ops-projects.ts 가 부른다. */
export async function createTrackersFromTemplate(projectId: number, trackers: TemplateTracker[]) {
  let order = (await db.select({ n: sql<number>`coalesce(max(${trackersTable.sortOrder}), 0)::int` }).from(trackersTable).where(eq(trackersTable.projectId, projectId)))[0].n;
  for (const t of trackers) {
    const [tr] = await db
      .insert(trackersTable)
      .values({
        projectId,
        title: t.title,
        description: t.description ?? "",
        statuses: t.statuses,
        doneStatuses: t.doneStatuses,
        checkpoints: t.checkpoints ?? [],
        contactKind: t.contactKind ?? null,
        sortOrder: ++order,
      })
      .returning();
    let i = 0;
    const values = [];
    for (const item of t.items) {
      const contact = item.contact ? await upsertContact({ ...item.contact, priority: item.priority ?? null }) : null;
      values.push({ trackerId: tr.id, contactId: contact?.id ?? null, label: item.label, priority: item.priority ?? null, status: t.statuses[0], sortOrder: ++i });
    }
    if (values.length) await db.insert(trackerItemsTable).values(values);
  }
  return trackers.length;
}

router.get("/admin/ops-projects/:id/trackers", requireAdmin, async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return bad(res, "Not found", 404);
  const trackers = await db.select().from(trackersTable).where(eq(trackersTable.projectId, id)).orderBy(asc(trackersTable.sortOrder), asc(trackersTable.id));
  const ids = trackers.map((t) => t.id);
  const items = ids.length
    ? await db
        .select({ i: trackerItemsTable, c: contactsTable, assigneeName: usersTable.name })
        .from(trackerItemsTable)
        .leftJoin(contactsTable, eq(contactsTable.id, trackerItemsTable.contactId))
        .leftJoin(usersTable, eq(usersTable.id, trackerItemsTable.assigneeId))
        .where(inArray(trackerItemsTable.trackerId, ids))
        .orderBy(asc(trackerItemsTable.sortOrder), asc(trackerItemsTable.id))
    : [];
  res.json({
    items: trackers.map((t) => {
      const rows = items.filter((x) => x.i.trackerId === t.id);
      return {
        ...t,
        createdAt: t.createdAt.toISOString(),
        updatedAt: t.updatedAt.toISOString(),
        counts: {
          total: rows.length,
          done: rows.filter((x) => t.doneStatuses.includes(x.i.status)).length,
          byStatus: Object.fromEntries(t.statuses.map((s) => [s, rows.filter((x) => x.i.status === s).length])),
          byCheckpoint: Object.fromEntries(t.checkpoints.map((c) => [c, rows.filter((x) => x.i.checks.includes(c)).length])),
        },
        items: rows.map(({ i, c, assigneeName }) => ({
          ...i,
          createdAt: i.createdAt.toISOString(),
          updatedAt: i.updatedAt.toISOString(),
          assigneeName: assigneeName ?? null,
          contact: c ? { id: c.id, kind: c.kind, name: c.name, university: c.university, campus: c.campus, department: c.department, contactMethod: c.contactMethod, contactValue: c.contactValue, url: c.url } : null,
        })),
      };
    }),
  });
});

router.post("/admin/ops-projects/:id/trackers", requireAdmin, async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return bad(res, "Not found", 404);
  const [p] = await db.select({ id: opsProjectsTable.id }).from(opsProjectsTable).where(eq(opsProjectsTable.id, id)).limit(1);
  if (!p) return bad(res, "Not found", 404);
  const parsed = TrackerBody.safeParse(req.body);
  if (!parsed.success) return bad(res, "입력을 확인해 주세요. 상태는 둘 이상이어야 합니다.");
  const err = checkTracker(parsed.data);
  if (err) return bad(res, err);
  const [{ n }] = await db.select({ n: sql<number>`coalesce(max(${trackersTable.sortOrder}), 0)::int` }).from(trackersTable).where(eq(trackersTable.projectId, id));
  const d = parsed.data;
  const [row] = await db
    .insert(trackersTable)
    .values({ projectId: id, title: d.title, description: d.description ?? "", statuses: d.statuses, doneStatuses: d.doneStatuses ?? [], checkpoints: d.checkpoints ?? [], contactKind: d.contactKind ?? null, sortOrder: d.sortOrder ?? n + 1 })
    .returning();
  res.status(201).json(row);
});

router.patch("/admin/trackers/:id", requireAdmin, async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return bad(res, "Not found", 404);
  const parsed = TrackerBody.partial().strict().safeParse(req.body);
  if (!parsed.success) return bad(res, "입력을 확인해 주세요.");
  const [cur] = await db.select().from(trackersTable).where(eq(trackersTable.id, id)).limit(1);
  if (!cur) return bad(res, "Not found", 404);
  const err = checkTracker(parsed.data, cur);
  if (err) return bad(res, err);
  // 상태를 지우면 그 상태에 있던 행이 갈 곳이 없다 — 쓰이는 상태는 못 지운다.
  if (parsed.data.statuses) {
    const removed = cur.statuses.filter((s) => !parsed.data.statuses!.includes(s));
    if (removed.length) {
      const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(trackerItemsTable).where(and(eq(trackerItemsTable.trackerId, id), inArray(trackerItemsTable.status, removed)));
      if (n > 0) return bad(res, `지우려는 상태(${removed.join(", ")})에 행 ${n}개가 있습니다. 먼저 옮겨 주세요.`, 409);
    }
  }
  const [row] = await db.update(trackersTable).set({ ...parsed.data, updatedAt: new Date() }).where(eq(trackersTable.id, id)).returning();
  res.json(row);
});

router.delete("/admin/trackers/:id", requireAdmin, async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return bad(res, "Not found", 404);
  const del = await db.delete(trackersTable).where(eq(trackersTable.id, id)).returning({ id: trackersTable.id });
  if (!del.length) return bad(res, "Not found", 404);
  res.json({ ok: true });
});

/* ─────────────── 현황표 행 ─────────────── */

const ItemBody = z
  .object({
    label: z.string().trim().min(1).max(300).optional(),
    contactId: z.number().int().positive().nullable().optional(),
    // 연락처록에 없는 새 대상 — 현황표의 구분으로 연락처록에 넣고 연결한다.
    newContact: z
      .object({
        name: z.string().trim().min(1).max(200),
        university: z.string().trim().max(100).nullable().optional(),
        campus: z.string().trim().max(100).nullable().optional(),
        department: z.string().trim().max(200).nullable().optional(),
        contactMethod: z.string().trim().max(60).nullable().optional(),
        contactValue: z.string().trim().max(300).nullable().optional(),
        url: Url.nullable().optional(),
      })
      .optional(),
    priority: z.enum(PRIORITIES).nullable().optional(),
    assigneeId: z.number().int().positive().nullable().optional(),
    status: z.string().trim().max(40).optional(),
    checks: z.array(z.string().trim().max(30)).max(8).optional(),
    date: Day.nullable().optional(),
    linkUrl: Url.nullable().optional(),
    note: z.string().max(4000).optional(),
  })
  .strict();

async function validateItem(t: Tracker, d: z.infer<typeof ItemBody>) {
  if (d.status !== undefined && !t.statuses.includes(d.status)) return "이 현황표에 없는 상태입니다.";
  if (d.checks && d.checks.some((c) => !t.checkpoints.includes(c))) return "이 현황표에 없는 체크 단계입니다.";
  if (d.assigneeId) {
    const [u] = await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.id, d.assigneeId)).limit(1);
    if (!u) return "없는 담당자입니다.";
  }
  return null;
}

router.post("/admin/trackers/:id/items", requireAdmin, async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return bad(res, "Not found", 404);
  const [t] = await db.select().from(trackersTable).where(eq(trackersTable.id, id)).limit(1);
  if (!t) return bad(res, "Not found", 404);
  const parsed = ItemBody.safeParse(req.body);
  if (!parsed.success) return bad(res, "입력을 확인해 주세요.");
  const d = parsed.data;
  const err = await validateItem(t, d);
  if (err) return bad(res, err);
  let contactId = d.contactId ?? null;
  let label = d.label;
  if (d.newContact) {
    if (!t.contactKind) return bad(res, "이 현황표는 연락처록과 연결돼 있지 않습니다. 이름만 적어 주세요.");
    const c = await upsertContact({ kind: t.contactKind, ...d.newContact });
    contactId = c.id;
    label ??= [c.university, c.department, c.name].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(" ");
  } else if (contactId) {
    const [c] = await db.select().from(contactsTable).where(eq(contactsTable.id, contactId)).limit(1);
    if (!c) return bad(res, "없는 대상입니다.");
    label ??= c.name;
  }
  if (!label) return bad(res, "대상 이름을 적어 주세요.");
  const [{ n }] = await db.select({ n: sql<number>`coalesce(max(${trackerItemsTable.sortOrder}), 0)::int` }).from(trackerItemsTable).where(eq(trackerItemsTable.trackerId, id));
  const [row] = await db
    .insert(trackerItemsTable)
    .values({
      trackerId: id,
      contactId,
      label,
      priority: d.priority ?? null,
      assigneeId: d.assigneeId ?? null,
      status: d.status ?? t.statuses[0],
      checks: d.checks ?? [],
      date: d.date ?? null,
      linkUrl: d.linkUrl || null,
      note: d.note ?? "",
      sortOrder: n + 1,
    })
    .returning();
  res.status(201).json(row);
});

router.patch("/admin/tracker-items/:id", requireAdmin, async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return bad(res, "Not found", 404);
  const parsed = ItemBody.omit({ newContact: true }).partial().strict().safeParse(req.body);
  if (!parsed.success) return bad(res, "입력을 확인해 주세요.");
  const [cur] = await db.select({ trackerId: trackerItemsTable.trackerId }).from(trackerItemsTable).where(eq(trackerItemsTable.id, id)).limit(1);
  if (!cur) return bad(res, "Not found", 404);
  const [t] = await db.select().from(trackersTable).where(eq(trackersTable.id, cur.trackerId)).limit(1);
  const err = await validateItem(t, parsed.data);
  if (err) return bad(res, err);
  const d = parsed.data;
  const [row] = await db
    .update(trackerItemsTable)
    .set({ ...d, ...(d.linkUrl !== undefined && { linkUrl: d.linkUrl || null }), updatedAt: new Date() })
    .where(eq(trackerItemsTable.id, id))
    .returning();
  res.json(row);
});

router.delete("/admin/tracker-items/:id", requireAdmin, async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return bad(res, "Not found", 404);
  const del = await db.delete(trackerItemsTable).where(eq(trackerItemsTable.id, id)).returning({ id: trackerItemsTable.id });
  if (!del.length) return bad(res, "Not found", 404);
  res.json({ ok: true });
});

export default router;
