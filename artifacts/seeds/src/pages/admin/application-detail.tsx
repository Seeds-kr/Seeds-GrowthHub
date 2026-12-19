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
    const docs = (application?.assignments ?? []).filter((a) => a.stage === "document_review");
    const pending = docs.filter((a) => a.status !== "completed").length;
    const warn = docs.length === 0 ? "\n\n⚠️ 서류 평가자가 배정되지 않았습니다." : pending > 0 ? `\n\n⚠️ 아직 ${pending}명의 평가가 들어오지 않았습니다.` : "";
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

          {/* Assignments */}
          <div className="rounded-lg bg-card border border-border p-6">
            <h2 className="text-lg font-serif font-bold border-b border-border pb-2 mb-4">
              평가자 배정
            </h2>
            <div className="space-y-2 mb-4">
              {application.assignments.length === 0 ? (
                <p className="text-sm text-muted-foreground">배정된 평가자가 없습니다.</p>
              ) : (
                application.assignments.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between border border-border p-3 text-sm"
                    data-testid={`assignment-${a.id}`}
                  >
                    <div>
                      <span className="font-medium">{a.evaluatorName}</span>
                      <span className="text-muted-foreground"> · {a.evaluatorEmail}</span>
                      <span className="text-muted-foreground"> · {stageLabels[a.stage] ?? a.stage}</span>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      className=""
                      onClick={() => handleDelete(a.id)}
                      data-testid={`button-unassign-${a.id}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                ))
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
              <div>
                <Label>평가자</Label>
                <Select value={newEvaluatorId} onValueChange={setNewEvaluatorId}>
                  <SelectTrigger className="" data-testid="select-evaluator">
                    <SelectValue placeholder="평가자 선택" />
                  </SelectTrigger>
                  <SelectContent>
                    {evaluatorOptions.map((u) => (
                      <SelectItem key={u.id} value={String(u.id)}>
                        {u.name} ({u.email})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>단계</Label>
                <Select
                  value={newStage}
                  onValueChange={(v) => setNewStage(v as EvaluationStage)}
                >
                  <SelectTrigger className="" data-testid="select-new-stage">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(stageLabels).map(([k, v]) => (
                      <SelectItem key={k} value={k}>{v}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                onClick={handleAssign}
                disabled={createAssignment.isPending || !newEvaluatorId}
                className=""
                data-testid="button-assign"
              >
                <UserPlus className="w-4 h-4 mr-2" />
                배정
              </Button>
            </div>
          </div>

          {/* Evaluations */}
          <div className="rounded-lg bg-card border border-border p-6">
            <h2 className="text-lg font-serif font-bold border-b border-border pb-2 mb-4">
              평가 결과
              {application.avgDocReviewScore !== null && (
                <span className="ml-2 text-sm font-normal text-muted-foreground">
                  서류 평균: {application.avgDocReviewScore.toFixed(2)}
                </span>
              )}
            </h2>
            {application.evaluations.length === 0 ? (
              <p className="text-sm text-muted-foreground">제출된 평가서가 없습니다.</p>
            ) : (
              <div className="space-y-4">
                {application.evaluations.map((e) => (
                  <div key={e.id} className="border border-border p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="font-medium">
                        {e.evaluatorName} <span className="text-muted-foreground">· {stageLabels[e.stage] ?? e.stage}</span>
                      </div>
                      <Badge className="font-normal">
                        {recommendationLabels[e.recommendation] ?? e.recommendation}
                      </Badge>
                    </div>
                    <div className="text-sm text-muted-foreground">
                      종합 {e.overallScore} / 5
                      {e.motivationScore !== null && ` · 동기 ${e.motivationScore}`}
                      {e.problemAwarenessScore !== null && ` · 문제 ${e.problemAwarenessScore}`}
                      {e.initiativeScore !== null && ` · 주도 ${e.initiativeScore}`}
                      {e.collaborationScore !== null && ` · 협업 ${e.collaborationScore}`}
                      {e.fitScore !== null && ` · 적합 ${e.fitScore}`}
                    </div>
                    {e.comment && (
                      <p className="text-sm whitespace-pre-wrap bg-muted/30 p-3 border border-border/50">
                        {e.comment}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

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
          <div className="bg-muted border border-border p-6 sticky top-24 space-y-4">
            <h2 className="text-lg font-serif font-bold">심사 단계 / 메모</h2>
            <div className="space-y-2">
              <div className="text-sm">
                지금 단계: <span className="font-semibold" data-testid="current-stage">{lifecycleLabels[application.applicationStatus] ?? application.applicationStatus}</span>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                단계는 저절로 바뀝니다 — 평가자를 배정하면 <b>서류 검토 중</b>, 배정된 평가가 모두 들어오면 <b>서류 검토 완료</b>,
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
