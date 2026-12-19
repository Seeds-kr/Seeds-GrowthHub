import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, mailTemplatesTable } from "@workspace/db";
import { requireAdmin, requireAnyOpsRole } from "../lib/auth";
import { MAIL_DEFAULTS, SAMPLE_VARS, renderTemplate, templateFor, type MailKey } from "../lib/recruit-mail";
import { sendMailSafely, mailEnabled } from "../lib/mail";

/**
 * 메일 문구(설계 11 §4). 「설정·기록 → 메일 문구」. 고치지 않은 것은 코드 기본 문구.
 * 보는 건 운영진 누구나, 고치기·시험 발송은 보내는 쪽(모집·커뮤니티) — 발송 이력과 같은 권한.
 */
const router: IRouter = Router();
const canEdit = requireAnyOpsRole("recruiting", "community");
const KEYS = Object.keys(MAIL_DEFAULTS) as MailKey[];
const isKey = (k: string): k is MailKey => (KEYS as string[]).includes(k);

router.get("/admin/mail-templates", requireAdmin, async (_req, res) => {
  const items = await Promise.all(
    KEYS.map(async (key) => {
      const t = await templateFor(key);
      const d = MAIL_DEFAULTS[key];
      return { key, label: d.label, when: d.when, vars: d.vars, subject: t.subject, body: t.body, custom: t.custom, defaultSubject: d.subject, defaultBody: d.body };
    }),
  );
  res.json({ items, sample: SAMPLE_VARS, mailEnabled: mailEnabled() });
});

const Body = z.object({ subject: z.string().trim().min(1).max(200), body: z.string().min(1).max(5000) }).strict();

router.put("/admin/mail-templates/:key", canEdit, async (req, res) => {
  const key = String(req.params.key);
  if (!isKey(key)) { res.status(404).json({ error: "Not found" }); return; }
  const parsed = Body.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "제목과 본문을 확인해 주세요." }); return; }
  const now = new Date();
  await db
    .insert(mailTemplatesTable)
    .values({ key, subject: parsed.data.subject, body: parsed.data.body, updatedBy: req.sessionUser!.id, updatedAt: now })
    .onConflictDoUpdate({ target: mailTemplatesTable.key, set: { subject: parsed.data.subject, body: parsed.data.body, updatedBy: req.sessionUser!.id, updatedAt: now } });
  res.json({ ok: true });
});

/** 기본 문구로 되돌리기. */
router.delete("/admin/mail-templates/:key", canEdit, async (req, res) => {
  const key = String(req.params.key);
  if (!isKey(key)) { res.status(404).json({ error: "Not found" }); return; }
  await db.delete(mailTemplatesTable).where(eq(mailTemplatesTable.key, key));
  res.json({ ok: true });
});

/** 나에게 시험 발송 — 지금 화면의 제목·본문(저장 전이어도)을 예시 값으로 채워 로그인한 사람 본인에게만. */
router.post("/admin/mail-templates/:key/test", canEdit, async (req, res) => {
  const key = String(req.params.key);
  if (!isKey(key)) { res.status(404).json({ error: "Not found" }); return; }
  const parsed = Body.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "제목과 본문을 확인해 주세요." }); return; }
  if (!mailEnabled()) { res.status(409).json({ error: "메일 발송이 꺼져 있습니다(서버 메일 설정 없음).", code: "mail_disabled" }); return; }
  const me = req.sessionUser!;
  const vars = { ...SAMPLE_VARS, 이름: me.name };
  const status = await sendMailSafely({
    to: me.email,
    templateId: `test:${key}`,
    recipientType: "admin",
    recipientId: me.id,
    subject: `[시험] ${renderTemplate(parsed.data.subject, vars).replace(/\n/g, " ")}`,
    text: renderTemplate(parsed.data.body, vars),
  });
  res.status(status === "sent" ? 200 : 502).json({ status, to: me.email });
});

export default router;
