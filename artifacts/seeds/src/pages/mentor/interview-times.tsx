import { InterviewGrid } from "@/components/recruit/InterviewGrid";

/** 멘토도 면접관이 될 수 있다(2026-12-19 사용자 결정) — 되는 시간을 칠한다. 설계 11 §3. */
export default function MentorInterviewTimes() {
  return (
    <>
      <h1 className="mb-2 text-3xl font-serif font-bold">면접 시간</h1>
      <p className="mb-6 text-sm text-muted-foreground">면접에 들어갈 수 있는 시간을 칠해 주세요. 예약되면 「평가 → 내가 들어갈 면접」에 시간과 링크가 뜹니다.</p>
      <InterviewGrid applicationHref={(id) => `/evaluator/applications/${id}`} />
    </>
  );
}
