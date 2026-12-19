import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { useState } from "react";
import { api, type Cohort } from "@/lib/mvp3-api";
import { BarChart3, ChevronDown, ChevronRight, ExternalLink, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  EMPTY_SETTINGS,
  InterviewFields,
  RubricEditor,
  ScheduleFields,
  settingsBody,
  settingsFrom,
  type RecruitSettings,
  type Rubric,
  type SettingsSource,
} from "@/components/recruit/RecruitmentSettings";
import { toast } from "@/hooks/use-toast";
import { EmptyState } from "@/components/EmptyState";
import { REFERRAL_LABEL } from "@/lib/referral";

/**
 * 모집 공고 (설계 08). 공고를 만들고 → 열고 → 지원서를 심사하고 → 마감한 뒤 합격자를
 * 학생으로 전환하면 한 번의 모집이 끝난다. 그 흐름의 남은 일을 카드마다 숫자로 보여준다.
 */
type Phase = "draft" | "scheduled" | "open" | "ended" | "closed";
type Recruitment = {
  id: number;
  title: string;
  kind: "regular" | "rolling";
  descriptionMd: string | null;
  opensAt: string | null;
  closesAt: string | null;
  status: "draft" | "open" | "closed";
  phase: Phase;
  accepting: boolean;
  cohortId: number | null;
  cohortName: string | null;
  counts: { total: number; pending: number; accepted: number; converted: number };
} & SettingsSource;

const PHASE_LABEL: Record<Phase, string> = {
  draft: "준비 중",
  scheduled: "시작 전",
  open: "모집 중",
  ended: "기간 끝남",
  closed: "마감",
};
const PHASE_TONE: Record<Phase, string> = {
  draft: "bg-muted text-muted-foreground",
  scheduled: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
  open: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  ended: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  closed: "bg-muted text-muted-foreground",
};
const KIND_LABEL = { regular: "정기 모집", rolling: "수시 모집" } as const;

