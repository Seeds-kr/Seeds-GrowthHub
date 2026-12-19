import { Router, type IRouter } from "express";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import {
  db,
  applicationsTable,
  evaluationsTable,
  interviewsTable,
  interviewInterviewersTable,
  recruitmentsTable,
  RECOMMENDATIONS,
  usersTable,
} from "@workspace/db";
import { requireAdminOrMentor } from "../lib/auth";
import { recomputeReviewStage } from "../lib/review-stage";
import { DOC_STAGES, INTERVIEW_STAGES, evaluableStage, itemsForStage, rubricFor } from "../lib/rubric";

/**
 * 평가(설계 11 §2). **배정이 없다** — 운영진·멘토 누구나 결과 미정인 지원서를 평가한다.
 *  - 서류 단계(접수·서류 검토 중·완료) → 서류 평가, 면접 예정·완료 → 면접 평가.
 *  - 평가 항목은 공고의 평가 기준(rubric). 점수는 evaluations.scores {key: 1~5}.
 *  - 내가 그 단계 평가를 내기 전에는 다른 사람 평가가 안 보인다(먼저 본 점수에 끌려가지 않게).
 *
 * 예전 배정(evaluation_assignments)은 남아 있지만 더 쓰지 않는다. 응답 모양(assignmentId·myAssignments)은
 * 화면이 그대로 쓰도록 흉내 낸다 — assignmentId 는 "지원서×단계" 의 고유값이다.
 */
const router: IRouter = Router();
type Stage = "document_review" | "interview";
const synthId = (appId: number, stage: Stage) => appId * 10 + (stage === "interview" ? 2 : 1);

router.get("/evaluator/assignments", requireAdminOrMentor, async (req, res) => {
  const me = req.sessionUser!;
  // 지금 평가를 받는 지원서
  const open = await db
    .select({
      id: applicationsTable.id,
      name: applicationsTable.name,
      school: applicationsTable.school,
      status: applicationsTable.applicationStatus,
      decision: applicationsTable.finalDecision,
      submittedAt: applicationsTable.submittedAt,
      recruitmentTitle: recruitmentsTable.title,
    })
    .from(applicationsTable)
    .leftJoin(recruitmentsTable, eq(applicationsTable.recruitmentId, recruitmentsTable.id))
    .where(
      and(
        eq(applicationsTable.finalDecision, "pending"),
        inArray(applicationsTable.applicationStatus, [...DOC_STAGES, ...INTERVIEW_STAGES]),
      ),
    )
    .orderBy(desc(applicationsTable.submittedAt));
  // 내가 낸 평가(결과가 이미 정해진 지원서 것도 '완료' 에 보인다)
  const mine = await db
    .select({
      applicationId: evaluationsTable.applicationId,
      stage: evaluationsTable.stage,
      name: applicationsTable.name,
      school: applicationsTable.school,
      submittedAt: evaluationsTable.submittedAt,
    })
    .from(evaluationsTable)
    .innerJoin(applicationsTable, eq(evaluationsTable.applicationId, applicationsTable.id))
    .where(eq(evaluationsTable.evaluatorId, me.id));
  const done = new Set(mine.map((m) => `${m.applicationId}:${m.stage}`));

  const items: {
    assignmentId: number;
    applicationId: number;
    applicantName: string;
    applicantSchool: string;
    stage: Stage;
    assignmentStatus: string;
    hasEvaluation: boolean;
    assignedAt: string;
    recruitmentTitle: string | null;
  }[] = [];
  const seen = new Set<string>();
  for (const a of open) {
    const stage = evaluableStage({ applicationStatus: a.status, finalDecision: a.decision })!;
    const k = `${a.id}:${stage}`;
    seen.add(k);
    items.push({
      assignmentId: synthId(a.id, stage),
      applicationId: a.id,
      applicantName: a.name,
      applicantSchool: a.school,
      stage,
      assignmentStatus: done.has(k) ? "completed" : "assigned",
      hasEvaluation: done.has(k),
      assignedAt: a.submittedAt.toISOString(),
      recruitmentTitle: a.recruitmentTitle ?? null,
    });
  }
  for (const m of mine) {
    const k = `${m.applicationId}:${m.stage}`;
    if (seen.has(k)) continue;
    seen.add(k);
    items.push({
      assignmentId: synthId(m.applicationId, m.stage as Stage),
      applicationId: m.applicationId,
      applicantName: m.name,
      applicantSchool: m.school,
      stage: m.stage as Stage,
      assignmentStatus: "completed",
      hasEvaluation: true,
      assignedAt: m.submittedAt.toISOString(),
      recruitmentTitle: null,
    });
  }

  // 내가 들어갈 면접(설계 11 §3) — 시간·장소/링크
  const myInterviews = await db
    .select({
      applicationId: interviewsTable.applicationId,
      name: applicationsTable.name,
      scheduledAt: interviewsTable.scheduledAt,
      locationOrLink: interviewsTable.locationOrLink,
    })
    .from(interviewInterviewersTable)
    .innerJoin(interviewsTable, eq(interviewsTable.applicationId, interviewInterviewersTable.applicationId))
    .innerJoin(applicationsTable, eq(applicationsTable.id, interviewInterviewersTable.applicationId))
    .where(and(eq(interviewInterviewersTable.userId, me.id), eq(interviewsTable.status, "scheduled")));

  res.json({
    items,
    total: items.length,
    myInterviews: myInterviews
      .filter((x) => x.scheduledAt)
      .sort((a, b) => a.scheduledAt!.getTime() - b.scheduledAt!.getTime())
      .map((x) => ({ ...x, scheduledAt: x.scheduledAt!.toISOString() })),
  });
});

