import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/mvp3-api";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Trash2 } from "lucide-react";

/**
 * 면접 칸 관리(설계 10 §4). 운영진이 공고마다 면접 가능한 시간을 열면, 서류 합격자가
 * 로그인해 선착순으로 고른다. 장소·링크는 고른 지원자·운영진·그 지원서 평가자에게만 보인다.
 */
type Rec = { id: number; title: string; status: string; interviewLocationOrLink: string | null; interviewChangeCutoffHours: number };
type SlotRow = {
  id: number;
  startsAt: string;
  durationMin: number;
  capacity: number;
  locationOrLink: string | null;
  note: string | null;
  bookings: { applicationId: number; name: string; status: string }[];
};
type SlotsResp = { recruitment: Rec; items: SlotRow[]; waiting: { id: number; name: string }[] };

const errText = (e: unknown) => (e instanceof ApiError ? ((e.data as { error?: string })?.error ?? e.message) : String(e));
const kst = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", ...o });
const hm = (iso: string) => kst(iso, { hour: "2-digit", minute: "2-digit", hour12: false });
const dayKey = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
const todayKst = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });

export function InterviewSlots() {
  const qc = useQueryClient();
  const recs = useQuery({ queryKey: ["admin-recruitments"], queryFn: () => api<{ items: Rec[] }>("/admin/recruitments") });
  const [recId, setRecId] = useState<string>("");
  useEffect(() => {
    if (recId || !recs.data?.items.length) return;
    const open = recs.data.items.find((r) => r.status === "open") ?? recs.data.items[0];
    setRecId(String(open.id));
  }, [recs.data, recId]);

  const slots = useQuery({
    queryKey: ["admin-interview-slots", recId],
    queryFn: () => api<SlotsResp>(`/admin/recruitments/${recId}/interview-slots`),
    enabled: !!recId,
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["admin-interview-slots", recId] });
    qc.invalidateQueries({ queryKey: ["admin-recruitments"] });
  };

  // 공고 기본값: 장소·링크, 변경 마감
  const [defLink, setDefLink] = useState("");
  const [cutoff, setCutoff] = useState("24");
  useEffect(() => {
    const r = slots.data?.recruitment;
    if (!r) return;
    setDefLink(r.interviewLocationOrLink ?? "");
    setCutoff(String(r.interviewChangeCutoffHours));
  }, [slots.data?.recruitment]);
  const saveDefaults = useMutation({
    mutationFn: () =>
      api(`/admin/recruitments/${recId}`, {
        method: "PATCH",
        body: { interviewLocationOrLink: defLink.trim() || null, interviewChangeCutoffHours: Math.max(0, Number(cutoff) || 0) },
      }),
    onSuccess: () => { toast({ title: "기본값을 저장했습니다" }); refresh(); },
    onError: (e) => toast({ title: "저장하지 못했습니다", description: errText(e), variant: "destructive" }),
  });

  // 칸 만들기
  const [date, setDate] = useState(todayKst());
  const [from, setFrom] = useState("19:00");
  const [to, setTo] = useState("21:00");
  const [dur, setDur] = useState("20");
  const [cap, setCap] = useState("1");
  const [link, setLink] = useState("");
  const create = useMutation({
    mutationFn: () =>
      api<{ created: number }>(`/admin/recruitments/${recId}/interview-slots`, {
        method: "POST",
        body: { date, from, to, durationMin: Number(dur), capacity: Number(cap), locationOrLink: link.trim() || null },
      }),
    onSuccess: (r) => { toast({ title: `면접 시간 ${r.created}칸을 열었습니다` }); refresh(); },
    onError: (e) => toast({ title: "만들지 못했습니다", description: errText(e), variant: "destructive" }),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api(`/admin/interview-slots/${id}`, { method: "DELETE" }),
    onSuccess: refresh,
    onError: (e) => toast({ title: "지우지 못했습니다", description: errText(e), variant: "destructive" }),
  });
  const patch = useMutation({
    mutationFn: (v: { id: number; locationOrLink: string | null }) =>
      api(`/admin/interview-slots/${v.id}`, { method: "PATCH", body: { locationOrLink: v.locationOrLink } }),
    onSuccess: () => { toast({ title: "이 칸의 장소·링크를 바꿨습니다", description: "이미 고른 지원자 화면에도 바로 반영됩니다." }); refresh(); },
    onError: (e) => toast({ title: "바꾸지 못했습니다", description: errText(e), variant: "destructive" }),
  });

  const byDay = useMemo(() => {
    const m = new Map<string, SlotRow[]>();
    for (const s of slots.data?.items ?? []) m.set(dayKey(s.startsAt), [...(m.get(dayKey(s.startsAt)) ?? []), s]);
    return [...m.values()];
  }, [slots.data]);
  const booked = (slots.data?.items ?? []).reduce((a, s) => a + s.bookings.length, 0);

  if (recs.isLoading) return null;
  if (!recs.data?.items.length) return null;

  return (
    <section className="mb-10 rounded-lg border p-5" data-testid="interview-slots">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">면접 시간 열기</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            면접 가능한 시간을 열면 서류 합격자가 로그인해 선착순으로 고릅니다. 장소·링크는 고른 지원자에게만 보입니다.
          </p>
        </div>
        <div className="w-64">
          <Label className="text-xs">모집 공고</Label>
          <Select value={recId} onValueChange={setRecId}>
            <SelectTrigger data-testid="slots-recruitment"><SelectValue placeholder="공고 고르기" /></SelectTrigger>
            <SelectContent>
              {recs.data.items.map((r) => <SelectItem key={r.id} value={String(r.id)}>{r.title}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      {slots.isLoading || !slots.data ? (
        <div className="flex justify-center py-8"><Loader2 className="animate-spin text-muted-foreground" /></div>
      ) : (
        <>
          <div className="mt-5 grid gap-3 rounded-md bg-muted/40 p-4 md:grid-cols-[1fr_10rem_auto] md:items-end">
            <div className="space-y-1">
              <Label className="text-xs">기본 장소·링크 <span className="text-muted-foreground">(칸마다 따로 안 적으면 이것)</span></Label>
              <Input value={defLink} onChange={(e) => setDefLink(e.target.value)} placeholder="예: https://meet.google.com/… 또는 OO역 스터디룸" data-testid="slots-default-link" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">바꾸기·취소 마감</Label>
              <div className="flex items-center gap-1.5 text-sm">
                <span className="shrink-0 text-muted-foreground">시작</span>
                <Input type="number" min={0} value={cutoff} onChange={(e) => setCutoff(e.target.value)} className="w-16" />
                <span className="shrink-0 text-muted-foreground">시간 전</span>
              </div>
            </div>
            <Button variant="outline" onClick={() => saveDefaults.mutate()} disabled={saveDefaults.isPending}>저장</Button>
          </div>

          <div className="mt-4 grid gap-3 rounded-md border p-4 sm:grid-cols-3 lg:grid-cols-[9rem_6rem_6rem_6rem_5rem_1fr_auto] lg:items-end">
            <div className="space-y-1"><Label className="text-xs">날짜</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} data-testid="slots-date" /></div>
            <div className="space-y-1"><Label className="text-xs">시작</Label><Input type="time" value={from} onChange={(e) => setFrom(e.target.value)} data-testid="slots-from" /></div>
            <div className="space-y-1"><Label className="text-xs">끝</Label><Input type="time" value={to} onChange={(e) => setTo(e.target.value)} data-testid="slots-to" /></div>
            <div className="space-y-1"><Label className="text-xs">한 칸(분)</Label><Input type="number" min={5} value={dur} onChange={(e) => setDur(e.target.value)} /></div>
            <div className="space-y-1"><Label className="text-xs">칸당 인원</Label><Input type="number" min={1} value={cap} onChange={(e) => setCap(e.target.value)} /></div>
            <div className="space-y-1"><Label className="text-xs">이 칸들만 다른 장소·링크 <span className="text-muted-foreground">(선택)</span></Label><Input value={link} onChange={(e) => setLink(e.target.value)} /></div>
            <Button onClick={() => create.mutate()} disabled={create.isPending || !date} data-testid="slots-create">칸 만들기</Button>
          </div>

          <p className="mt-4 text-sm text-muted-foreground">
            열린 칸 {slots.data.items.length}개 · 고른 지원자 {booked}명
            {slots.data.waiting.length ? (
              <> · <span className="font-medium text-foreground">아직 안 고른 서류 합격자 {slots.data.waiting.length}명</span>: {slots.data.waiting.map((w, i) => (
                <span key={w.id}>{i ? ", " : ""}<Link href={`/admin/applications/${w.id}`} className="underline">{w.name}</Link></span>
              ))}</>
            ) : null}
          </p>

          <div className="mt-3 space-y-4">
            {byDay.map((day) => (
              <div key={day[0].startsAt}>
                <p className="mb-1.5 text-sm font-semibold">{kst(day[0].startsAt, { month: "long", day: "numeric", weekday: "short" })}</p>
                <ul className="divide-y rounded-md border">
                  {day.map((s) => (
                    <SlotLine key={s.id} s={s} onDelete={() => remove.mutate(s.id)} onLink={(v) => patch.mutate({ id: s.id, locationOrLink: v })} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function SlotLine({ s, onDelete, onLink }: { s: SlotRow; onDelete: () => void; onLink: (v: string | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(s.locationOrLink ?? "");
  const end = new Date(new Date(s.startsAt).getTime() + s.durationMin * 60_000).toISOString();
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-sm" data-testid={`slot-row-${s.id}`}>
      <span className="w-28 shrink-0 font-medium tabular-nums">{hm(s.startsAt)}–{hm(end)}</span>
      <span className="w-14 shrink-0 text-muted-foreground">{s.bookings.length}/{s.capacity}명</span>
      <span className="min-w-0 flex-1">
        {s.bookings.length ? (
          s.bookings.map((b, i) => (
            <span key={b.applicationId}>{i ? ", " : ""}<Link href={`/admin/applications/${b.applicationId}`} className="underline">{b.name}</Link></span>
          ))
        ) : (
          <span className="text-muted-foreground">비어 있음</span>
        )}
      </span>
      {editing ? (
        <span className="flex w-full items-center gap-2 sm:w-auto">
          <Input value={v} onChange={(e) => setV(e.target.value)} className="h-8 w-64" placeholder="비우면 공고 기본값" />
          <Button size="sm" onClick={() => { onLink(v.trim() || null); setEditing(false); }}>저장</Button>
        </span>
      ) : (
        <button type="button" className="max-w-[16rem] truncate text-xs text-muted-foreground underline-offset-2 hover:underline" onClick={() => setEditing(true)}>
          {s.locationOrLink ?? "기본 장소·링크"}
        </button>
      )}
      <Button
        size="icon"
        variant="ghost"
        className="h-8 w-8"
        disabled={s.bookings.length > 0}
        title={s.bookings.length ? "고른 지원자가 있어 지울 수 없습니다" : "이 칸 지우기"}
        aria-label="이 칸 지우기"
        onClick={() => { if (confirm("이 면접 칸을 지울까요?")) onDelete(); }}
      >
        <Trash2 className="h-4 w-4" />
      </Button>
    </li>
  );
}
