import { and, eq, sql } from "drizzle-orm";
import { db, applicationsTable, evaluationsTable, recruitmentsTable } from "@workspace/db";

/**
 * 서류 심사 단계를 사실에서 다시 계산한다(설계 11 §2 — 배정 없음).
 *
 *   서류 평가 0건                       → submitted 접수
 *   1건 이상, 공고의 최소 평가 수 미만   → document_review 서류 검토 중
 *   최소 평가 수(기본 1) 이상           → document_review_completed 서류 검토 완료
 *
 * 서류 결정 이후(면접 단계·최종 결정·철회)에는 건드리지 않는다.
 * 서류 평가를 낸 뒤 부른다. 바뀌었으면 새 단계를, 아니면 null 을 돌려준다.
 */
const REVIEW_STAGES = new Set(["submitted", "document_review", "document_review_completed"]);

export async function recomputeReviewStage(applicationId: number): Promise<string | null> {
  const [row] = await db
    .select({
      status: applicationsTable.applicationStatus,
      decision: applicationsTable.finalDecision,
      minEvaluations: recruitmentsTable.minEvaluations,
    })
    .from(applicationsTable)
    .leftJoin(recruitmentsTable, eq(applicationsTable.recruitmentId, recruitmentsTable.id))
    .where(eq(applicationsTable.id, applicationId))
    .limit(1);
  if (!row || row.decision !== "pending" || !REVIEW_STAGES.has(row.status)) return null;

  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(evaluationsTable)
    .where(and(eq(evaluationsTable.applicationId, applicationId), eq(evaluationsTable.stage, "document_review")));
  const min = Math.max(1, row.minEvaluations ?? 1);
  const next = n === 0 ? "submitted" : n >= min ? "document_review_completed" : "document_review";
  if (next === row.status) return null;
  await db
    .update(applicationsTable)
    .set({ applicationStatus: next as typeof row.status, updatedAt: new Date() })
    .where(eq(applicationsTable.id, applicationId));
  return next;
}
