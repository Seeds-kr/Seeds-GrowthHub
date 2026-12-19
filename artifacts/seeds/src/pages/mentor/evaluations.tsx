import { EvaluatorDashboardBody } from "@/pages/evaluator/dashboard";
import { MentorEvalHub } from "@/components/mentor/MentorEvalHub";

/** 멘토 「평가 → 지원서 평가」. 내가 들어갈 면접 + 평가할 지원서 목록. */
export default function MentorEvaluations() {
  return (
    <MentorEvalHub>
      <EvaluatorDashboardBody hideTitle />
    </MentorEvalHub>
  );
}
