import { useState } from "react";
import { useCohortScope } from "@/lib/cohort-scope";
import { ActivityRecordsSection } from "@/pages/admin/activity-records";
import { ArtifactsSection } from "@/pages/admin/artifacts";
import { FeedbackSection } from "@/pages/admin/feedback";
import { CohortSummaryBody } from "@/pages/admin/cohort-summary";

/**
 * 「기수 → 기록」(설계 12). 옛 「성장 기록」 묶음(활동 기록·산출물·피드백·리포트)을 한 탭에.
 * 학생 한 명·팀 하나의 기록은 학생 상세·팀 상세에서 본다 — 여기는 기수 전체 모아보기.
 * 옛 주소는 ?view= 로 넘어온다(App.tsx).
 */
type View = "summary" | "activity" | "artifacts" | "feedback";
const VIEWS: { key: View; label: string }[] = [
  { key: "summary", label: "기수 요약" },
  { key: "activity", label: "활동 기록" },
  { key: "artifacts", label: "산출물" },
  { key: "feedback", label: "피드백" },
];

function initialView(): View {
  const q = new URLSearchParams(window.location.search).get("view") as View | null;
  return q && VIEWS.some((v) => v.key === q) ? q : "summary";
}

export default function AdminRecords() {
  const [view, setView] = useState<View>(initialView);
  const scope = useCohortScope();
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-serif font-bold">기록</h1>
          <p className="mt-1 text-sm text-muted-foreground">기수 전체의 성장 기록입니다. 학생 한 명의 타임라인·리포트는 「학생」 → 학생 상세에서 봅니다.</p>
        </div>
        <div className="inline-flex flex-wrap rounded-full border bg-muted/40 p-0.5 text-sm" role="tablist" aria-label="보기">
          {VIEWS.map((v) => (
            <button
              key={v.key}
              type="button"
              role="tab"
              aria-selected={view === v.key}
              onClick={() => setView(v.key)}
              className={`rounded-full px-4 py-1.5 transition-colors ${view === v.key ? "bg-background font-semibold text-primary shadow-sm" : "text-muted-foreground"}`}
              data-testid={`records-view-${v.key}`}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>
      {view === "summary" ? (
        scope.cohortId ? (
          <CohortSummaryBody id={scope.cohortId} embedded />
        ) : (
          <p className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">위쪽 기수 고르기에서 기수를 하나 고르면 그 기수의 활동 요약이 보입니다.</p>
        )
      ) : view === "activity" ? (
        <ActivityRecordsSection embedded />
      ) : view === "artifacts" ? (
        <ArtifactsSection embedded />
      ) : (
        <FeedbackSection embedded />
      )}
    </>
  );
}
