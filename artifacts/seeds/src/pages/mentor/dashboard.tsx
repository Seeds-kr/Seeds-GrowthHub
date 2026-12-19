import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Users, UserCircle, ClipboardList, FolderKanban, ArrowRight, CalendarClock } from "lucide-react";
import { useListMyAssignments } from "@workspace/api-client-react";
import { api } from "@/lib/mvp3-api";
import { TEAM_STATUS_LABEL, TEAM_STATUS_STYLE, type MentorDashboard as Summary } from "@/lib/mentor-api";

export default function MentorDashboard() {
  const { data } = useQuery({
    queryKey: ["mentor-dashboard"],
    queryFn: () => api<Summary>("/mentor/dashboard"),
  });

  return (
    <>
      <div className="max-w-4xl mx-auto space-y-8">
        <div>
          <h1 className="text-3xl font-bold tracking-[-0.02em]">멘토 홈</h1>
          <p className="text-muted-foreground mt-2">
            Seeds 멘토를 위한 공간입니다. 지원서를 평가하고 면접에 들어가며, 담당 팀 상태를 확인하고 피드백을 남기세요.
          </p>
        </div>

        <EvalCard />

        {data && data.teamCount > 0 && (
          <Card className="border-primary/40">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <FolderKanban className="h-4 w-4 text-primary" /> 담당 팀 {data.teamCount}개
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {data.needsCheckIn.length > 0 && (
                <div className="rounded border border-amber-500/40 bg-amber-500/5 p-3">
                  <div className="mb-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
                    상태체크가 필요한 팀 {data.needsCheckIn.length}개
                  </div>
                  <div className="space-y-1">
                    {data.needsCheckIn.map((t) => (
                      <Link key={t.projectId} href={`/mentor/projects/${t.projectId}`}
                        className="flex items-center justify-between gap-2 text-xs hover:underline">
                        <span className="min-w-0 truncate">{t.projectTitle}</span>
                        <span className="shrink-0 text-muted-foreground">
                          {t.daysSinceCheck === null ? "기록 없음" : `${t.daysSinceCheck}일 전`}
                        </span>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {data.atRisk.length > 0 && (
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-muted-foreground">주의가 필요한 팀</div>
                  {data.atRisk.map((t) => (
                    <Link key={t.projectId} href={`/mentor/projects/${t.projectId}`}
                      className="flex items-center justify-between gap-2 text-xs hover:underline">
                      <span className="min-w-0 truncate">{t.projectTitle}</span>
                      <Badge variant="outline" className={`${TEAM_STATUS_STYLE[t.teamStatus]} shrink-0 text-xs`}>
                        {TEAM_STATUS_LABEL[t.teamStatus]}
                      </Badge>
                    </Link>
                  ))}
                </div>
              )}

              {data.openSupportRequests > 0 && (
                <p className="text-xs text-muted-foreground">
                  운영진 지원 요청 {data.openSupportRequests}건이 처리 대기 중입니다.
                </p>
              )}

              {data.needsCheckIn.length === 0 && data.atRisk.length === 0 && (
                <p className="text-xs text-muted-foreground">지금 확인이 필요한 팀은 없습니다.</p>
              )}

              <Link href="/mentor/teams">
                <Button size="sm" className="gap-1">
                  담당 팀 전체 보기 <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            </CardContent>
          </Card>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card className="">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <UserCircle className="w-4 h-4 text-primary" /> 내 프로필
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground space-y-3">
              <p>공개 페이지에 표시되는 내 소개·연락처를 수정합니다.</p>
              <Link href="/mentor/profile">
                <Button size="sm" className="">프로필 편집</Button>
              </Link>
            </CardContent>
          </Card>

          <Card className="">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Users className="w-4 h-4 text-primary" /> 회원 디렉터리
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground space-y-3">
              <p>멘토 · 운영진 · 학생 명단과 연락처를 볼 수 있습니다.</p>
              <Link href="/people">
                <Button size="sm" variant="outline" className="">디렉터리 열기</Button>
              </Link>
            </CardContent>
          </Card>

        </div>
      </div>
    </>
  );
}


type GridRec = { id: number; title: string; status: string; availabilityDeadline: string | null; interviewStartOn: string | null };
const kst = (iso: string) =>
  new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit" });

/**
 * 평가·면접(2026-12-19) — 멘토 홈에서 지금 할 일을 숫자로: 남은 평가, 내가 들어갈 면접, 면접 시간 칠하기 마감.
 * 배정은 없다. 심사 중인 지원서는 누구나 평가하고, 면접은 스스로 들어간다.
 */
function EvalCard() {
  const { data } = useListMyAssignments();
  const recs = useQuery({
    queryKey: ["interview-grid-recs"],
    queryFn: () => api<{ items: GridRec[] }>("/interview-grid/recruitments"),
  });
  const todo = (data?.items ?? []).filter((a) => !a.hasEvaluation).length;
  const interviews = ((data as (typeof data & { myInterviews?: unknown[] }) | undefined)?.myInterviews ?? []).length;
  const open = (recs.data?.items ?? []).find((r) => r.status === "open" && r.availabilityDeadline && Date.parse(r.availabilityDeadline) > Date.now());
  return (
    <Card className="border-primary/40" data-testid="mentor-eval-card">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <ClipboardList className="h-4 w-4 text-primary" /> 평가 · 면접
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p className="text-muted-foreground">
          심사 중인 지원서는 운영진·멘토 누구나 평가합니다. 면접은 들어갈 수 있는 시간을 칠해 두고, 지원자가 예약하면 들어갈 면접을 직접 고릅니다.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-md border border-border p-3">
            <div className="text-xs text-muted-foreground">남은 평가</div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{data ? todo : "–"}<span className="ml-1 text-sm font-normal text-muted-foreground">건</span></div>
          </div>
          <div className="rounded-md border border-border p-3">
            <div className="text-xs text-muted-foreground">내가 들어갈 면접</div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{data ? interviews : "–"}<span className="ml-1 text-sm font-normal text-muted-foreground">건</span></div>
          </div>
          <div className="rounded-md border border-border p-3">
            <div className="flex items-center gap-1 text-xs text-muted-foreground"><CalendarClock className="h-3.5 w-3.5" aria-hidden /> 면접 시간 칠하기 마감</div>
            <div className="mt-1 text-sm font-semibold">{open ? kst(open.availabilityDeadline!) : "열린 마감 없음"}</div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/mentor/evaluations">
            <Button size="sm" className="gap-1">지원서 평가 <ArrowRight className="h-3.5 w-3.5" /></Button>
          </Link>
          <Link href="/mentor/evaluations/interviews">
            <Button size="sm" variant="outline">면접 시간 · 면접관</Button>
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
