import { and, eq } from "drizzle-orm";
import { db, applicationsTable, evaluationAssignmentsTable } from "@workspace/db";

/**
 * 서류 심사 단계를 사실에서 다시 계산한다(설계 10 §3).
 *
 *   서류 평가자 0명                → submitted 접수
 *   1명 이상, 아직 안 낸 평가 있음  → document_review 서류 검토 중
 *   배정된 서류 평가를 모두 냄      → document_review_completed 서류 검토 완료
 *
 * 서류 결정 이후(면접 단계·최종 결정·철회)에는 건드리지 않는다 — 평가자를 나중에
 * 빼거나 더했다고 면접 중인 지원서가 '서류 검토 중' 으로 후퇴하면 안 된다.
 *
 * 평가자 배정·배정 취소·평가 제출 뒤에 부른다. 바뀌었으면 새 단계를, 아니면 null 을 돌려준다.
 */
const REVIEW_STAGES = new Set(["submitted", "document_review", "document_review_completed"]);

export async function recomputeReviewStage(applicationId: number): Promise<string | null> {
  const [app] = await db
    .select({ status: applicationsTable.applicationStatus, decision: applicationsTable.finalDecision })
    .from(applicationsTable)
    .where(eq(applicationsTable.id, applicationId))
    .limit(1);
  if (!app || app.decision !== "pending" || !REVIEW_STAGES.has(app.status)) return null;

  const rows = await db
    .select({ status: evaluationAssignmentsTable.status })
    .from(evaluationAssignmentsTable)
    .where(
      and(
        eq(evaluationAssignmentsTable.applicationId, applicationId),
        eq(evaluationAssignmentsTable.stage, "document_review"),
      ),
    );
  const next =
    rows.length === 0
      ? "submitted"
      : rows.every((r) => r.status === "completed")
        ? "document_review_completed"
        : "document_review";
  if (next === app.status) return null;
  await db
    .update(applicationsTable)
    .set({ applicationStatus: next as typeof app.status, updatedAt: new Date() })
    .where(eq(applicationsTable.id, applicationId));
  return next;
}