const evalShape = (e: typeof evaluationsTable.$inferSelect, evaluatorName: string) => ({
  ...e,
  evaluatorName,
  submittedAt: e.submittedAt.toISOString(),
  updatedAt: e.updatedAt.toISOString(),
});

router.get("/evaluator/applications/:id", requireAdminOrMentor, async (req, res) => {
  const me = req.sessionUser!;
  const appId = Number(req.params.id);
  if (!Number.isInteger(appId)) { res.status(404).json({ error: "Not found" }); return; }
  const [row] = await db
    .select({ app: applicationsTable, rec: recruitmentsTable })
    .from(applicationsTable)
    .leftJoin(recruitmentsTable, eq(applicationsTable.recruitmentId, recruitmentsTable.id))
    .where(eq(applicationsTable.id, appId))
    .limit(1);
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  const { app, rec } = row;
  const all = await db
    .select({ e: evaluationsTable, evaluatorName: usersTable.name })
    .from(evaluationsTable)
    .innerJoin(usersTable, eq(evaluationsTable.evaluatorId, usersTable.id))
    .where(eq(evaluationsTable.applicationId, appId));
  const myEvals = all.filter((x) => x.e.evaluatorId === me.id);
  const now = evaluableStage(app);
  const stages: Stage[] = [];
  for (const s of ["document_review", "interview"] as const) {
    if (now === s || myEvals.some((x) => x.e.stage === s)) stages.push(s);
  }
  // 평가할 수 없고 내가 낸 것도 없으면 — 없는 것과 같다(권한 밖은 404).
  if (stages.length === 0) { res.status(404).json({ error: "Not found" }); return; }

  const myStages = new Set(myEvals.map((x) => x.e.stage));
  const [iv] = await db
    .select({ scheduledAt: interviewsTable.scheduledAt, locationOrLink: interviewsTable.locationOrLink, status: interviewsTable.status })
    .from(interviewsTable)
    .where(eq(interviewsTable.applicationId, appId))
    .limit(1);
  res.json({
    application: { ...app, submittedAt: app.submittedAt.toISOString(), updatedAt: app.updatedAt.toISOString() },
    recruitmentTitle: rec?.title ?? null,
    interview: iv ? { scheduledAt: iv.scheduledAt ? iv.scheduledAt.toISOString() : null, locationOrLink: iv.locationOrLink, status: iv.status } : null,
    rubric: rubricFor(rec),
    // 화면 호환: 평가할 수 있는 단계를 '배정' 처럼 돌려준다(서류 → 면접 순).
    myAssignments: stages.map((s) => ({
      id: synthId(appId, s),
      applicationId: appId,
      evaluatorId: me.id,
      evaluatorName: me.name,
      evaluatorEmail: me.email,
      stage: s,
      status: myStages.has(s) ? "completed" : "assigned",
      assignedAt: app.submittedAt.toISOString(),
    })),
    myEvaluations: myEvals.map((x) => evalShape(x.e, x.evaluatorName)),
    // 내가 그 단계 평가를 낸 경우에만 같은 단계 다른 사람 평가
    otherEvaluations: all
      .filter((x) => x.e.evaluatorId !== me.id && myStages.has(x.e.stage))
      .map((x) => evalShape(x.e, x.evaluatorName)),
  });
});

