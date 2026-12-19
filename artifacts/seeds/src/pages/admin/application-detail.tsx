import { REFERRAL_LABEL } from "@/lib/referral";
import { useParams, Link } from "wouter";
import {
  useGetApplication,
  useUpdateApplication,
  useListUsers,
  useCreateAssignment,
  useDeleteAssignment,
  useUpsertInterview,
  useSetFinalDecision,
  getGetApplicationQueryKey,
  getListApplicationsQueryKey,
  useAdminMe,
  getAdminMeQueryKey,
} from "@workspace/api-client-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/mvp3-api";
import { Loader2, ArrowLeft, Save, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { useEffect, useState } from "react";
import { format } from "date-fns";
import {
  ApplicationLifecycleStatus,
  EvaluationStage,
  FinalDecision,
  InterviewStatus,
} from "@workspace/api-zod";
import {
  MANUAL_LIFECYCLE_STAGES,
  lifecycleLabels,
  finalDecisionLabels,
  interviewStatusLabels,
  stageLabels,
  recommendationLabels,
} from "@/lib/seeds-labels";
import { ResourceMissing } from "@/components/ResourceMissing";

export default function AdminApplicationDetail() {
  const { id } = useParams();
  const appId = id ? parseInt(id, 10) : 0;
  const { data: application, isLoading } = useGetApplication(appId, {
    query: { enabled: !!appId, queryKey: getGetApplicationQueryKey(appId) },
  });

  const updateMutation = useUpdateApplication();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const mentorsQ = useListUsers({ role: "mentor" });
  const adminsQ = useListUsers({ role: "admin" });
  const evaluatorItems = [
    ...(adminsQ.data?.items ?? []),
    ...(mentorsQ.data?.items ?? []),
  ].filter((u, i, arr) => arr.findIndex((x) => x.id === u.id) === i);
  const evaluators = { data: { items: evaluatorItems, total: evaluatorItems.length } };
  const createAssignment = useCreateAssignment();
  const deleteAssignment = useDeleteAssignment();
  const upsertInterview = useUpsertInterview();
  const setFinal = useSetFinalDecision();

  const [lifecycle, setLifecycle] = useState<ApplicationLifecycleStatus | "">("");
  const [adminNote, setAdminNote] = useState("");

  // Assignment form state
  const [newEvaluatorId, setNewEvaluatorId] = useState("");
  const [newStage, setNewStage] = useState<EvaluationStage>("document_review");

  // Interview state
  const [interviewScheduledAt, setInterviewScheduledAt] = useState("");
  const [interviewLocation, setInterviewLocation] = useState("");
  const [interviewNote, setInterviewNote] = useState("");
  const [interviewStatus, setInterviewStatus] = useState<InterviewStatus>("not_scheduled");

  // Final decision
  const [finalDecision, setFinalDecisionState] = useState<FinalDecision>("pending");
  const [decisionReason, setDecisionReason] = useState("");

  useEffect(() => {
    if (!application) return;
    setLifecycle(application.applicationStatus);
    setAdminNote(application.adminNote || "");
    if (application.interview) {
      setInterviewScheduledAt(
        application.interview.scheduledAt
          ? application.interview.scheduledAt.slice(0, 16)
          : "",
      );
      setInterviewLocation(application.interview.locationOrLink ?? "");
      setInterviewNote(application.interview.interviewerNote ?? "");
      setInterviewStatus(application.interview.status);
    }
    setFinalDecisionState(application.finalDecision);
  }, [application]);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: getGetApplicationQueryKey(appId) });
    queryClient.invalidateQueries({ queryKey: getListApplicationsQueryKey() });
  };

  // 서류 합격/불합격(설계 10 §3). 단계는 평가 배정·제출로 저절로 움직이고, 사람이 정하는 것은 이것 하나다.
  const documentDecision = useMutation({
    mutationFn: (pass: boolean) =>
      api(`/admin/applications/${appId}/document-decision`, { method: "POST", body: { pass } }),
    onSuccess: (_d, pass) => {
      toast({ title: pass ? "서류 합격 — 지원자가 면접 시간을 고를 수 있습니다" : "서류 불합격으로 정했습니다", description: "지원자에게 결과 메일을 보냈습니다." });
      refresh();
    },
    onError: (e) =>
      toast({ title: "정하지 못했습니다", description: e instanceof ApiError ? (e.data as { error?: string })?.error : undefined, variant: "destructive" }),
  });
  const decideDocument = (pass: boolean) => {
    // 배정이 없어졌다(설계 11) — 서류 평가가 하나도 없을 때만 경고한다.
    const docs = (application?.evaluations ?? []).filter((e) => e.stage === "document_review");
    const warn = docs.length === 0 ? "\n\n⚠️ 아직 서류 평가가 하나도 없습니다." : "";
    const msg = pass
      ? `서류 합격으로 정할까요? 지원자가 로그인해 면접 시간을 고를 수 있게 되고, 결과 메일이 갑니다.${warn}`
      : `서류 불합격으로 정할까요? 최종 결정이 '불합격' 이 되고 결과 메일이 갑니다. 지원자 계정은 7일 뒤 삭제됩니다.${warn}`;
    if (confirm(msg)) documentDecision.mutate(pass);
  };
  const inDocStage =
    !!application &&
    application.finalDecision === "pending" &&
    ["submitted", "document_review", "document_review_completed"].includes(application.applicationStatus);

  const handleSaveStatus = () => {
    if (!lifecycle) return;
    updateMutation.mutate(
      {
        id: appId,
        // 단계(applicationStatus)를 보낸다. 레거시 `status` 는 더 보내지 않는다 —
        // 결과 값(합격/불합격)까지 담고 있어서 최종 결정과 갈라지던 컬럼이다.
        data: {
          applicationStatus: lifecycle as ApplicationLifecycleStatus,
          adminNote: adminNote || null,
        },
      },
      {
        onSuccess: () => {
          toast({ title: "저장 완료" });
          refresh();
        },
        onError: () => {
          toast({ title: "저장 실패", variant: "destructive" });
        },
      },
    );
  };

  const handleAssign = () => {
    const eid = Number(newEvaluatorId);
    if (!Number.isFinite(eid) || eid <= 0) return;
    createAssignment.mutate(
      { id: appId, data: { evaluatorId: eid, stage: newStage } },
      {
        onSuccess: () => {
          toast({ title: "평가자 배정 완료" });
          setNewEvaluatorId("");
          refresh();
        },
        onError: (err: any) => {
          if (err?.status === 409) {
            toast({
              title: "이미 배정된 평가자입니다.",
              variant: "destructive",
            });
          } else {
            toast({ title: "배정 실패", variant: "destructive" });
          }
        },
      },
    );
  };

  const handleDelete = (assignmentId: number) => {
    deleteAssignment.mutate(
      { appId, assignmentId },
      {
        onSuccess: () => {
          toast({ title: "배정 해제 완료" });
          refresh();
        },
      },
    );
  };

  const handleSaveInterview = () => {
    upsertInterview.mutate(
      {
        id: appId,
        data: {
          scheduledAt: interviewScheduledAt
            ? new Date(interviewScheduledAt).toISOString()
            : null,
          locationOrLink: interviewLocation || null,
          interviewerNote: interviewNote || null,
          status: interviewStatus,
        },
      },
      {
        onSuccess: () => {
          toast({ title: "면접 정보 저장 완료" });
          refresh();
        },
        onError: () =>
          toast({ title: "면접 정보 저장 실패", variant: "destructive" }),
      },
    );
  };

  const handleFinal = () => {
    if (decisionReason.trim().length === 0) {
      toast({ title: "사유를 입력하세요.", variant: "destructive" });
      return;
    }
    setFinal.mutate(
      {
        id: appId,
        data: { finalDecision, reason: decisionReason.trim() },
      },
      {
        onSuccess: () => {
          toast({ title: "최종 결정 저장 완료" });
          setDecisionReason("");
          refresh();
        },
        onError: () =>
          toast({ title: "결정 저장 실패", variant: "destructive" }),
      },
    );
  };

  // 로딩과 "없음"을 갈라야 한다. 하나로 묶으면 없는 자료를 열었을 때
  // 스피너가 영원히 돈다(느린 건지 없는 건지 알 수 없다).
  if (isLoading) {
    return (
      <>
        <div className="flex justify-center py-24">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      </>
    );
  }
  if (!application) {
    return (
      <>
        <ResourceMissing label="지원서" backHref="/admin/applications" />
      </>
    );
  }
  const evaluatorOptions = (evaluators.data?.items ?? []).filter((u) => u.isActive);

  return (
    <>
      <div className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Link href="/admin/applications">
            <Button variant="outline" size="icon" className="">
              <ArrowLeft className="w-4 h-4" />
            </Button>
          </Link>
          <div>
            <h1 className="text-2xl font-serif font-bold">{application.name} 지원서</h1>
            <div className="flex items-center gap-2 mt-1">
              <Badge variant="secondary" className="font-normal">
                {lifecycleLabels[application.applicationStatus] ?? application.applicationStatus}
              </Badge>
              <Badge variant="outline" className="font-normal">
                최종: {finalDecisionLabels[application.finalDecision] ?? application.finalDecision}
              </Badge>
            </div>
          </div>
        </div>
      </div>

      <div className="grid md:grid-cols-3 gap-8">
        <div className="md:col-span-2 space-y-6">
          {/* Basic info */}
          <div className="rounded-lg bg-card border border-border p-6 space-y-4">
            <h2 className="text-lg font-serif font-bold border-b border-border pb-2">
              기본 정보
            </h2>
            <div className="grid grid-cols-2 gap-y-3 gap-x-8 text-sm">
              <Field label="이메일" value={application.email} />
              <Field label="연락처" value={application.phone} />
              <Field label="학교" value={application.school} />
              <Field label="학년" value={application.grade} />
              <Field label="출생연도" value={`${application.birthYear}`} />
              <Field label="관심분야" value={application.interestArea} />
              <Field
                label="처음 알게 된 곳"
                value={
                  application.referralSource
                    ? `${REFERRAL_LABEL[application.referralSource] ?? application.referralSource}${application.referralDetail ? ` · ${application.referralDetail}` : ""}`
                    : "응답 없음"
                }
              />
              <Field
                label="접한 곳 전부"
                value={(application.referralSources ?? []).map((k) => REFERRAL_LABEL[k] ?? k).join(", ") || "—"}
              />
            </div>
          </div>

          {/* Detailed responses */}
          <div className="rounded-lg bg-card border border-border p-6 space-y-6">
            <h2 className="text-lg font-serif font-bold border-b border-border pb-2">
              상세 응답
            </h2>
            <ResponseBlock label="지원 동기" value={application.motivation} />
            <ResponseBlock label="관련 경험" value={application.experience} />
            <ResponseBlock label="문제 인식" value={application.problemAwareness} />
            <ResponseBlock label="기대하는 점" value={application.expectation} />
          </div>

          {/* 평가 현황(설계 11 §2) — 배정 없이 운영진·멘토 누구나 평가한다. 단계별로 모아 본다. */}
          <EvaluationSummary application={application as unknown as AppWithRubric} appId={appId} />

          {/* Decision logs */}
          <div className="rounded-lg bg-card border border-border p-6">
            <h2 className="text-lg font-serif font-bold border-b border-border pb-2 mb-4">
              결정 이력
            </h2>
            {application.decisionLogs.length === 0 ? (
              <p className="text-sm text-muted-foreground">변경 이력이 없습니다.</p>
            ) : (
              <ul className="space-y-3 text-sm">
                {application.decisionLogs.map((l) => (
                  <li key={l.id} className="border-l-2 border-primary pl-3">
                    <div>
                      <span className="font-medium">
                        {l.previousDecision ? finalDecisionLabels[l.previousDecision] : "—"}
                        {" → "}
                        {finalDecisionLabels[l.newDecision] ?? l.newDecision}
                      </span>
                      <span className="text-muted-foreground">
                        {" "}· {l.changedByName ?? "삭제된 사용자"} · {format(new Date(l.createdAt), "yyyy-MM-dd HH:mm")}
                      </span>
                    </div>
                    {l.reason && <div className="text-muted-foreground mt-1">{l.reason}</div>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="space-y-6">
          {/* MVP1 status / note */}
          <div className="bg-muted border border-border p-6 space-y-4">
            <h2 className="text-lg font-serif font-bold">심사 단계 / 메모</h2>
            <div className="space-y-2">
              <div className="text-sm">
                지금 단계: <span className="font-semibold" data-testid="current-stage">{lifecycleLabels[application.applicationStatus] ?? application.applicationStatus}</span>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                단계는 저절로 바뀝니다 — 서류 평가가 들어오기 시작하면 <b>서류 검토 중</b>, 정한 수만큼 모이면 <b>서류 검토 완료</b>,
                서류 합격 뒤 지원자가 면접 시간을 고르면 <b>면접 예정</b>, 면접 기록을 완료로 저장하면 <b>면접 완료</b>.
              </p>
              {inDocStage ? (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <Button onClick={() => decideDocument(true)} disabled={documentDecision.isPending} data-testid="button-document-pass">
                    서류 합격
                  </Button>
                  <Button variant="outline" onClick={() => decideDocument(false)} disabled={documentDecision.isPending} data-testid="button-document-fail">
                    서류 불합격
                  </Button>
                </div>
              ) : null}
            </div>
            <details className="rounded border border-border bg-background/60 p-2 text-sm">
              <summary className="cursor-pointer text-xs text-muted-foreground">단계 직접 바꾸기 (예외 — 잘못 바뀌었을 때만)</summary>
            <div className="mt-2">
              <Label>심사 단계</Label>
              <Select
                value={lifecycle}
                onValueChange={(v) => setLifecycle(v as ApplicationLifecycleStatus)}
              >
                <SelectTrigger className="bg-background" data-testid="select-lifecycle">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MANUAL_LIFECYCLE_STAGES.map((k) => (
                    <SelectItem key={k} value={k}>{lifecycleLabels[k] ?? k}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {/* 면접·최종 결정 단계는 여기서 고르지 않는다. 각각 아래 면접 폼과
                  최종 결정 버튼이 쓴다 — 한 사실을 두 곳에서 적으면 갈라진다. */}
              <p className="mt-1 text-xs text-muted-foreground">
                면접 예정·완료는 아래 면접 일정에서, 합격·불합격은 최종 결정에서 정합니다. 바꾼 뒤 아래 저장을 누르세요.
              </p>
            </div>
            </details>
            <div>
              <Label>관리자 메모</Label>
              <Textarea
                className="min-h-[120px] bg-background resize-none"
                value={adminNote}
                onChange={(e) => setAdminNote(e.target.value)}
                data-testid="input-admin-note"
              />
            </div>
            <Button
              onClick={handleSaveStatus}
              disabled={updateMutation.isPending}
              className="w-full"
              data-testid="button-save-status"
            >
              <Save className="w-4 h-4 mr-2" />
              저장
            </Button>
          </div>

          {/* Interview */}
          <div className="bg-muted border border-border p-6 space-y-3">
            <h2 className="text-lg font-serif font-bold">면접 일정</h2>
            <div>
              <Label>일시</Label>
              <Input
                type="datetime-local"
                value={interviewScheduledAt}
                onChange={(e) => setInterviewScheduledAt(e.target.value)}
                className="bg-background"
                data-testid="input-interview-when"
              />
            </div>
            <div>
              <Label>장소 / 링크</Label>
              <Input
                value={interviewLocation}
                onChange={(e) => setInterviewLocation(e.target.value)}
                className="bg-background"
                data-testid="input-interview-location"
              />
            </div>
            <div>
              <Label>상태</Label>
              <Select
                value={interviewStatus}
                onValueChange={(v) => setInterviewStatus(v as InterviewStatus)}
              >
                <SelectTrigger className="bg-background" data-testid="select-interview-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(interviewStatusLabels).map(([k, v]) => (
                    <SelectItem key={k} value={k}>{v}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>면접관 메모</Label>
              <Textarea
                className="min-h-[80px] bg-background resize-none"
                value={interviewNote}
                onChange={(e) => setInterviewNote(e.target.value)}
                data-testid="input-interview-note"
              />
            </div>
            <Button
              onClick={handleSaveInterview}
              disabled={upsertInterview.isPending}
              className="w-full"
              data-testid="button-save-interview"
            >
              <Save className="w-4 h-4 mr-2" />
              면접 정보 저장
            </Button>
          </div>

          {/* Final decision */}
          <div className="bg-muted border border-border p-6 space-y-3">
            <h2 className="text-lg font-serif font-bold">최종 결정</h2>
            <div>
              <Label>결과</Label>
              <Select
                value={finalDecision}
                onValueChange={(v) => setFinalDecisionState(v as FinalDecision)}
              >
                <SelectTrigger className="bg-background" data-testid="select-final-decision">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(finalDecisionLabels).map(([k, v]) => (
                    <SelectItem key={k} value={k}>{v}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>사유 *</Label>
              <Textarea
                className="min-h-[80px] bg-background resize-none"
                value={decisionReason}
                onChange={(e) => setDecisionReason(e.target.value)}
                data-testid="input-decision-reason"
              />
            </div>
            <Button
              onClick={handleFinal}
              disabled={setFinal.isPending}
              className="w-full"
              data-testid="button-save-decision"
            >
              <Save className="w-4 h-4 mr-2" />
              최종 결정 저장
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-sm text-muted-foreground mb-1">{label}</div>
      <div className="font-medium">{value}</div>
    </div>
  );
}

function ResponseBlock({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-sm font-semibold mb-2">{label}</div>
      <div className="whitespace-pre-wrap text-sm leading-relaxed bg-muted/30 p-4 border border-border/50">
        {value}
      </div>
    </div>
  );
}


type RubricItem = { key: string; label: string };
type EvalRow = {
  id: number;
  evaluatorName: string;
  stage: string;
  overallScore: number;
  recommendation: string;
  comment: string | null;
  scores?: Record<string, number>;
  motivationScore?: number | null;
  problemAwarenessScore?: number | null;
  initiativeScore?: number | null;
  collaborationScore?: number | null;
  fitScore?: number | null;
};
type AppWithRubric = {
  evaluations: EvalRow[];
  rubric?: { document: RubricItem[]; interview: RubricItem[] };
  minEvaluations?: number;
  interviewers?: { userId: number; name: string; source: string }[];
  applicationStatus?: string;
};

/** 단계별 평가 모음: 건수·종합 평균·항목 평균, 그 아래 한 사람씩. 운영진만 모아 본다. */
function EvaluationSummary({ application, appId }: { application: AppWithRubric; appId: number }) {
  const legacy = (e: EvalRow): Record<string, number> =>
    e.scores && Object.keys(e.scores).length
      ? e.scores
      : Object.fromEntries(
          Object.entries({ motivation: e.motivationScore, problemAwareness: e.problemAwarenessScore, initiative: e.initiativeScore, collaboration: e.collaborationScore, fit: e.fitScore })
            .filter(([, v]) => v != null) as [string, number][],
        );
  const avg = (ns: number[]) => (ns.length ? (ns.reduce((x, y) => x + y, 0) / ns.length).toFixed(1) : "–");
  const parts = [
    { stage: "document_review", title: "서류 평가", items: application.rubric?.document ?? [] },
    { stage: "interview", title: "면접 평가", items: application.rubric?.interview ?? [] },
  ];
  return (
    <div className="rounded-lg bg-card border border-border p-6" data-testid="evaluation-summary">
      <h2 className="text-lg font-serif font-bold border-b border-border pb-2 mb-4">평가 현황</h2>
      <p className="mb-4 text-xs text-muted-foreground">
        평가자 배정 없이 운영진·멘토 누구나 「모집 → 내 평가」에서 평가합니다. 서류 평가가 {application.minEvaluations ?? 1}건 모이면 '서류 검토 완료'가 됩니다.
      </p>
      <div className="space-y-6">
        {parts.map((pt) => {
          const evs = application.evaluations.filter((e) => e.stage === pt.stage);
          // 면접이 잡혔으면(면접관 0명이어도) 면접 칸을 보여 준다 — 면접관은 스스로 들어간다(2026-12-19).
          const booked = application.applicationStatus === "interview_scheduled" || application.applicationStatus === "interview_completed";
          if (pt.stage === "interview" && evs.length === 0 && !booked && !(application.interviewers ?? []).length) return null;
          return (
            <div key={pt.stage}>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h3 className="font-semibold">{pt.title} {evs.length}건</h3>
                {evs.length ? (
                  <span className="text-sm text-muted-foreground">
                    종합 평균 <b className="text-foreground">{avg(evs.map((e) => e.overallScore))}</b>
                    {pt.items.map((i) => ` · ${i.label} ${avg(evs.map((e) => legacy(e)[i.key]).filter((n): n is number => n != null))}`).join("")}
                  </span>
                ) : null}
              </div>
              {pt.stage === "interview" ? <InterviewersLine appId={appId} initial={application.interviewers ?? []} booked={booked} /> : null}
              {evs.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">아직 평가가 없습니다.</p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {evs.map((e) => (
                    <li key={e.id} className="rounded-md border border-border p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{e.evaluatorName}</span>
                        <span className="flex items-center gap-2">
                          <span className="tabular-nums">종합 {e.overallScore}</span>
                          <Badge variant="outline" className="font-normal">{recommendationLabels[e.recommendation] ?? e.recommendation}</Badge>
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {pt.items.map((i) => `${i.label} ${legacy(e)[i.key] ?? "–"}`).join(" · ")}
                      </div>
                      {e.comment ? <p className="mt-2 whitespace-pre-wrap leading-relaxed">{e.comment}</p> : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}


/** 면접관(설계 11 §3) — 칠했다고 저절로 들어가지 않는다. 예약된 지원자를 보고 스스로 들어가기/빠지기. */
function InterviewersLine({ appId, initial, booked }: { appId: number; initial: { userId: number; name: string; source: string }[]; booked: boolean }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: me } = useAdminMe({ query: { retry: false, queryKey: getAdminMeQueryKey() } });
  const [list, setList] = useState(initial);
  const [busy, setBusy] = useState(false);
  useEffect(() => setList(initial), [initial]);
  if (!list.length && !booked) return null;
  const inIt = !!me && list.some((x) => x.userId === me.id);
  const go = async (method: "POST" | "DELETE") => {
    setBusy(true);
    try {
      const r = await api<{ items: typeof list }>(`/interview-grid/applications/${appId}/join`, { method });
      setList(r.items);
      queryClient.invalidateQueries({ queryKey: getGetApplicationQueryKey(appId) });
    } catch (e) {
      toast({ title: "하지 못했습니다", description: e instanceof ApiError ? (e.data as { error?: string })?.error : undefined, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground" data-testid="interviewers">
      {list.length ? <span>면접관: {list.map((x) => x.name).join(", ")}</span> : <span className="font-medium text-destructive">면접관 없음</span>}
      <Button size="sm" variant="outline" className="h-6 px-2 text-xs" disabled={busy || !me} onClick={() => go(inIt ? "DELETE" : "POST")}>
        {inIt ? "나는 빠지기" : "나도 들어가기"}
      </Button>
    </div>
  );
}
