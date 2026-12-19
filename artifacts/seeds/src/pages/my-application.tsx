import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAdminLogout, getAdminMeQueryKey } from "@workspace/api-client-react";
import { PublicLayout } from "@/components/layout/PublicLayout";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { api, ApiError } from "@/lib/mvp3-api";
import { CalendarClock, CheckCircle2, Circle, Loader2, Video } from "lucide-react";

/**
 * 내 지원 (설계 10 §2·§4). 지원하며 만든 계정으로 진행 단계를 보고, 서류에 합격하면
 * 면접 시간을 선착순으로 고른다. 장소·링크는 고른 뒤에만 보인다.
 */

type Me = {
  name: string;
  email: string;
  application: null | {
    id: number;
    recruitmentTitle: string | null;
    submittedAt: string;
    stage: string;
    finalDecision: string;
    decidedAt: string | null;
    purgeOn: string | null;
    converted: boolean;
  };
  interview: null | {
    startsAt: string;
    durationMin: number | null;
    locationOrLink: string | null;
    slotId: number | null;
    canChange: boolean;
    changeCutoffHours: number;
  };
  canBook: boolean;
};
// id 가 null 이면 면접관이 칠한 표의 칸(설계 11 §3) — 시작 시각으로 고른다.
type Slot = { id: number | null; startsAt: string; durationMin: number; remaining: number; mine: boolean };

const kst = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", ...opts });
const dayLabel = (iso: string) => kst(iso, { month: "long", day: "numeric", weekday: "short" });
const timeLabel = (iso: string) => kst(iso, { hour: "2-digit", minute: "2-digit", hour12: false });
const dayKey = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });

const STEPS = ["접수", "서류 검토", "면접", "최종 결과"] as const;
function stepOf(stage: string): number {
  if (stage === "submitted") return 0;
  if (stage === "document_review" || stage === "document_review_completed") return 1;
  if (stage.startsWith("interview")) return 2;
  return 3;
}

function headline(me: NonNullable<Me["application"]>, hasInterview: boolean) {
  const d = me.finalDecision;
  if (d === "accepted") return { title: "최종 합격을 축하드립니다! 🎉", body: me.converted ? "학생 계정으로 바뀌었습니다. 다시 로그인하면 학생 화면으로 갑니다." : "활동 안내는 운영진이 곧 따로 드립니다." };
  if (d === "waitlisted") return { title: "예비 합격입니다", body: "자리가 나면 운영진이 연락드립니다." };
  if (d === "rejected") return { title: "이번에는 함께하지 못하게 되었습니다", body: "Seeds에 관심을 가지고 지원해 주셔서 진심으로 감사합니다. 다음 모집에서 다시 만나기를 바랍니다." };
  if (d === "withdrawn") return { title: "지원을 철회했습니다", body: "" };
  switch (me.stage) {
    case "submitted":
      return { title: "지원서가 접수되었습니다", body: "운영진이 곧 서류 검토를 시작합니다. 결과는 이 화면과 메일로 알려 드립니다." };
    case "document_review":
    case "document_review_completed":
      return { title: "서류를 검토하고 있습니다", body: "결과는 이 화면과 메일로 알려 드립니다." };
    case "interview":
      return { title: "서류 전형에 합격하셨습니다! 면접 시간을 골라 주세요", body: "선착순입니다. 먼저 고른 분이 그 시간을 갖습니다." };
    case "interview_scheduled":
      return { title: "면접 시간이 정해졌습니다", body: hasInterview ? "아래 시간과 장소·링크를 확인해 주세요." : "" };
    case "interview_completed":
      return { title: "면접을 마쳤습니다", body: "최종 결과는 이 화면과 메일로 알려 드립니다." };
    default:
      return { title: "지원 진행 중", body: "" };
  }
}

