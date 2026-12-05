import { Router, type IRouter } from "express";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db, projectsTable, usersTable } from "@workspace/db";

const router: IRouter = Router();

/**
 * 공개 홈 "숫자로 보는 Seeds" 가 0차 값(사이트 콘텐츠)에 더할, 이 시스템이 센 수.
 *
 * - projects: 만들어진 프로젝트 전부(상태 무관 — 끝난 프로젝트도 "운영한" 프로젝트다).
 * - members: 활성 계정 중 학생·멘토·운영진. 서버 기동 때 ADMIN_EMAIL 로 자동으로
 *   만들어지는 비상 운영진 계정은 사람이 아니라서 뺀다(lib/auth.ts bootstrapAdminFromEnv).
 *
 * 공개 라우트라 개수만 돌려준다. 이름·이메일 같은 것은 싣지 않는다.
 */
router.get("/public/stats", async (_req, res) => {
  const bootstrapEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const [[p], [m]] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int` }).from(projectsTable),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(usersTable)
      .where(
        and(
          eq(usersTable.isActive, true),
          inArray(usersTable.role, ["admin", "mentor", "student"]),
          bootstrapEmail ? ne(usersTable.email, bootstrapEmail) : undefined,
        ),
      ),
  ]);
  res.set("cache-control", "public, max-age=300");
  res.json({ projects: p?.n ?? 0, members: m?.n ?? 0 });
});

export default router;
