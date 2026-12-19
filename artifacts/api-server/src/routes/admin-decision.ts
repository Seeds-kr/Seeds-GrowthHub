import { Router, type IRouter } from "express";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { SetFinalDecisionBody } from "@workspace/api-zod";
import {
  db,
  applicationsTable,
  decisionLogsTable,
} from "@workspace/db";
import { requireOpsRole } from "../lib/auth";
import { audit } from "../lib/audit";
import { mailDocumentResult, mailFinalResult, PURGE_DAYS } from "../lib/recruit-mail";

const purgeDate = (decidedAt: Date) => new Date(decidedAt.getTime() + PURGE_DAYS * 86_400_000);

// ADR-002: recruiting 담당 운영진 + program_lead 만 접근.
const requireRecruiting = requireOpsRole("recruiting");

const router: IRouter = Router();

router.patch(
  "/admin/applications/:id/final-decision",
  requireRecruiting,
  async (req, res) => {
    const appId = Number(req.params.id);
    if (!Number.isFinite(appId)) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const parsed = SetFinalDecisionBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid decision" });
      return;
    }
    const reason = parsed.data.reason.trim();
    if (reason.length === 0) {
      res.status(400).json({ error: "Decision reason is required" });
      return;
    }

    try {
      const updated = await db.transaction(async (tx) => {
        // SELECT ... FOR UPDATE to serialize concurrent decision changes.
        const [app] = await tx
          .select({
            id: applicationsTable.id,
            finalDecision: applicationsTable.finalDecision,
          })
          .from(applicationsTable)
          .where(eq(applicationsTable.id, appId))
          .for("update");
        if (!app) {
          throw Object.assign(new Error("not_found"), { code: "NOT_FOUND" });
        }
        const previous = app.finalDecision;
        const now = new Date();
        const [row] = await tx
          .update(applicationsTable)
          .set({
            finalDecision: parsed.data.finalDecision,
            applicationStatus:
              parsed.data.finalDecision === "withdrawn"
                ? "withdrawn"
                : "final_decision_made",
            // 불합격·철회 계정 삭제 기한의 기준(설계 10 §2). 결정을 '미정' 으로 되돌리면 지운다.
            decidedAt: parsed.data.finalDecision === "pending" ? null : now,
            updatedAt: now,
          })
          .where(eq(applicationsTable.id, appId))
          .returning();
        await tx.insert(decisionLogsTable).values({
          applicationId: appId,
          previousDecision: previous,
          newDecision: parsed.data.finalDecision,
          changedBy: req.sessionUser!.id,
          reason,
        });
        return { ...row, previous };
      });
      // 결과 메일은 결과가 실제로 바뀌었을 때만(같은 결정 다시 저장 → 안 보냄).
      if (updated.previous !== updated.finalDecision && updated.decidedAt) {
        const to = { email: updated.email, name: updated.name, applicationId: updated.id, userId: updated.userId };
        if (updated.finalDecision === "accepted") void mailFinalResult(to, true, null);
        else if (updated.finalDecision === "rejected") void mailFinalResult(to, false, purgeDate(updated.decidedAt));
      }
      const { previous: _prev, ...out } = updated;
      res.json({
        ...out,
        submittedAt: out.submittedAt.toISOString(),
        updatedAt: out.updatedAt.toISOString(),
        decidedAt: out.decidedAt ? out.decidedAt.toISOString() : null,
      });
    } catch (err: unknown) {
      if ((err as { code?: string }).code === "NOT_FOUND") {
        res.status(404).json({ error: "Not found" });
        return;
      }
      req.log.error({ err }, "failed to set final decision");
      res.status(500).json({ error: "Failed to set final decision" });
    }
    void sql; // keep import for future raw queries
  },
);

/**
 * 서류 합격/불합격(설계 10 §3). 합격 → '면접 시간 고르는 중', 불합격 → 최종 결정 불합격.
 * 서류 단계(접수·서류 검토 중·완료)에서만 쓴다. 평가가 덜 들어왔어도 막지는 않는다 — 화면이 경고한다.
 */
const DocumentDecisionBody = z.object({ pass: z.boolean(), reason: z.string().trim().max(2000).optional() }).strict();
const DOC_STAGES = ["submitted", "document_review", "document_review_completed"];

router.post("/admin/applications/:id/document-decision", requireRecruiting, async (req, res) => {
  const appId = Number(req.params.id);
  if (!Number.isInteger(appId)) { res.status(404).json({ error: "Not found" }); return; }
  const parsed = DocumentDecisionBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "입력을 확인해 주세요." }); return; }
  const { pass } = parsed.data;
  const reason = parsed.data.reason || (pass ? "서류 합격" : "서류 불합격");
  type Row = typeof applicationsTable.$inferSelect;
  let row: Row;
  try {
    row = await db.transaction(async (tx) => {
      const [app] = await tx.select().from(applicationsTable).where(eq(applicationsTable.id, appId)).for("update");
      if (!app) throw Object.assign(new Error("nf"), { code: "NOT_FOUND" });
      if (app.finalDecision !== "pending" || !DOC_STAGES.includes(app.applicationStatus)) {
        throw Object.assign(new Error("stage"), { code: "STAGE" });
      }
      const now = new Date();
      const [r] = await tx
        .update(applicationsTable)
        .set(
          pass
            ? { applicationStatus: "interview", updatedAt: now }
            : { applicationStatus: "final_decision_made", finalDecision: "rejected", decidedAt: now, updatedAt: now },
        )
        .where(eq(applicationsTable.id, appId))
        .returning();
      if (!pass) {
        await tx.insert(decisionLogsTable).values({
          applicationId: appId,
          previousDecision: app.finalDecision,
          newDecision: "rejected",
          changedBy: req.sessionUser!.id,
          reason,
        });
      }
      return r;
    });
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "NOT_FOUND") { res.status(404).json({ error: "Not found" }); return; }
    if (code === "STAGE") { res.status(409).json({ error: "서류 단계의 지원서만 서류 결과를 정할 수 있습니다." }); return; }
    throw err;
  }
  audit({ action: "decision_change", req, targetType: "application", targetId: appId, after: { document: pass ? "pass" : "fail" }, note: reason });
  void mailDocumentResult(
    { email: row.email, name: row.name, applicationId: row.id, userId: row.userId },
    pass,
    !pass && row.decidedAt ? purgeDate(row.decidedAt) : null,
  );
  res.json({ ok: true, applicationStatus: row.applicationStatus, finalDecision: row.finalDecision });
});

export default router;
