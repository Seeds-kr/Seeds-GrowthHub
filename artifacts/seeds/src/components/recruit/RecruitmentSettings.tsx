import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowDown, ArrowUp, ChevronDown, Plus, Trash2 } from "lucide-react";

/**
 * 공고의 일정 · 면접 · 평가 기준(설계 11). 모집 공고 만들기/수정 화면의 탭들.
 * 날짜는 "다음에 할 일" 표시용이고, 발표는 사람이 버튼으로 한다.
 */
export type RubricItem = { key: string; label: string; description?: string; anchors?: { "1"?: string; "3"?: string; "5"?: string } };
export type Rubric = { document: RubricItem[]; interview: RubricItem[] };

export type RecruitSettings = {
  reviewEndsOn: string;
  docResultOn: string;
  finalResultOn: string;
  interviewStartOn: string;
  interviewEndOn: string;
  interviewDayStart: string;
  interviewDayEnd: string;
  interviewSlotMin: string;
  minInterviewers: string;
  availabilityDeadline: string; // datetime-local
  interviewLocationOrLink: string;
  interviewChangeCutoffHours: string;
  minEvaluations: string;
  rubric: Rubric | null; // null = 서버 기본(새 공고는 지난 공고 것을 이어받음)
};

export type SettingsSource = Partial<{
  reviewEndsOn: string | null;
  docResultOn: string | null;
  finalResultOn: string | null;
  interviewStartOn: string | null;
  interviewEndOn: string | null;
  interviewDayStart: string;
  interviewDayEnd: string;
  interviewSlotMin: number;
  minInterviewers: number;
  availabilityDeadline: string | null;
  interviewLocationOrLink: string | null;
  interviewChangeCutoffHours: number;
  minEvaluations: number;
  rubric: Rubric;
}>;

const toLocal = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

export const EMPTY_SETTINGS: RecruitSettings = {
  reviewEndsOn: "",
  docResultOn: "",
  finalResultOn: "",
  interviewStartOn: "",
  interviewEndOn: "",
  interviewDayStart: "10:00",
  interviewDayEnd: "22:00",
  interviewSlotMin: "20",
  minInterviewers: "1",
  availabilityDeadline: "",
  interviewLocationOrLink: "",
  interviewChangeCutoffHours: "24",
  minEvaluations: "1",
  rubric: null,
};

export function settingsFrom(r: SettingsSource): RecruitSettings {
  return {
    reviewEndsOn: r.reviewEndsOn ?? "",
    docResultOn: r.docResultOn ?? "",
    finalResultOn: r.finalResultOn ?? "",
    interviewStartOn: r.interviewStartOn ?? "",
    interviewEndOn: r.interviewEndOn ?? "",
    interviewDayStart: r.interviewDayStart ?? "10:00",
    interviewDayEnd: r.interviewDayEnd ?? "22:00",
    interviewSlotMin: String(r.interviewSlotMin ?? 20),
    minInterviewers: String(r.minInterviewers ?? 1),
    availabilityDeadline: toLocal(r.availabilityDeadline),
    interviewLocationOrLink: r.interviewLocationOrLink ?? "",
    interviewChangeCutoffHours: String(r.interviewChangeCutoffHours ?? 24),
    minEvaluations: String(r.minEvaluations ?? 1),
    rubric: r.rubric ?? null,
  };
}

const num = (v: string, d: number) => (Number.isFinite(Number(v)) && v !== "" ? Number(v) : d);

export function settingsBody(s: RecruitSettings) {
  return {
    reviewEndsOn: s.reviewEndsOn || null,
    docResultOn: s.docResultOn || null,
    finalResultOn: s.finalResultOn || null,
    interviewStartOn: s.interviewStartOn || null,
    interviewEndOn: s.interviewEndOn || null,
    interviewDayStart: s.interviewDayStart || "10:00",
    interviewDayEnd: s.interviewDayEnd || "22:00",
    interviewSlotMin: num(s.interviewSlotMin, 20),
    minInterviewers: Math.max(1, num(s.minInterviewers, 1)),
    availabilityDeadline: s.availabilityDeadline ? new Date(s.availabilityDeadline).toISOString() : null,
    interviewLocationOrLink: s.interviewLocationOrLink.trim() || null,
    interviewChangeCutoffHours: num(s.interviewChangeCutoffHours, 24),
    minEvaluations: Math.max(1, num(s.minEvaluations, 1)),
    ...(s.rubric ? { rubric: s.rubric } : {}),
  };
}