/** <input type="datetime-local"> 값 ↔ ISO. 입력은 보는 사람의 시간대로 해석한다. */
const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);
const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("ko-KR", { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" }) : null;

function periodLabel(r: Pick<Recruitment, "opensAt" | "closesAt">) {
  const o = fmt(r.opensAt), c = fmt(r.closesAt);
  if (o && c) return `${o} ~ ${c}`;
  if (c) return `${c} 마감`;
  if (o) return `${o}부터 마감할 때까지`;
  return "기간 없음(열어 둔 동안)";
}

/** 일정에서 아직 안 지난 가장 가까운 날(설계 11 — 공고 카드의 "다음에 할 일"). */
function nextMilestone(r: Recruitment): string | null {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
  const list: [string, string | null | undefined][] = [
    ["모집 마감", r.closesAt ? day(r.closesAt) : null],
    ["서류 평가 마감", r.reviewEndsOn],
    ["면접관 시간 칠하기 마감", r.availabilityDeadline ? day(r.availabilityDeadline) : null],
    ["서류 발표", r.docResultOn],
    ["면접 시작", r.interviewStartOn],
    ["최종 발표", r.finalResultOn],
  ];
  const next = list.filter(([, d]) => d && d >= today).sort((a, b) => a[1]!.localeCompare(b[1]!))[0];
  if (!next) return null;
  const dd = Math.round((Date.parse(`${next[1]}T00:00:00+09:00`) - Date.parse(`${today}T00:00:00+09:00`)) / 86_400_000);
  const label = new Date(`${next[1]}T00:00:00+09:00`).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", weekday: "short" });
  return `다음: ${next[0]} ${label} · ${dd === 0 ? "오늘" : `D-${dd}`}`;
}

const EMPTY = {
  title: "",
  kind: "regular" as Recruitment["kind"],
  cohortId: "none",
  descriptionMd: "",
  opensAt: "",
  closesAt: "",
  settings: EMPTY_SETTINGS as RecruitSettings,
};

export default function AdminRecruitments() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Recruitment | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [tab, setTab] = useState("basic");

  const { data, isLoading } = useQuery({
    queryKey: ["admin-recruitments"],
    queryFn: () => api<{ items: Recruitment[] }>("/admin/recruitments"),
  });
  const cohorts = useQuery({
    queryKey: ["admin-cohorts"],
    queryFn: () => api<{ items: Cohort[] }>("/admin/cohorts"),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["admin-recruitments"] });
  };
  const onError = (e: any) => toast({ title: "실패", description: e?.data?.error ?? e.message, variant: "destructive" });

  const save = useMutation({
    mutationFn: () => {
      const body = {
        title: form.title,
        kind: form.kind,
        cohortId: form.cohortId === "none" ? null : Number(form.cohortId),
        descriptionMd: form.descriptionMd || null,
        opensAt: fromLocalInput(form.opensAt),
        closesAt: fromLocalInput(form.closesAt),
        ...settingsBody(form.settings),
      };
      return editing
        ? api(`/admin/recruitments/${editing.id}`, { method: "PATCH", body })
        : api(`/admin/recruitments`, { method: "POST", body });
    },
    onSuccess: () => { refresh(); setOpen(false); setEditing(null); setForm(EMPTY); toast({ title: "저장됨" }); },
    onError,
  });
  const setStatus = useMutation({
    mutationFn: ({ id, status }: { id: number; status: Recruitment["status"] }) =>
      api(`/admin/recruitments/${id}`, { method: "PATCH", body: { status } }),
    onSuccess: (_d, v) => { refresh(); toast({ title: v.status === "open" ? "모집을 열었습니다" : v.status === "closed" ? "모집을 마감했습니다" : "준비 중으로 돌렸습니다" }); },
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: number) => api(`/admin/recruitments/${id}`, { method: "DELETE" }),
    onSuccess: () => { refresh(); toast({ title: "삭제됨" }); },
    onError,
  });

  const openNew = () => { setEditing(null); setForm(EMPTY); setTab("basic"); setOpen(true); };
  const setSettings = (patch: Partial<RecruitSettings>) => setForm((f) => ({ ...f, settings: { ...f.settings, ...patch } }));
  // 새 공고에 기준을 안 고치면 서버가 가장 최근 공고 기준을 이어받는다 — 화면도 그걸 보여 준다.
  const fallbackRubric = (editing?.rubric ?? data?.items[0]?.rubric) as Rubric | undefined;
  const openEdit = (r: Recruitment) => {
    setEditing(r);
    setForm({
      title: r.title,
      kind: r.kind,
      cohortId: r.cohortId ? String(r.cohortId) : "none",
      descriptionMd: r.descriptionMd ?? "",
      opensAt: toLocalInput(r.opensAt),
      closesAt: toLocalInput(r.closesAt),
      settings: settingsFrom(r),
    });
    setTab("basic");
    setOpen(true);
  };

  return (
    <>
      <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-serif font-bold">모집 공고</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            공고를 열어야 공개 사이트에서 지원을 받습니다. 기간을 정하면 그 안에서만 받습니다.
          </p>
        </div>
        <Button onClick={openNew} data-testid="button-new-recruitment">+ 새 모집</Button>
      </div>

      {isLoading ? (
        <Loader2 className="mx-auto animate-spin" />
      ) : !data?.items.length ? (
        <Card><CardContent className="p-0"><EmptyState title="모집 공고가 없습니다." hint="새 모집을 만들고 열면 공개 사이트의 지원하기가 열립니다." /></CardContent></Card>
      ) : (
        <div className="space-y-4">
          {data.items.map((r) => {
            const undecided = r.counts.pending;
            const toConvert = r.counts.accepted - r.counts.converted;
            const done = r.phase === "closed" && r.counts.total > 0 && undecided === 0 && toConvert === 0;
            return (
              <Card key={r.id} data-testid={`recruitment-${r.id}`}>
                <CardContent className="space-y-4 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-semibold">{r.title}</h2>
                        <Badge variant="outline" className={PHASE_TONE[r.phase]}>{PHASE_LABEL[r.phase]}</Badge>
                        {done ? <Badge variant="outline" className={PHASE_TONE.open}>모집 완료</Badge> : null}
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {KIND_LABEL[r.kind]}
                        {" · "}
                        {periodLabel(r)}
                        {" · "}
                        {r.cohortName ? `합격자 → ${r.cohortName}` : "대상 기수 없음"}
                      </p>
                      {nextMilestone(r) ? (
                        <p className="text-sm font-medium text-primary" data-testid={`recruitment-${r.id}-next`}>{nextMilestone(r)}</p>
                      ) : r.status !== "closed" && !r.interviewStartOn ? (
                        <p className="text-xs text-muted-foreground">일정이 비어 있습니다 — 「수정 → 일정·면접」에서 정하면 다음 할 일이 여기 뜹니다.</p>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {r.status !== "open" ? (
                        <Button size="sm" onClick={() => setStatus.mutate({ id: r.id, status: "open" })} disabled={setStatus.isPending}>
                          모집 열기
                        </Button>
                      ) : (
                        <Button size="sm" variant="outline" onClick={() => setStatus.mutate({ id: r.id, status: "closed" })} disabled={setStatus.isPending}>
                          마감하기
                        </Button>
                      )}
                      <Button size="sm" variant="outline" onClick={() => openEdit(r)}>수정</Button>
                      {r.counts.total === 0 ? (
                        <Button size="sm" variant="ghost" onClick={() => { if (confirm(`"${r.title}" 을 지울까요?`)) remove.mutate(r.id); }}>
                          삭제
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  {/* 숫자 칸을 누르면 그 공고의 지원서로 간다(2026-12-19 — 따로 있던 밑줄 링크를 없앴다). */}
                  <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border bg-border sm:grid-cols-4">
                    {([
                      ["지원", r.counts.total, `/admin/applications?recruitmentId=${r.id}`],
                      ["결과 미정", undecided, `/admin/applications?recruitmentId=${r.id}`],
                      ["합격", r.counts.accepted, `/admin/applications?recruitmentId=${r.id}`],
                      ["학생 전환", r.counts.converted, "/admin/students"],
                    ] as const).map(([label, n, href]) => (
                      <Link
                        key={label}
                        href={href}
                        className="group bg-card px-3 py-2 transition-colors hover:bg-muted/60"
                        data-testid={`recruitment-${r.id}-stat-${label}`}
                      >
                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                          {label}
                          <ChevronRight className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-60" aria-hidden />
                        </div>
                        <div className="text-lg font-bold tabular-nums">{n}</div>
                      </Link>
                    ))}
                  </div>

                  {/* 다음에 할 일. 모집을 끝내려면 결과를 다 정하고, 합격자를 학생으로 전환한다. */}
                  {r.counts.total > 0 && !done ? (
                    <p className="text-sm text-muted-foreground">
                      {undecided > 0 ? `결과를 정하지 않은 지원서 ${undecided}건. ` : ""}
                      {toConvert > 0 ? (
                        <>아직 학생으로 전환하지 않은 합격자 {toConvert}명 — <Link href="/admin/students" className="underline">학생 관리</Link>에서 전환합니다. </>
                      ) : null}
                      {r.status === "open" ? "다 받았으면 마감하세요." : ""}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                    <Link href={`/admin/applications?recruitmentId=${r.id}`}>
                      <Button size="sm" variant="secondary">
                        지원서 {r.counts.total}건 보기 <ChevronRight className="ml-1 h-4 w-4" aria-hidden />
                      </Button>
                    </Link>
                    {r.accepting ? (
                      <a href="/apply" target="_blank" rel="noreferrer">
                        <Button size="sm" variant="ghost" className="text-muted-foreground">
                          지원 화면 미리보기 <ExternalLink className="ml-1 h-3.5 w-3.5" aria-hidden />
                        </Button>
                      </a>
                    ) : null}
                  </div>
                  {r.counts.total > 0 ? <FunnelToggle id={r.id} /> : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>{editing ? "모집 수정" : "새 모집"}</DialogTitle></DialogHeader>
          {/* 공고 하나에 모집의 전부(일정·면접·평가 기준)를 정한다 — 설계 11. */}
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="grid w-full grid-cols-4">
              <TabsTrigger value="basic">기본</TabsTrigger>
              <TabsTrigger value="schedule">일정</TabsTrigger>
              <TabsTrigger value="interview">면접</TabsTrigger>
              <TabsTrigger value="rubric">평가 기준</TabsTrigger>
            </TabsList>
            <TabsContent value="schedule" className="pt-3"><ScheduleFields s={form.settings} set={setSettings} /></TabsContent>
            <TabsContent value="interview" className="pt-3"><InterviewFields s={form.settings} set={setSettings} /></TabsContent>
            <TabsContent value="rubric" className="pt-3">
              {fallbackRubric || form.settings.rubric ? (
                <RubricEditor
                  s={form.settings}
                  set={setSettings}
                  fallback={(form.settings.rubric ?? fallbackRubric)!}
                  others={(data?.items ?? []).filter((x) => x.id !== editing?.id && x.rubric).map((x) => ({ id: x.id, title: x.title, rubric: x.rubric as Rubric }))}
                />
              ) : (
                <p className="text-sm text-muted-foreground">저장하면 기본 평가 기준으로 만들어집니다. 저장 뒤 「수정」에서 고칠 수 있습니다.</p>
              )}
            </TabsContent>
            <TabsContent value="basic" className="pt-3">
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="rec-title">제목</Label>
              <Input id="rec-title" placeholder="예: 2027 Seeds 정기모집" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>구분</Label>
                <Select value={form.kind} onValueChange={(v) => setForm({ ...form, kind: v as Recruitment["kind"] })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="regular">정기 모집</SelectItem>
                    <SelectItem value="rolling">수시 모집</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>합격자가 들어갈 기수</Label>
                <Select value={form.cohortId} onValueChange={(v) => setForm({ ...form, cohortId: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">정하지 않음</SelectItem>
                    {cohorts.data?.items.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="rec-opens">시작 <span className="font-normal text-muted-foreground">(비우면 열 때부터)</span></Label>
                <Input id="rec-opens" type="datetime-local" value={form.opensAt} onChange={(e) => setForm({ ...form, opensAt: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rec-closes">마감 <span className="font-normal text-muted-foreground">(비우면 마감할 때까지)</span></Label>
                <Input id="rec-closes" type="datetime-local" value={form.closesAt} onChange={(e) => setForm({ ...form, closesAt: e.target.value })} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rec-desc">공고 내용 <span className="font-normal text-muted-foreground">(선택 · 지원 화면 위에 보입니다)</span></Label>
              <Textarea id="rec-desc" rows={5} placeholder="모집 대상, 일정, 활동 내용 등" value={form.descriptionMd} onChange={(e) => setForm({ ...form, descriptionMd: e.target.value })} />
            </div>
            {!editing ? <p className="text-xs text-muted-foreground">저장하면 "준비 중" 으로 만들어집니다. 목록에서 "모집 열기" 를 눌러야 지원을 받습니다.</p> : null}
          </div>
            </TabsContent>
          </Tabs>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>취소</Button>
            <Button disabled={!form.title.trim() || save.isPending} onClick={() => save.mutate()}>저장</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

type FunnelRow = { source: string; total: number; interviewed: number; accepted: number; converted: number; mentions: number };

/**
 * 유입 경로별 성과(홍보 계획 13-1). 지원서마다 "처음 알게 된 곳" 하나로 센다.
 * "접한 곳" 은 복수 응답이라 겹친다 — 합계가 지원 수와 다르다.
 */
function FunnelToggle({ id }: { id: number }) {
  const [open, setOpen] = useState(false);
  const q = useQuery({
    queryKey: ["admin-recruitment-funnel", id],
    queryFn: () => api<{ items: FunnelRow[]; totals: Omit<FunnelRow, "source" | "mentions"> }>(`/admin/recruitments/${id}/funnel`),
    enabled: open,
  });
  const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "—");
  return (
    <div>
      <button
        type="button"
        className="flex w-full items-center gap-2 rounded-md px-1 py-1 text-sm font-medium text-muted-foreground hover:text-foreground"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        data-testid={`funnel-toggle-${id}`}
      >
        <BarChart3 className="h-4 w-4" aria-hidden />
        어디서 보고 지원했나 (유입 경로별 성과)
        <ChevronDown className={`ml-auto h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open ? (
        q.isLoading ? <Loader2 className="mt-3 animate-spin" /> : q.data ? (
          <div className="relative mt-3 overflow-x-auto rounded-md border">
            <table className="w-full text-sm" data-testid={`funnel-${id}`}>
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">처음 알게 된 곳</th>
                  <th className="px-3 py-2 text-right font-medium">지원</th>
                  <th className="px-3 py-2 text-right font-medium">면접 진출</th>
                  <th className="px-3 py-2 text-right font-medium">최종 합격</th>
                  <th className="px-3 py-2 text-right font-medium">학생 전환</th>
                  <th className="px-3 py-2 text-right font-medium">합격률</th>
                  <th className="px-3 py-2 text-right font-medium" title="복수 응답 — 겹쳐 센다">접한 사람</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {q.data.items.map((row) => (
                  <tr key={row.source} className={`border-t ${row.total === 0 ? "text-muted-foreground" : ""}`}>
                    <td className="px-3 py-1.5">{REFERRAL_LABEL[row.source] ?? row.source}</td>
                    <td className="px-3 py-1.5 text-right">{row.total}</td>
                    <td className="px-3 py-1.5 text-right">{row.interviewed}</td>
                    <td className="px-3 py-1.5 text-right">{row.accepted}</td>
                    <td className="px-3 py-1.5 text-right">{row.converted}</td>
                    <td className="px-3 py-1.5 text-right">{pct(row.accepted, row.total)}</td>
                    <td className="px-3 py-1.5 text-right">{row.mentions}</td>
                  </tr>
                ))}
                <tr className="border-t font-semibold">
                  <td className="px-3 py-1.5">합계</td>
                  <td className="px-3 py-1.5 text-right">{q.data.totals.total}</td>
                  <td className="px-3 py-1.5 text-right">{q.data.totals.interviewed}</td>
                  <td className="px-3 py-1.5 text-right">{q.data.totals.accepted}</td>
                  <td className="px-3 py-1.5 text-right">{q.data.totals.converted}</td>
                  <td className="px-3 py-1.5 text-right">{pct(q.data.totals.accepted, q.data.totals.total)}</td>
                  <td className="px-3 py-1.5 text-right">—</td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : null
      ) : null}
    </div>
  );
}
