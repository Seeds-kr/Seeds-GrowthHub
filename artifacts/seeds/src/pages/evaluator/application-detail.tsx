import { useEffect, useMemo, useState } from "react";
import { useEvaluatorBase } from "@/lib/evaluator-base";
import { Link, useParams } from "wouter";
import {
  useGetEvaluatorApplication,
  useSubmitEvaluation,
  getGetEvaluatorApplicationQueryKey,
  getListMyAssignmentsQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Loader2, ArrowLeft, Save } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
  stageLabels,
  recommendationLabels,
  assignmentStatusLabels,
} from "@/lib/seeds-labels";
import type { EvaluationStage, Recommendation } from "@workspace/api-zod";

export default function EvaluatorApplicationDetail() {
  const { id } = useParams();
  const appId = id ? parseInt(id, 10) : 0;
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data, isLoading, error } = useGetEvaluatorApplication(appId, {
    query: {
      enabled: !!appId,
      queryKey: getGetEvaluatorApplicationQueryKey(appId),
    },
  });

  const submit = useSubmitEvaluation();
  const base = useEvaluatorBase();
  const stages = useMemo(
    () => (data?.myAssignments ?? []).map((a) => a.stage),
    [data],
  );
  const [stage, setStage] = useState<EvaluationStage>("document_review");
  // 새 평가는 빈 칸에서 시작한다. 항목은 공고의 평가 기준(설계 11) — 서류·면접이 다르다.
  const [scores, setScores] = useState<Record<string, number | null>>({});
  const [overallScore, setOverallScore] = useState<number | null>(null);
  const [recommendation, setRecommendation] = useState<Recommendation>("accept");
  const [comment, setComment] = useState("");

  // Pick first available stage by default; load existing eval values if present
  useEffect(() => {
    if (!data) return;
    const defaultStage = stages[0] ?? "document_review";
    setStage(defaultStage);
  }, [data, stages]);

  useEffect(() => {
    if (!data) return;
    const existing = data.myEvaluations.find((e) => e.stage === stage) as (typeof data.myEvaluations)[number] & { scores?: Record<string, number> } | undefined;
    if (existing) {
      setScores({ ...(existing.scores ?? {}) });
      setOverallScore(existing.overallScore);
      setRecommendation(existing.recommendation);
      setComment(existing.comment ?? "");
    } else {
      setScores({});
      setOverallScore(null);
      setRecommendation("accept");
      setComment("");
    }
  }, [data, stage]);

  type RubricItem = { key: string; label: string; description?: string; anchors?: Record<string, string | undefined> };
  const extra = data as (typeof data & {
    rubric?: { document: RubricItem[]; interview: RubricItem[] };
    otherEvaluations?: { id: number; evaluatorName: string; stage: string; scores?: Record<string, number>; overallScore: number; recommendation: string; comment: string | null }[];
    recruitmentTitle?: string | null;
  }) | undefined;
  const items: RubricItem[] = (stage === "interview" ? extra?.rubric?.interview : extra?.rubric?.document) ?? [];
  const others = (extra?.otherEvaluations ?? []).filter((e) => e.stage === stage);

  const itemScores = items.map((i) => scores[i.key]).filter((n): n is number => n != null);
  const itemAverage = itemScores.length ? itemScores.reduce((a, b) => a + b, 0) / itemScores.length : null;

  const handleSubmit = () => {
    if (overallScore == null) {
      toast({ title: "종합 점수를 골라 주세요", variant: "destructive" });
      return;
    }
    submit.mutate(
      {
        id: appId,
        // 항목 점수는 scores 로 보낸다(생성된 요청 타입에는 없는 칸이라 넓혀 보낸다 — 서버가 따로 읽는다).
        data: {
          stage,
          overallScore,
          recommendation,
          comment: comment.trim() || null,
          scores: Object.fromEntries(Object.entries(scores).filter(([, v]) => v != null)),
        } as Parameters<typeof submit.mutate>[0]["data"],
      },
      {
        onSuccess: () => {
          toast({ title: "평가서 저장 완료" });
          queryClient.invalidateQueries({
            queryKey: getGetEvaluatorApplicationQueryKey(appId),
          });
          queryClient.invalidateQueries({
            queryKey: getListMyAssignmentsQueryKey(),
          });
        },
        onError: () => {
          toast({
            title: "저장 실패",
            description: "평가서 저장 중 오류가 발생했습니다.",
            variant: "destructive",
          });
        },
      },
    );
  };

  if (isLoading) {
    return (
      <>
        <div className="flex justify-center py-24">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      </>
    );
  }

  if (error || !data) {
    return (
      <>
        <div className="rounded-lg bg-card border border-border p-8 text-center">
          <p className="text-muted-foreground">
            이 지원서를 열람할 권한이 없거나 존재하지 않습니다.
          </p>
          <Link href={base}>
            <Button variant="outline" className="mt-4">
              목록으로
            </Button>
          </Link>
        </div>
      </>
    );
  }

  const app = data.application;
  // 면접 시간·장소(링크) — 이 지원서의 평가자에게 보인다(설계 10 §4). 생성 타입에는 없는 칸이라 넓혀 읽는다.
  const interview = (data as typeof data & {
    interview?: { scheduledAt: string | null; locationOrLink: string | null; status: string } | null;
  }).interview;

  return (
    <>
      <div className="mb-6 flex items-center gap-4">
        <Link href={base}>
          <Button variant="outline" size="icon" className="">
            <ArrowLeft className="w-4 h-4" />
          </Button>
        </Link>
        <h1 className="text-2xl font-serif font-bold">{app.name} 평가</h1>
      </div>

      {interview?.scheduledAt ? (
        <div className="mb-6 rounded-lg border border-primary/40 bg-primary/5 p-4 text-sm" data-testid="evaluator-interview">
          <span className="font-semibold">면접</span>{" "}
          {new Date(interview.scheduledAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit" })}
          {interview.locationOrLink ? (
            <>
              {" · "}
              {/^https:\/\//i.test(interview.locationOrLink) ? (
                <a href={interview.locationOrLink} target="_blank" rel="noreferrer" className="break-all text-primary underline">{interview.locationOrLink}</a>
              ) : (
                <span className="break-all">{interview.locationOrLink}</span>
              )}
            </>
          ) : null}
        </div>
      ) : null}

      <div className="grid md:grid-cols-3 gap-8">
        <div className="md:col-span-2 space-y-6">
          <div className="rounded-lg bg-card border border-border p-6 space-y-4">
            <h2 className="text-lg font-serif font-bold border-b border-border pb-2">
              기본 정보
            </h2>
            <div className="grid grid-cols-2 gap-y-3 gap-x-8 text-sm">
              <div><span className="text-muted-foreground">학교:</span> {app.school}</div>
              <div><span className="text-muted-foreground">학년:</span> {app.grade}</div>
              <div><span className="text-muted-foreground">출생연도:</span> {app.birthYear}</div>
              <div><span className="text-muted-foreground">관심분야:</span> {app.interestArea}</div>
            </div>
          </div>

          <div className="rounded-lg bg-card border border-border p-6 space-y-4">
            <h2 className="text-lg font-serif font-bold border-b border-border pb-2">
              상세 응답
            </h2>
            <Section label="지원 동기" value={app.motivation} />
            <Section label="관련 경험" value={app.experience} />
            <Section label="문제 인식" value={app.problemAwareness} />
            <Section label="기대하는 점" value={app.expectation} />
          </div>

          {/* 다른 사람 평가 — 내 평가를 낸 뒤에만 보인다(설계 11 §2: 먼저 본 점수에 끌려가지 않게). */}
          <div className="rounded-lg bg-card border border-border p-6" data-testid="other-evaluations">
            <h2 className="text-lg font-serif font-bold border-b border-border pb-2 mb-4">다른 사람 평가</h2>
            {!data.myEvaluations.some((e) => e.stage === stage) ? (
              <p className="text-sm text-muted-foreground">내 평가를 저장하면 같은 단계의 다른 사람 평가가 여기 보입니다.</p>
            ) : others.length === 0 ? (
              <p className="text-sm text-muted-foreground">아직 다른 사람 평가가 없습니다.</p>
            ) : (
              <ul className="space-y-4">
                {others.map((e) => (
                  <li key={e.id} className="text-sm">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="font-medium">{e.evaluatorName}</span>
                      <span className="tabular-nums">종합 {e.overallScore}</span>
                      <Badge variant="outline" className="font-normal">{recommendationLabels[e.recommendation] ?? e.recommendation}</Badge>
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {items.map((i) => `${i.label} ${e.scores?.[i.key] ?? "–"}`).join(" · ")}
                    </div>
                    {e.comment ? <p className="mt-1 whitespace-pre-wrap leading-relaxed">{e.comment}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div>
          <div className="space-y-4 rounded-lg border border-border bg-muted p-6 shadow-sm lg:sticky lg:top-6 lg:max-h-[calc(100dvh-3rem)] lg:overflow-y-auto">
            <h2 className="text-lg font-serif font-bold">평가서</h2>

            {/* 평가 단계는 서류·면접 둘 다 배정됐을 때만 고른다. 하나뿐이면(대부분 서류) 고를 게 없다 — 2026-12-19. */}
            {stages.length <= 1 ? (
              <p className="text-sm text-muted-foreground" data-testid="eval-stage-label">
                {stageLabels[stages[0] ?? "document_review"] ?? "서류 평가"}
              </p>
            ) : (
            <div>
              <Label>평가 단계</Label>
              <Select value={stage} onValueChange={(v) => setStage(v as EvaluationStage)}>
                <SelectTrigger className="bg-background" data-testid="select-stage">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {stages.length > 0
                    ? stages.map((s) => (
                        <SelectItem key={s} value={s}>
                          {stageLabels[s] ?? s}
                        </SelectItem>
                      ))
                    : (
                      <SelectItem value="document_review">서류 평가</SelectItem>
                    )}
                </SelectContent>
              </Select>
            </div>
            )}

            <p className="text-xs text-muted-foreground">1 부족 · 2 아쉬움 · 3 보통 · 4 좋음 · 5 매우 우수. 같은 숫자를 다시 누르면 지워집니다(종합 점수 빼고).</p>
            {items.map((it) => (
              <div key={it.key}>
                <ScoreInput
                  label={it.label}
                  value={scores[it.key] ?? null}
                  onChange={(v) => setScores((s) => ({ ...s, [it.key]: v }))}
                  testId={`input-score-${it.key}`}
                />
                {it.description || it.anchors?.["1"] || it.anchors?.["5"] ? (
                  <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                    {it.description}
                    {it.anchors?.["1"] ? ` · 1점: ${it.anchors["1"]}` : ""}
                    {it.anchors?.["3"] ? ` · 3점: ${it.anchors["3"]}` : ""}
                    {it.anchors?.["5"] ? ` · 5점: ${it.anchors["5"]}` : ""}
                  </p>
                ) : null}
              </div>
            ))}
            <ScoreInput
              label="종합 점수"
              required
              value={overallScore}
              onChange={setOverallScore}
              testId="input-overall"
              hint={itemAverage != null ? `항목 평균 ${itemAverage.toFixed(1)}` : undefined}
            />

            <div>
              <Label>추천 *</Label>
              <Select
                value={recommendation}
                onValueChange={(v) => setRecommendation(v as Recommendation)}
              >
                <SelectTrigger className="bg-background" data-testid="select-recommendation">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(recommendationLabels).map(([k, v]) => (
                    <SelectItem key={k} value={k}>{v}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label>의견</Label>
              <Textarea
                className="min-h-[100px] bg-background resize-none"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                data-testid="input-comment"
              />
            </div>

            <Button
              onClick={handleSubmit}
              disabled={submit.isPending}
              className="w-full"
              data-testid="button-submit-evaluation"
            >
              {submit.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}
              평가서 저장
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}

function Section({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-sm font-semibold mb-2">{label}</div>
      <div className="whitespace-pre-wrap text-sm leading-relaxed bg-muted/30 p-4 border border-border/50">
        {value}
      </div>
    </div>
  );
}

const SCORE_WORD = ["", "부족", "아쉬움", "보통", "좋음", "매우 우수"];

/**
 * 1~5 를 숫자 칸(위아래 화살표) 대신 버튼 다섯 개로 고른다(2026-12-19 피드백).
 * 한 번 누르면 끝나고, 무엇을 골랐는지가 한눈에 보인다.
 */
function ScoreInput({
  label,
  value,
  onChange,
  testId,
  required = false,
  hint,
}: {
  label: string;
  value: number | null;
  onChange: (n: number | null) => void;
  testId?: string;
  required?: boolean;
  hint?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} data-testid={testId}>
      <div className="flex items-baseline justify-between gap-2">
        <Label>
          {label}
          {required ? " *" : ""}
        </Label>
        <span className="text-xs text-muted-foreground">
          {value ? `${value} · ${SCORE_WORD[value]}` : "고르지 않음"}
          {hint ? ` (${hint})` : ""}
        </span>
      </div>
      <div className="mt-1.5 grid grid-cols-5 gap-1.5">
        {[1, 2, 3, 4, 5].map((n) => {
          const on = value === n;
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={`${n}점 ${SCORE_WORD[n]}`}
              onClick={() => onChange(on && !required ? null : n)}
              className={`h-10 rounded-md border text-sm font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                on
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background hover:border-primary/60 hover:bg-primary/5"
              }`}
              data-testid={testId ? `${testId}-${n}` : undefined}
            >
              {n}
            </button>
          );
        })}
      </div>
    </div>
  );
}