type Setter = (patch: Partial<RecruitSettings>) => void;

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-sm">
        {label} {hint ? <span className="font-normal text-muted-foreground">({hint})</span> : null}
      </Label>
      {children}
    </div>
  );
}

export function ScheduleFields({ s, set }: { s: RecruitSettings; set: Setter }) {
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">날짜는 공고 카드의 "다음에 할 일"에 쓰입니다. 결과 발표는 날짜가 돼도 저절로 나가지 않고, 운영진이 버튼으로 합니다.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="서류 평가 마감"><Input type="date" value={s.reviewEndsOn} onChange={(e) => set({ reviewEndsOn: e.target.value })} /></Field>
        <Field label="서류 발표"><Input type="date" value={s.docResultOn} onChange={(e) => set({ docResultOn: e.target.value })} /></Field>
        <Field label="최종 발표"><Input type="date" value={s.finalResultOn} onChange={(e) => set({ finalResultOn: e.target.value })} /></Field>
      </div>
      <Field label="서류 평가 최소 수" hint="이만큼 모이면 '서류 검토 완료'">
        <Input type="number" min={1} className="w-24" value={s.minEvaluations} onChange={(e) => set({ minEvaluations: e.target.value })} />
      </Field>
    </div>
  );
}

export function InterviewFields({ s, set }: { s: RecruitSettings; set: Setter }) {
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        면접관(운영진·멘토)은 「모집 → 면접」에서 이 기간 표에 되는 시간을 칠합니다. 되는 사람이 최소 인원 이상인 칸이 서류 합격자에게 열리고, 선착순으로 고릅니다.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="면접 시작일"><Input type="date" value={s.interviewStartOn} onChange={(e) => set({ interviewStartOn: e.target.value })} /></Field>
        <Field label="면접 마지막 날"><Input type="date" value={s.interviewEndOn} onChange={(e) => set({ interviewEndOn: e.target.value })} /></Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="하루 시작"><Input type="time" value={s.interviewDayStart} onChange={(e) => set({ interviewDayStart: e.target.value })} /></Field>
        <Field label="하루 끝"><Input type="time" value={s.interviewDayEnd} onChange={(e) => set({ interviewDayEnd: e.target.value })} /></Field>
        <Field label="한 칸(분)"><Input type="number" min={5} value={s.interviewSlotMin} onChange={(e) => set({ interviewSlotMin: e.target.value })} /></Field>
        <Field label="최소 면접관"><Input type="number" min={1} value={s.minInterviewers} onChange={(e) => set({ minInterviewers: e.target.value })} /></Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="면접관 시간 칠하기 마감" hint="비우면 마감 없음">
          <Input type="datetime-local" value={s.availabilityDeadline} onChange={(e) => set({ availabilityDeadline: e.target.value })} />
        </Field>
        <Field label="지원자 바꾸기·취소 마감" hint="면접 시작 몇 시간 전까지">
          <Input type="number" min={0} className="w-24" value={s.interviewChangeCutoffHours} onChange={(e) => set({ interviewChangeCutoffHours: e.target.value })} />
        </Field>
      </div>
      <Field label="면접 장소·링크" hint="예약한 지원자와 면접관에게만 보임">
        <Input value={s.interviewLocationOrLink} placeholder="예: https://meet.google.com/… 또는 OO역 스터디룸" onChange={(e) => set({ interviewLocationOrLink: e.target.value })} />
      </Field>
    </div>
  );
}

