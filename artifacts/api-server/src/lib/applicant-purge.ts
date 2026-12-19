import { and, eq, inArray, isNotNull, lt } from "drizzle-orm";
import { db, applicationsTable, usersTable } from "@workspace/db";
import { PURGE_DAYS } from "./recruit-mail";
import { logger } from "./logger";

/**
 * 불합격·철회 지원자 계정 삭제(설계 10 §2). 결정 시각에서 PURGE_DAYS(기본 7)일이 지나면
 *   - 지원자 계정(users, role=applicant)을 지우고
 *   - 지원서의 개인정보(이름·이메일·연락처·학교·서술형·운영 메모)를 비운다.
 * 단계·결과·유입 경로·공고는 남긴다 — 공고별 채널 성과 숫자가 사라지지 않게.
 *
 * 매일 정기 작업(daily-digest)이 부른다. 여러 번 불러도 같다(이미 비운 것은 다시 안 걸린다).
 */
export async function purgeExpiredApplicants(now = new Date()): Promise<number> {
  const before = new Date(now.getTime() - PURGE_DAYS * 86_400_000);
  const due = await db
    .select({ appId: applicationsTable.id, userId: applicationsTable.userId })
    .from(applicationsTable)
    .innerJoin(usersTable, eq(applicationsTable.userId, usersTable.id))
    .where(
      and(
        inArray(applicationsTable.finalDecision, ["rejected", "withdrawn"]),
        isNotNull(applicationsTable.decidedAt),
        lt(applicationsTable.decidedAt, before),
        eq(usersTable.role, "applicant"),
      ),
    );
  for (const d of due) {
    await db.transaction(async (tx) => {
      await tx
        .update(applicationsTable)
        .set({
          name: "(삭제된 지원자)",
          email: `deleted-${d.appId}@deleted.invalid`,
          phone: "",
          school: "",
          grade: "",
          interestArea: "",
          motivation: "",
          experience: "",
          problemAwareness: "",
          expectation: "",
          adminNote: null,
          userId: null,
          updatedAt: now,
        })
        .where(eq(applicationsTable.id, d.appId));
      await tx.delete(usersTable).where(and(eq(usersTable.id, d.userId!), eq(usersTable.role, "applicant")));
    });
  }
  if (due.length) logger.info({ purged: due.length }, "applicant purge");
  return due.length;
}
