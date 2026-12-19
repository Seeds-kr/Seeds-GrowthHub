import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/mvp3-api";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2 } from "lucide-react";

/**
 * 면접관 시간 칠하기(설계 11 §3, when2meet 처럼). 운영진·멘토가 자기 되는 시간을 칠한다.
 *  - 「내 시간」: 끌어서 칠하기(마우스) / 눌러서 켜고 끄기(휴대폰). 멈추면 저장.
 *  - 「모두」: 칸마다 되는 사람 수(색 농도)와 이름, 예약된 지원자.
 * 되는 사람이 공고의 최소 면접관 수 이상인 칸이 서류 합격자에게 열린다.
 */
type GridResp = {
  recruitment: {
    id: number;
    title: string;
    interviewSlotMin: number;
    minInterviewers: number;
    availabilityDeadline: string | null;
  };
  days: string[];
  times: string[];
  cells: Record<string, { count: number; names: string[]; mine: boolean; booked: { applicationId: number; name: string }[] }>;
  canEdit: boolean;
};

const cellIso = (day: string, time: string) => new Date(`${day}T${time}:00+09:00`).toISOString();
const dayLabel = (d: string) =>
  new Date(`${d}T00:00:00+09:00`).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", weekday: "short" });

export function InterviewGrid({ applicationHref }: { applicationHref?: (id: number) => string }) {
  const qc = useQueryClient();
  const recs = useQuery({
    queryKey: ["interview-grid-recs"],
    queryFn: () => api<{ items: { id: number; title: string; status: string; interviewStartOn: string | null }[] }>("/interview-grid/recruitments"),
  });
  const [recId, setRecId] = useState<string>("");
  useEffect(() => {
    if (!recId && recs.data?.items.length) setRecId(String((recs.data.items.find((r) => r.status === "open") ?? recs.data.items[0]).id));
  }, [recs.data, recId]);
  const grid = useQuery({
    queryKey: ["interview-grid", recId],
    queryFn: () => api<GridResp>(`/interview-grid/${recId}`),
    enabled: !!recId,
  });

  const [mode, setMode] = useState<"mine" | "all">("mine");
  const [mine, setMine] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState<string>("");
  const [picked, setPicked] = useState<string | null>(null);
  const loadedFor = useRef<string>("");
  useEffect(() => {
    if (!grid.data || loadedFor.current === recId) return;
    loadedFor.current = recId;
    setMine(new Set(Object.entries(grid.data.cells).filter(([, c]) => c.mine).map(([k]) => k)));
  }, [grid.data, recId]);

  // 멈추면 저장(통째로 보낸다).
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const save = (next: Set<string>) => {
    if (timer.current) clearTimeout(timer.current);
    setStatus("저장 중…");
    timer.current = setTimeout(async () => {
      try {
        await api(`/interview-grid/${recId}/mine`, { method: "PUT", body: { cells: [...next] } });
        setStatus(`저장됨 · 내 칸 ${next.size}개`);
        qc.invalidateQueries({ queryKey: ["interview-grid", recId] });
      } catch (e) {
        setStatus(e instanceof ApiError ? ((e.data as { error?: string })?.error ?? "저장하지 못했습니다") : "저장하지 못했습니다");
      }
    }, 700);
  };

  // 끌어서 칠하기: 누른 칸의 반대 상태로 지나가는 칸을 모두 맞춘다.
  const painting = useRef<null | boolean>(null);
  const apply = (k: string, on: boolean) => {
    setMine((prev) => {
      if (prev.has(k) === on) return prev;
      const next = new Set(prev);
      if (on) next.add(k);
      else next.delete(k);
      save(next);
      return next;
    });
  };
  useEffect(() => {
    const up = () => (painting.current = null);
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  }, []);

  const maxCount = useMemo(() => Math.max(1, ...Object.values(grid.data?.cells ?? {}).map((c) => c.count)), [grid.data]);

  if (recs.isLoading) return <Loader2 className="mx-auto animate-spin" />;
  if (!recs.data?.items.length) {
    return (
      <div className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground" data-testid="interview-grid-empty">
        면접 기간이 정해진 공고가 없습니다. 「모집 → 공고 → 수정 → 면접」에서 면접 기간·시간대를 정하면 여기서 되는 시간을 칠할 수 있습니다.
      </div>
    );
  }
  const g = grid.data;
  const editable = mode === "mine" && !!g?.canEdit;
  const pickedCell = picked && g ? g.cells[picked] : null;

  return (
    <section className="rounded-lg border p-4 sm:p-5" data-testid="interview-grid">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">면접 가능한 시간</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            되는 시간을 칠해 두면, 면접관이 {g?.recruitment.minInterviewers ?? 1}명 이상 되는 칸이 서류 합격자에게 열리고 선착순으로 예약됩니다.
            예약되면 그 칸에 되는 사람이 면접관이 됩니다.
          </p>
        </div>
        <div className="w-60">
          <Select value={recId} onValueChange={(v) => { setRecId(v); loadedFor.current = ""; setPicked(null); }}>
            <SelectTrigger data-testid="interview-grid-recruitment"><SelectValue placeholder="공고 고르기" /></SelectTrigger>
            <SelectContent>{recs.data.items.map((r) => <SelectItem key={r.id} value={String(r.id)}>{r.title}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-full border bg-muted/40 p-0.5 text-sm" role="tablist">
          {(["mine", "all"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => { setMode(m); setPicked(null); }}
              className={`rounded-full px-4 py-1.5 transition-colors ${mode === m ? "bg-background font-semibold text-primary shadow-sm" : "text-muted-foreground"}`}
              data-testid={`interview-grid-mode-${m}`}
            >
              {m === "mine" ? "내 시간 칠하기" : "모두 보기"}
            </button>
          ))}
        </div>
        <span className="text-xs text-muted-foreground" aria-live="polite" data-testid="interview-grid-status">{status}</span>
        {g?.recruitment.availabilityDeadline ? (
          <span className={`text-xs ${g.canEdit ? "text-muted-foreground" : "font-medium text-destructive"}`}>
            칠하기 마감 {new Date(g.recruitment.availabilityDeadline).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
            {g.canEdit ? "" : " — 지났습니다"}
          </span>
        ) : null}
      </div>

      {!g ? (
        <Loader2 className="mx-auto mt-6 animate-spin" />
      ) : g.days.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">이 공고는 면접 기간이 비어 있습니다. 공고 수정 → 면접에서 정해 주세요.</p>
      ) : (
        <div className="mt-4 overflow-x-auto pb-2">
          <table className="border-separate border-spacing-1 text-xs select-none" style={{ touchAction: editable ? "pan-x pan-y" : undefined }}>
            <thead>
              <tr>
                <th className="sticky left-0 z-10 bg-card" />
                {g.days.map((d) => <th key={d} className="whitespace-nowrap px-1 pb-1 text-center font-medium text-muted-foreground">{dayLabel(d)}</th>)}
              </tr>
            </thead>
            <tbody>
              {g.times.map((t) => (
                <tr key={t}>
                  <th className={`sticky left-0 z-10 bg-card pr-2 text-right font-normal tabular-nums ${t.endsWith(":00") ? "text-foreground" : "text-muted-foreground/60"}`}>{t}</th>
                  {g.days.map((d) => {
                    const k = cellIso(d, t);
                    const c = g.cells[k];
                    const isMine = mine.has(k);
                    const booked = (c?.booked.length ?? 0) > 0;
                    const count = c?.count ?? 0;
                    const style =
                      mode === "all" && count > 0
                        ? { backgroundColor: `color-mix(in srgb, hsl(var(--primary)) ${Math.round(20 + 70 * (count / maxCount))}%, transparent)` }
                        : undefined;
                    return (
                      <td key={k} className="p-0">
                        <button
                          type="button"
                          aria-pressed={mode === "mine" ? isMine : undefined}
                          aria-label={`${dayLabel(d)} ${t} ${mode === "mine" ? (isMine ? "됨" : "안 됨") : `${count}명 가능${booked ? " · 예약됨" : ""}`}`}
                          title={mode === "all" && c ? [...c.names, ...c.booked.map((b) => `예약: ${b.name}`)].join(", ") : undefined}
                          className={`relative block h-7 w-14 rounded-sm border transition-colors sm:w-16 ${
                            mode === "mine"
                              ? isMine
                                ? "border-primary bg-primary"
                                : "border-border bg-muted/40 hover:bg-primary/20"
                              : count > 0
                                ? "border-primary/30"
                                : "border-border bg-muted/30"
                          } ${picked === k ? "ring-2 ring-foreground" : ""} ${editable ? "cursor-pointer" : mode === "all" ? "cursor-pointer" : "cursor-not-allowed opacity-70"}`}
                          style={style}
                          onPointerDown={(e) => {
                            if (mode === "all") { setPicked(k); return; }
                            if (!editable) return;
                            if (e.pointerType === "mouse") {
                              painting.current = !isMine;
                              apply(k, !isMine);
                            }
                          }}
                          onPointerEnter={() => { if (editable && painting.current !== null) apply(k, painting.current); }}
                          onClick={(e) => {
                            // 휴대폰·키보드: 눌러서 한 칸씩
                            if (editable && (e.nativeEvent as PointerEvent).pointerType !== "mouse") apply(k, !isMine);
                          }}
                          data-testid={`grid-cell-${d}-${t}`}
                        >
                          {booked ? <span className="absolute inset-x-0 bottom-0 h-1 rounded-b-sm bg-amber-500" aria-hidden /> : null}
                          {mode === "all" && count > 0 ? <span className="text-[10px] font-semibold text-primary-foreground">{count}</span> : null}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {mode === "all" && pickedCell ? (
        <div className="mt-3 rounded-md bg-muted/40 p-3 text-sm" data-testid="interview-grid-picked">
          <b>{dayLabel(picked!.slice(0, 10))} {new Date(picked!).toLocaleTimeString("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit" })}</b>
          {" · "}되는 사람 {pickedCell.count}명{pickedCell.names.length ? `: ${pickedCell.names.join(", ")}` : ""}
          {pickedCell.booked.length ? (
            <div className="mt-1">
              예약: {pickedCell.booked.map((b, i) => (
                <span key={b.applicationId}>{i ? ", " : ""}{applicationHref ? <Link href={applicationHref(b.applicationId)} className="underline">{b.name}</Link> : b.name}</span>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      <p className="mt-3 text-xs text-muted-foreground">
        {mode === "mine"
          ? "마우스는 끌어서 여러 칸을 한 번에, 휴대폰은 눌러서 한 칸씩 켜고 끕니다. 멈추면 저장됩니다."
          : "색이 진할수록 되는 사람이 많습니다. 아래 주황 줄은 예약된 칸입니다. 칸을 누르면 누가 되는지 보입니다."}
      </p>
    </section>
  );
}