const newKey = () => `c${Date.now().toString(36)}${Math.floor(Math.random() * 1000).toString(36)}`;

export function RubricEditor({
  s,
  set,
  others,
  fallback,
}: {
  s: RecruitSettings;
  set: Setter;
  /** 기준을 가져올 수 있는 다른 공고 */
  others: { id: number; title: string; rubric?: Rubric }[];
  /** 아직 이 공고에 기준이 없을 때 보일 것(서버 기본 또는 지난 공고 것) */
  fallback: Rubric;
}) {
  const rubric = s.rubric ?? fallback;
  const put = (part: keyof Rubric, items: RubricItem[]) => set({ rubric: { ...rubric, [part]: items } });
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          평가 화면에 이 항목들이 1~5점으로 뜹니다. 평가가 이미 들어온 단계는 항목을 더하거나 뺄 수 없고 문구만 고칠 수 있습니다.
        </p>
        {others.length ? (
          <Select onValueChange={(v) => { const r = others.find((o) => String(o.id) === v)?.rubric; if (r) set({ rubric: r }); }}>
            <SelectTrigger className="h-8 w-56 text-xs"><SelectValue placeholder="다른 공고 기준 가져오기" /></SelectTrigger>
            <SelectContent>
              {others.map((o) => <SelectItem key={o.id} value={String(o.id)} className="text-xs">{o.title}</SelectItem>)}
            </SelectContent>
          </Select>
        ) : null}
      </div>
      {(["document", "interview"] as const).map((part) => (
        <ItemList key={part} title={part === "document" ? "서류 평가 항목" : "면접 평가 항목"} items={rubric[part]} onChange={(items) => put(part, items)} />
      ))}
    </div>
  );
}

function ItemList({ title, items, onChange }: { title: string; items: RubricItem[]; onChange: (items: RubricItem[]) => void }) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const up = (i: number, patch: Partial<RubricItem>) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  return (
    <div className="rounded-md border p-3" data-testid={`rubric-${title}`}>
      <div className="mb-2 flex items-center justify-between">
        <h4 className="text-sm font-semibold">{title} <span className="font-normal text-muted-foreground">{items.length}개</span></h4>
        <Button type="button" size="sm" variant="ghost" onClick={() => onChange([...items, { key: newKey(), label: "새 항목" }])}>
          <Plus className="mr-1 h-3.5 w-3.5" aria-hidden /> 항목
        </Button>
      </div>
      <ul className="space-y-2">
        {items.map((it, i) => (
          <li key={it.key} className="rounded border bg-background p-2">
            <div className="flex items-center gap-2">
              <Input className="h-8 w-32 font-medium" value={it.label} onChange={(e) => up(i, { label: e.target.value })} aria-label="항목 이름" />
              <Input className="h-8 flex-1" value={it.description ?? ""} placeholder="무엇을 보는지(선택)" onChange={(e) => up(i, { description: e.target.value })} aria-label="설명" />
              <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={() => setOpenKey(openKey === it.key ? null : it.key)} aria-label="점수 기준 문장">
                <ChevronDown className={`h-4 w-4 transition-transform ${openKey === it.key ? "rotate-180" : ""}`} />
              </Button>
              <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={() => move(i, -1)} disabled={i === 0} aria-label="위로"><ArrowUp className="h-4 w-4" /></Button>
              <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label="아래로"><ArrowDown className="h-4 w-4" /></Button>
              <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={() => onChange(items.filter((_, j) => j !== i))} disabled={items.length <= 1} aria-label="항목 빼기"><Trash2 className="h-4 w-4" /></Button>
            </div>
            {openKey === it.key ? (
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                {(["1", "3", "5"] as const).map((k) => (
                  <Input
                    key={k}
                    className="h-8 text-xs"
                    placeholder={`${k}점이면 이런 지원자`}
                    value={it.anchors?.[k] ?? ""}
                    onChange={(e) => up(i, { anchors: { ...(it.anchors ?? {}), [k]: e.target.value } })}
                  />
                ))}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