const Score = z.number().int().min(1).max(5);
const SubmitBody = z.object({
  stage: z.enum(["document_review", "interview"]),
  scores: z.record(z.string(), Score).optional(),
  // 예전 화면 호환 — 다섯 칸으로 오면 scores 로 바꿔 담는다.
  motivationScore: Score.nullish(),
  problemAwarenessScore: Score.nullish(),
  initiativeScore: Score.nullish(),
  collaborationScore: Score.nullish(),
  fitScore: Score.nullish(),
  overallScore: Score,
  recommendation: z.enum(RECOMMENDATIONS),
  comment: z.string().max(10000).nullish(),
});

router.post("/evaluator/applications/:id/evaluations", requireAdminOrMentor, async (req, res) => {
  const me = req.sessionUser!;
  const appId = Number(req.params.id);
  if (!Number.isInteger(appId)) { res.status(404).json({ error: "Not found" }); return; }
  const parsed = SubmitBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Invalid evaluation" }); return; }
  const d = parsed.data;
  const [row] = await db
    .select({ app: applicationsTable, rec: recruitmentsTable })
    .from(applicationsTable)
    .leftJoin(recruitmentsTable, eq(applicationsTable.recruitmentId, recruitmentsTable.id))
    .where(eq(applicationsTable.id, appId))
    .limit(1);
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  const [existing] = await db
    .select({ id: evaluationsTable.id })
    .from(evaluationsTable)
    .where(and(eq(evaluationsTable.applicationId, appId), eq(evaluationsTable.evaluatorId, me.id), eq(evaluationsTable.stage, d.stage)))
    .limit(1);
  // 지금 그 단계 평가를 받는 지원서이거나, 내가 이미 낸 평가를 고치는 경우만.
  if (evaluableStage(row.app) !== d.stage && !existing) {
    res.status(409).json({ error: "지금은 이 단계 평가를 받는 지원서가 아닙니다.", code: "not_evaluable" });
    return;
  }
  const scores: Record<string, number> = { ...(d.scores ?? {}) };
  const legacy: Record<string, number | null | undefined> = {
    motivation: d.motivationScore,
    problemAwareness: d.problemAwarenessScore,
    initiative: d.initiativeScore,
    collaboration: d.collaborationScore,
    fit: d.fitScore,
  };
  for (const [k, v] of Object.entries(legacy)) if (v != null && scores[k] == null) scores[k] = v;
  const keys = new Set(itemsForStage(rubricFor(row.rec), d.stage).map((i) => i.key));
  for (const k of Object.keys(scores)) if (!keys.has(k)) delete scores[k];

  const values = {
    applicationId: appId,
    evaluatorId: me.id,
    stage: d.stage,
    scores,
    // 옛 다섯 칸도 채워 둔다(옛 집계·내보내기가 읽는다).
    motivationScore: scores.motivation ?? null,
    problemAwarenessScore: scores.problemAwareness ?? null,
    initiativeScore: scores.initiative ?? null,
    collaborationScore: scores.collaboration ?? null,
    fitScore: scores.fit ?? null,
    overallScore: d.overallScore,
    recommendation: d.recommendation,
    comment: d.comment ?? null,
    updatedAt: new Date(),
  };
  const [saved] = await db
    .insert(evaluationsTable)
    .values(values)
    .onConflictDoUpdate({
      target: [evaluationsTable.applicationId, evaluationsTable.evaluatorId, evaluationsTable.stage],
      set: {
        scores: values.scores,
        motivationScore: values.motivationScore,
        problemAwarenessScore: values.problemAwarenessScore,
        initiativeScore: values.initiativeScore,
        collaborationScore: values.collaborationScore,
        fitScore: values.fitScore,
        overallScore: values.overallScore,
        recommendation: values.recommendation,
        comment: values.comment,
        updatedAt: values.updatedAt,
      },
    })
    .returning();
  // 서류 평가가 최소 수만큼 모이면 '서류 검토 완료'(설계 11 §2).
  if (d.stage === "document_review") await recomputeReviewStage(appId);
  res.json(evalShape(saved, me.name));
});

export default router;
