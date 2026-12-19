import { DEFAULT_RUBRIC, type Rubric, type RubricItem } from "@workspace/db";

/**
 * 공고의 평가 기준(설계 11). 공고에 따로 정한 게 없으면 코드 기본값.
 * 단계 이름(EvaluationStage)과 기준 칸 이름이 달라서 여기서 잇는다.
 */
export function rubricFor(rec: { rubric: Rubric | null } | null | undefined): Rubric {
  const r = rec?.rubric;
  return {
    document: r?.document?.length ? r.document : DEFAULT_RUBRIC.document,
    interview: r?.interview?.length ? r.interview : DEFAULT_RUBRIC.interview,
  };
}

export function itemsForStage(rubric: Rubric, stage: "document_review" | "interview"): RubricItem[] {
  return stage === "interview" ? rubric.interview : rubric.document;
}

/** 서류 단계 = 서류 평가를 받는 단계, 면접 예정·완료 = 면접 평가를 받는 단계. */
export const DOC_STAGES = ["submitted", "document_review", "document_review_completed"] as const;
export const INTERVIEW_STAGES = ["interview_scheduled", "interview_completed"] as const;

export function evaluableStage(app: { applicationStatus: string; finalDecision: string }): "document_review" | "interview" | null {
  if (app.finalDecision !== "pending") return null;
  if ((DOC_STAGES as readonly string[]).includes(app.applicationStatus)) return "document_review";
  if ((INTERVIEW_STAGES as readonly string[]).includes(app.applicationStatus)) return "interview";
  return null;
}