export default function MyApplication() {
  const [, setLocation] = useLocation();
  const qc = useQueryClient();
  const logout = useAdminLogout();
  const me = useQuery({
    queryKey: ["applicant-me"],
    queryFn: () => api<Me>("/applicant/me"),
    retry: false,
  });
  const notMine = me.error instanceof ApiError && (me.error.status === 401 || me.error.status === 403);
  useEffect(() => {
    if (notMine) setLocation("/login");
  }, [notMine, setLocation]);

  const [picking, setPicking] = useState(false);
  const showSlots = !!me.data?.canBook && (!me.data.interview || picking);
  const slots = useQuery({
    queryKey: ["applicant-slots"],
    queryFn: () => api<{ items: Slot[]; cutoffHours?: number }>("/applicant/interview-slots"),
    enabled: showSlots,
    refetchInterval: showSlots ? 30_000 : false,
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["applicant-me"] });
    qc.invalidateQueries({ queryKey: ["applicant-slots"] });
  };
  const book = useMutation({
    mutationFn: (s: Slot) =>
      s.id != null
        ? api(`/applicant/interview-slots/${s.id}/book`, { method: "POST" })
        : api(`/applicant/interview-cells/book`, { method: "POST", body: { startsAt: s.startsAt } }),
    onSuccess: () => {
      setPicking(false);
      refresh();
      toast({ title: "면접 시간이 정해졌습니다", description: "확인 메일을 보내 드렸습니다." });
    },
    onError: (e) => {
      refresh();
      toast({ title: "고르지 못했습니다", description: e instanceof ApiError ? (e.data as { error?: string })?.error : undefined, variant: "destructive" });
    },
  });
  const cancel = useMutation({
    mutationFn: () => api("/applicant/interview", { method: "DELETE" }),
    onSuccess: () => { refresh(); toast({ title: "면접 시간을 취소했습니다", description: "다시 고를 수 있습니다." }); },
    onError: (e) => toast({ title: "취소하지 못했습니다", description: e instanceof ApiError ? (e.data as { error?: string })?.error : undefined, variant: "destructive" }),
  });

  const byDay = useMemo(() => {
    const m = new Map<string, Slot[]>();
    for (const s of slots.data?.items ?? []) {
      const k = dayKey(s.startsAt);
      m.set(k, [...(m.get(k) ?? []), s]);
    }
    return [...m.values()];
  }, [slots.data]);

  const handleLogout = () =>
    logout.mutate(undefined, {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: getAdminMeQueryKey() });
        qc.removeQueries({ queryKey: ["applicant-me"] });
        setLocation("/login");
      },
    });

  if (me.isLoading || notMine) {
    return (
      <PublicLayout>
        <div className="flex justify-center py-32"><Loader2 className="animate-spin text-muted-foreground" /></div>
      </PublicLayout>
    );
  }
  const data = me.data;
  const app = data?.application ?? null;

  return (
    <PublicLayout>
      <div className="container mx-auto max-w-2xl px-4 py-12 md:py-16" data-testid="my-application">
        <div className="mb-8 flex items-start justify-between gap-4">
          <div>
            <p className="text-sm text-muted-foreground">{data?.email}</p>
            <h1 className="mt-1 text-3xl font-serif font-bold">내 지원</h1>
          </div>
          <Button variant="outline" size="sm" onClick={handleLogout} disabled={logout.isPending}>로그아웃</Button>
        </div>

        {!app ? (
          <div className="rounded-lg border p-6 text-muted-foreground">
            지원서가 없습니다. <Link href="/recruit" className="text-primary underline">모집 보기</Link>
          </div>
        ) : (
          <>
            <section className="rounded-lg border bg-card p-6">
              <p className="text-sm text-muted-foreground">
                {app.recruitmentTitle ?? "Seeds 모집"} · {kst(app.submittedAt, { year: "numeric", month: "long", day: "numeric" })} 제출
              </p>
              {(() => {
                const h = headline(app, !!data?.interview);
                return (
                  <>
                    <h2 className="mt-3 text-xl font-bold leading-snug" data-testid="my-application-headline">{h.title}</h2>
                    {h.body ? <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{h.body}</p> : null}
                  </>
                );
              })()}
              <ol className="mt-6 grid grid-cols-4 gap-2" aria-label="진행 단계">
                {STEPS.map((label, i) => {
                  const cur = stepOf(app.stage);
                  const done = i < cur || (i === 3 && app.finalDecision !== "pending");
                  const now = i === cur && !done;
                  return (
                    <li key={label} className="flex flex-col items-center gap-1.5 text-center" aria-current={now ? "step" : undefined}>
                      {done ? (
                        <CheckCircle2 className="h-5 w-5 text-primary" aria-hidden />
                      ) : (
                        <Circle className={`h-5 w-5 ${now ? "fill-primary/20 text-primary" : "text-muted-foreground/40"}`} aria-hidden />
                      )}
                      <span className={`text-xs ${now ? "font-semibold text-foreground" : "text-muted-foreground"}`}>{label}</span>
                    </li>
                  );
                })}
              </ol>
              {app.purgeOn ? (
                <p className="mt-6 rounded-md bg-muted/50 p-3 text-xs text-muted-foreground">
                  이 계정과 지원서 개인정보는 {kst(app.purgeOn, { month: "long", day: "numeric" })}에 삭제됩니다.
                </p>
              ) : null}
            </section>

            {data?.interview ? (
              <section className="mt-6 rounded-lg border border-primary/40 bg-primary/5 p-6" data-testid="my-interview">
                <h3 className="flex items-center gap-2 font-semibold"><CalendarClock className="h-4 w-4" aria-hidden />내 면접</h3>
                <p className="mt-3 text-lg font-bold">
                  {dayLabel(data.interview.startsAt)} {timeLabel(data.interview.startsAt)}
                  {data.interview.durationMin ? <span className="ml-1 text-sm font-normal text-muted-foreground">({data.interview.durationMin}분)</span> : null}
                </p>
                <div className="mt-2 flex items-start gap-2 text-sm">
                  <Video className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  {data.interview.locationOrLink ? (
                    /^https:\/\//i.test(data.interview.locationOrLink) ? (
                      <a href={data.interview.locationOrLink} target="_blank" rel="noreferrer" className="break-all text-primary underline" data-testid="my-interview-link">
                        {data.interview.locationOrLink}
                      </a>
                    ) : (
                      <span className="break-all" data-testid="my-interview-link">{data.interview.locationOrLink}</span>
                    )
                  ) : (
                    <span className="text-muted-foreground">장소·링크는 운영진이 곧 알려 드립니다.</span>
                  )}
                </div>
                {data.canBook ? (
                  data.interview.canChange ? (
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={() => setPicking((v) => !v)} data-testid="button-change-interview">
                        {picking ? "바꾸지 않기" : "다른 시간으로 바꾸기"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={cancel.isPending}
                        onClick={() => { if (confirm("면접 시간을 취소할까요? 그 시간은 다른 분이 고를 수 있게 됩니다.")) cancel.mutate(); }}
                      >
                        취소
                      </Button>
                    </div>
                  ) : (
                    <p className="mt-4 text-xs text-muted-foreground">
                      면접 시작 {data.interview.changeCutoffHours}시간 전부터는 바꾸거나 취소할 수 없습니다. 사정이 생기면 운영진에게 연락해 주세요.
                    </p>
                  )
                ) : null}
              </section>
            ) : null}

            {showSlots ? (
              <section className="mt-6 rounded-lg border p-6" data-testid="slot-picker">
                <h3 className="font-semibold">면접 시간 고르기</h3>
                <p className="mt-1 text-sm text-muted-foreground">선착순입니다. 원하는 시간을 누르면 바로 정해집니다. 면접 시작 {slots.data?.cutoffHours ?? 24}시간 전까지 고르고 바꿀 수 있습니다.</p>
                {slots.isLoading ? (
                  <div className="flex justify-center py-8"><Loader2 className="animate-spin text-muted-foreground" /></div>
                ) : byDay.length === 0 ? (
                  <p className="mt-4 text-sm text-muted-foreground">아직 열린 면접 시간이 없습니다. 운영진이 시간을 열면 이 화면에 나타납니다. 조금 뒤 다시 확인해 주세요.</p>
                ) : (
                  <div className="mt-4 space-y-5">
                    {byDay.map((day) => (
                      <div key={day[0].startsAt}>
                        <p className="mb-2 text-sm font-semibold">{dayLabel(day[0].startsAt)}</p>
                        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                          {day.map((s) => {
                            const full = s.remaining === 0 && !s.mine;
                            return (
                              <button
                                key={s.startsAt}
                                type="button"
                                disabled={full || s.mine || book.isPending}
                                onClick={() => book.mutate(s)}
                                className={`rounded-md border px-2 py-2.5 text-sm tabular-nums transition-colors ${
                                  s.mine
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : full
                                      ? "cursor-not-allowed border-dashed text-muted-foreground/60 line-through"
                                      : "hover:border-primary hover:bg-primary/5"
                                }`}
                                aria-label={`${dayLabel(s.startsAt)} ${timeLabel(s.startsAt)} ${s.mine ? "내 면접" : full ? "마감" : `남은 자리 ${s.remaining}`}`}
                                data-testid={s.id != null ? `slot-${s.id}` : `slot-at-${s.startsAt}`}
                              >
                                {timeLabel(s.startsAt)}
                                <span className="block text-[11px] opacity-80">{s.mine ? "내 시간" : full ? "마감" : s.remaining > 1 ? `${s.remaining}자리` : "1자리"}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            ) : null}
          </>
        )}
      </div>
    </PublicLayout>
  );
}
