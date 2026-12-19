import { InterviewGrid } from "@/components/recruit/InterviewGrid";
import { MentorEvalHub } from "@/components/mentor/MentorEvalHub";

/** 멘토 「평가 → 면접 시간·면접관」. 되는 시간을 칠하고, 예약된 면접에 스스로 들어간다(설계 11 §3). */
export default function MentorInterviewTimes() {
  return (
    <MentorEvalHub>
      <p className="mb-6 max-w-3xl text-sm text-muted-foreground">
        서류 발표 전까지 면접에 들어갈 수 있는 시간을 모두 칠해 주세요. 지원자가 예약하면 아래 「예약된 면접」에서 들어갈 면접을 직접 고르고,
        들어간 면접은 「지원서 평가」 맨 위 「내가 들어갈 면접」에 시간과 링크가 뜹니다.
      </p>
      <InterviewGrid applicationHref={(id) => `/mentor/evaluations/applications/${id}`} />
    </MentorEvalHub>
  );
}
