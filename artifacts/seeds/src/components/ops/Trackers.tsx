import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/mvp3-api";
import {
  CONTACT_KINDS,
  CONTACT_KIND_LABEL,
  PRIORITIES,
  PRIORITY_LABEL,
  PRIORITY_NONE_LABEL,
  contactLine,
  type Contact,
  type ContactKind,
  type Tracker,
  type TrackerItem,
} from "@/lib/trackers";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import { ChevronDown, ChevronRight, ExternalLink, Loader2, Settings2, Trash2 } from "lucide-react";

/**
 * 운영 프로젝트의 현황표들 (설계 09 §7). 표마다 상태 단계가 다르고(예: 미컨택 → 회신 대기 →
 * 홍보 완료), 칸은 공통이다(대상·우선순위·담당자·상태·체크·날짜·링크·메모). 접어 두면
 * 진행률과 상태별 수만 보인다.
 */
const errText = (e: any) => e?.data?.error ?? e?.message ?? "실패";
type Staff = { id: number; name: string };

export function Trackers({ projectId, staff }: { projectId: number; staff: Staff[] }) {
  const qc = useQueryClient();
  const key = ["ops-trackers", projectId];
  const { data, isLoading } = useQuery({ queryKey: key, queryFn: () => api<{ items: Tracker[] }>(`/admin/ops-projects/${projectId}/trackers`) });
  const [editing, setEditing] = useState<Tracker | "new" | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: key });

  return (
    <section className="mt-10 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">현황표</h2>
          <p className="text-sm text-muted-foreground">어디에 무엇을 했는지 대상별로 상태를 남깁니다. 대상은 연락처록에 남아 다음에 다시 씁니다.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => setEditing("new")} data-testid="button-new-tracker">+ 현황표 추가</Button>
      </div>
      {isLoading ? <Loader2 className="animate-spin" /> : !data?.items.length ? (
        <p className="rounded-lg border bg-card p-6 text-center text-sm text-muted-foreground">현황표가 없습니다. 템플릿으로 만든 프로젝트는 여기에 홍보 현황표가 생깁니다.</p>
      ) : (
        data.items.map((t, i) => <TrackerCard key={t.id} t={t} staff={staff} defaultOpen={i === 0 && data.items.length === 1} onChanged={refresh} onEdit={() => setEditing(t)} />)
      )}
      <TrackerDialog projectId={projectId} tracker={editing === "new" ? null : editing} open={!!editing} onClose={() => setEditing(null)} onSaved={refresh} />
    </section>
  );
}

function TrackerCard({ t, staff, defaultOpen, onChanged, onEdit }: { t: Tracker; staff: Staff[]; defaultOpen: boolean; onChanged: () => void; onEdit: () => void }) {
  const [open, setOpen] = useState(defaultOpen);
  const [statusFilter, setStatusFilter] = useState("_all");
  const [q, setQ] = useState("");
  const pct = t.counts.total ? Math.round((t.counts.done / t.counts.total) * 100) : 0;
  const shown = useMemo(() => {
    const lo = q.trim().toLowerCase();
    return t.items.filter((x) => (statusFilter === "_all" || x.status === statusFilter) && (!lo || `${x.label} ${contactLine(x.contact)} ${x.note}`.toLowerCase().includes(lo)));
  }, [t.items, statusFilter, q]);

  const patch = useMutation({
    mutationFn: ({ id, body }: { id: number; body: Record<string, unknown> }) => api(`/admin/tracker-items/${id}`, { method: "PATCH", body }),
    onSuccess: onChanged,
    onError: (e) => toast({ title: "저장하지 못했습니다", description: errText(e), variant: "destructive" }),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api(`/admin/tracker-items/${id}`, { method: "DELETE" }),
    onSuccess: onChanged,
  });

  return (
    <div className="rounded-lg border bg-card" data-testid={`tracker-${t.id}`}>
      <div className="flex flex-wrap items-center gap-3 p-4">
        <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => setOpen((v) => !v)} aria-expanded={open} data-testid={`tracker-toggle-${t.id}`}>
          {open ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
          <span className="font-semibold">{t.title}</span>
          <span className="text-sm text-muted-foreground tabular-nums">{t.counts.done}/{t.counts.total}</span>
        </button>
        <div className="flex w-40 items-center gap-2">
          <div className="h-1.5 flex-1 overflow-hidden rounded bg-muted"><div className="h-full bg-primary" style={{ width: `${pct}%` }} /></div>
          <span className="w-9 text-right text-xs tabular-nums text-muted-foreground">{pct}%</span>
        </div>
        <button type="button" onClick={onEdit} aria-label={`${t.title} 설정`} className="text-muted-foreground hover:text-foreground"><Settings2 className="h-4 w-4" /></button>
      </div>
      {/* 접어도 보이는 요약: 상태별 수 · 체크 단계별 수 */}
      <div className="flex flex-wrap gap-1.5 px-4 pb-3 text-xs">
        {t.statuses.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => { setOpen(true); setStatusFilter(statusFilter === s ? "_all" : s); }}
            className={`rounded-full border px-2 py-0.5 ${statusFilter === s ? "border-primary bg-primary/10" : ""} ${t.doneStatuses.includes(s) ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"}`}
          >
            {s} {t.counts.byStatus[s] ?? 0}
          </button>
        ))}
        {t.checkpoints.map((c) => <span key={c} className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">✓ {c} {t.counts.byCheckpoint[c] ?? 0}</span>)}
      </div>

      {open ? (
        <div className="space-y-3 border-t p-4">
          {t.description ? <p className="text-xs text-muted-foreground">{t.description}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Input className="h-8 w-56" placeholder="대상·메모 검색" value={q} onChange={(e) => setQ(e.target.value)} />
            {statusFilter !== "_all" ? <Button size="sm" variant="ghost" onClick={() => setStatusFilter("_all")}>'{statusFilter}' 필터 풀기</Button> : null}
          </div>
          <div className="relative overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="bg-muted/30 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-2 py-2 font-medium">대상</th>
                  <th className="px-2 py-2 font-medium">우선</th>
                  <th className="px-2 py-2 font-medium">담당자</th>
                  <th className="px-2 py-2 font-medium">상태</th>
                  {t.checkpoints.length ? <th className="px-2 py-2 font-medium">체크</th> : null}
                  <th className="px-2 py-2 font-medium">날짜</th>
                  <th className="px-2 py-2 font-medium">링크</th>
                  <th className="px-2 py-2 font-medium">메모</th>
                  <th className="w-8 px-2 py-2"><span className="sr-only">삭제</span></th>
                </tr>
              </thead>
              <tbody>
                {shown.map((x) => (
                  <ItemRow key={x.id} t={t} x={x} staff={staff} onPatch={(body) => patch.mutate({ id: x.id, body })} onDelete={() => { if (confirm(`"${x.label}" 행을 지울까요? 연락처록의 대상은 남습니다.`)) remove.mutate(x.id); }} />
                ))}
                {shown.length === 0 ? <tr><td colSpan={9} className="px-2 py-4 text-center text-muted-foreground">행이 없습니다.</td></tr> : null}
              </tbody>
            </table>
          </div>
          <AddItem t={t} onAdded={onChanged} />
        </div>
      ) : null}
    </div>
  );
}

function ItemRow({ t, x, staff, onPatch, onDelete }: { t: Tracker; x: TrackerItem; staff: Staff[]; onPatch: (b: Record<string, unknown>) => void; onDelete: () => void }) {
  const [link, setLink] = useState(x.linkUrl ?? "");
  const [note, setNote] = useState(x.note);
  useEffect(() => { setLink(x.linkUrl ?? ""); setNote(x.note); }, [x.linkUrl, x.note]);
  const sub = contactLine(x.contact);
  const done = t.doneStatuses.includes(x.status);
  return (
    <tr className="border-t align-top" data-testid={`tracker-item-${x.id}`}>
      <td className="min-w-[10rem] px-2 py-1.5">
        <div className={`font-medium ${done ? "text-emerald-700 dark:text-emerald-400" : ""}`}>
          {x.label}
          {x.contact?.url ? <a href={x.contact.url} target="_blank" rel="noreferrer" className="ml-1 inline-block align-middle text-muted-foreground" aria-label={`${x.label} 홈페이지`}><ExternalLink className="h-3 w-3" /></a> : null}
        </div>
        {sub ? <div className="text-xs text-muted-foreground">{sub}</div> : null}
      </td>
      <td className="px-2 py-1.5">
        <Select value={x.priority ?? "none"} onValueChange={(v) => onPatch({ priority: v === "none" ? null : v })}>
          <SelectTrigger className="h-8 w-28 text-xs" aria-label="우선순위"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">{PRIORITY_NONE_LABEL}</SelectItem>
            {PRIORITIES.map((p) => <SelectItem key={p} value={p}>{PRIORITY_LABEL[p]}</SelectItem>)}
          </SelectContent>
        </Select>
      </td>
      <td className="px-2 py-1.5">
        <Select value={x.assigneeId ? String(x.assigneeId) : "none"} onValueChange={(v) => onPatch({ assigneeId: v === "none" ? null : Number(v) })}>
          <SelectTrigger className="h-8 w-24 text-xs" aria-label="담당자"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">없음</SelectItem>
            {staff.map((u) => <SelectItem key={u.id} value={String(u.id)}>{u.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </td>
      <td className="px-2 py-1.5">
        <Select value={x.status} onValueChange={(v) => onPatch({ status: v })}>
          <SelectTrigger className="h-8 w-28 text-xs" aria-label="상태" data-testid={`tracker-item-status-${x.id}`}><SelectValue /></SelectTrigger>
          <SelectContent>{t.statuses.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
        </Select>
      </td>
      {t.checkpoints.length ? (
        <td className="whitespace-nowrap px-2 py-1.5">
          <div className="flex gap-2 pt-1.5">
            {t.checkpoints.map((c) => (
              <label key={c} className="flex items-center gap-1 text-xs">
                <Checkbox
                  checked={x.checks.includes(c)}
                  onCheckedChange={(on) => onPatch({ checks: on ? [...x.checks, c] : x.checks.filter((y) => y !== c) })}
                  aria-label={`${x.label} ${c}`}
                  data-testid={`tracker-check-${x.id}-${c}`}
                />
                {c}
              </label>
            ))}
          </div>
        </td>
      ) : null}
      <td className="px-2 py-1.5">
        <Input type="date" className="h-8 w-36 text-xs" value={x.date ?? ""} onChange={(e) => onPatch({ date: e.target.value || null })} aria-label="날짜" />
      </td>
      <td className="px-2 py-1.5">
        <div className="flex items-center gap-1">
          <Input className="h-8 w-36 text-xs" placeholder="게시물 링크" value={link} onChange={(e) => setLink(e.target.value)} onBlur={() => { if (link.trim() !== (x.linkUrl ?? "")) onPatch({ linkUrl: link.trim() || null }); }} aria-label="링크" />
          {x.linkUrl ? <a href={x.linkUrl} target="_blank" rel="noreferrer" aria-label="링크 열기"><ExternalLink className="h-3.5 w-3.5 text-muted-foreground" /></a> : null}
        </div>
      </td>
      <td className="px-2 py-1.5">
        <Input className="h-8 w-40 text-xs" placeholder="메모" value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => { if (note !== x.note) onPatch({ note }); }} aria-label="메모" />
      </td>
      <td className="px-2 py-1.5">
        <button type="button" onClick={onDelete} className="mt-1.5 text-muted-foreground hover:text-destructive" aria-label={`${x.label} 행 삭제`}><Trash2 className="h-4 w-4" /></button>
      </td>
    </tr>
  );
}

/** 행 추가: 연락처록과 연결된 표면 거기서 고르거나 새 대상을 넣고(연락처록에도 남는다), 아니면 이름만. */
function AddItem({ t, onAdded }: { t: Tracker; onAdded: () => void }) {
  const [mode, setMode] = useState<"pick" | "new">(t.contactKind ? "pick" : "new");
  const [pick, setPick] = useState("");
  const [f, setF] = useState({ name: "", university: "", department: "", contactMethod: "", contactValue: "", url: "" });
  const contacts = useQuery({
    queryKey: ["admin-contacts", t.contactKind],
    queryFn: () => api<{ items: Contact[] }>(`/admin/contacts?kind=${t.contactKind}`),
    enabled: !!t.contactKind,
  });
  const already = new Set(t.items.map((x) => x.contactId).filter(Boolean));
  const choices = (contacts.data?.items ?? []).filter((c) => c.isActive && !already.has(c.id));
  const add = useMutation({
    mutationFn: () =>
      api(`/admin/trackers/${t.id}/items`, {
        method: "POST",
        body:
          mode === "pick"
            ? { contactId: Number(pick) }
            : t.contactKind
              ? { newContact: { name: f.name.trim(), university: f.university || null, department: f.department || null, contactMethod: f.contactMethod || null, contactValue: f.contactValue || null, url: f.url || null } }
              : { label: f.name.trim() },
      }),
    onSuccess: () => { setPick(""); setF({ name: "", university: "", department: "", contactMethod: "", contactValue: "", url: "" }); onAdded(); },
    onError: (e) => toast({ title: "추가하지 못했습니다", description: errText(e), variant: "destructive" }),
  });
  const needsWhere = t.contactKind === "student_council" || t.contactKind === "university_office" || t.contactKind === "everytime";
  return (
    <div className="space-y-2 rounded-md border border-dashed p-3">
      {t.contactKind ? (
        <div className="flex gap-3 text-xs">
          <label className="flex items-center gap-1"><input type="radio" checked={mode === "pick"} onChange={() => setMode("pick")} /> 연락처록에서 고르기 ({choices.length})</label>
          <label className="flex items-center gap-1"><input type="radio" checked={mode === "new"} onChange={() => setMode("new")} /> 새 대상</label>
        </div>
      ) : null}
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
        {mode === "pick" ? (
          <Select value={pick} onValueChange={setPick}>
            <SelectTrigger className="h-9 w-72" data-testid={`tracker-pick-${t.id}`}><SelectValue placeholder="대상 고르기" /></SelectTrigger>
            <SelectContent>
              {choices.map((c) => <SelectItem key={c.id} value={String(c.id)}>{[c.university, c.department, c.name].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(" ")}</SelectItem>)}
            </SelectContent>
          </Select>
        ) : (
          <>
            {needsWhere ? <Input className="h-9 w-36" placeholder="대학" value={f.university} onChange={(e) => setF({ ...f, university: e.target.value })} /> : null}
            {t.contactKind === "student_council" || t.contactKind === "university_office" ? <Input className="h-9 w-40" placeholder="단과대·학과 / 기관" value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })} /> : null}
            <Input className="h-9 w-48" placeholder={t.contactKind === "student_council" ? "이름 (예: 컴퓨터공학과 학생회)" : "이름"} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} data-testid={`tracker-new-name-${t.id}`} />
            {t.contactKind ? (
              <>
                <Input className="h-9 w-32" placeholder="연락 수단 (예: 인스타 DM)" value={f.contactMethod} onChange={(e) => setF({ ...f, contactMethod: e.target.value })} />
                <Input className="h-9 w-44" placeholder="연락처·계정" value={f.contactValue} onChange={(e) => setF({ ...f, contactValue: e.target.value })} />
              </>
            ) : null}
          </>
        )}
        <Button type="submit" size="sm" className="h-9" disabled={add.isPending || (mode === "pick" ? !pick : !f.name.trim())} data-testid={`tracker-add-${t.id}`}>행 추가</Button>
      </form>
    </div>
  );
}

function TrackerDialog({ projectId, tracker, open, onClose, onSaved }: { projectId: number; tracker: Tracker | null; open: boolean; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState("");
  const [statuses, setStatuses] = useState("미진행, 진행 중, 완료");
  const [done, setDone] = useState<string[]>(["완료"]);
  const [checkpoints, setCheckpoints] = useState("");
  const [kind, setKind] = useState<string>("none");
  useEffect(() => {
    if (!open) return;
    setTitle(tracker?.title ?? "");
    setStatuses((tracker?.statuses ?? ["미진행", "진행 중", "완료"]).join(", "));
    setDone(tracker?.doneStatuses ?? ["완료"]);
    setCheckpoints((tracker?.checkpoints ?? []).join(", "));
    setKind(tracker?.contactKind ?? "none");
  }, [open, tracker]);
  const list = statuses.split(",").map((s) => s.trim()).filter(Boolean);
  const save = useMutation({
    mutationFn: () => {
      const body = {
        title: title.trim(),
        statuses: list,
        doneStatuses: done.filter((d) => list.includes(d)),
        checkpoints: checkpoints.split(",").map((s) => s.trim()).filter(Boolean),
        contactKind: kind === "none" ? null : kind,
      };
      return tracker ? api(`/admin/trackers/${tracker.id}`, { method: "PATCH", body }) : api(`/admin/ops-projects/${projectId}/trackers`, { method: "POST", body });
    },
    onSuccess: () => { onSaved(); onClose(); },
    onError: (e) => toast({ title: "저장하지 못했습니다", description: errText(e), variant: "destructive" }),
  });
  const remove = useMutation({
    mutationFn: () => api(`/admin/trackers/${tracker!.id}`, { method: "DELETE" }),
    onSuccess: () => { onSaved(); onClose(); },
  });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{tracker ? "현황표 설정" : "현황표 추가"}</DialogTitle>
          <DialogDescription>칸은 공통이고, 상태 단계만 표마다 정합니다.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="tr-title">이름</Label>
            <Input id="tr-title" placeholder="예: 후원사 섭외 현황" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tr-statuses">상태 단계 (쉼표로, 순서대로)</Label>
            <Input id="tr-statuses" value={statuses} onChange={(e) => setStatuses(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>끝으로 셀 상태 (진행률)</Label>
            <div className="flex flex-wrap gap-3">
              {list.map((s) => (
                <label key={s} className="flex items-center gap-1.5 text-sm">
                  <Checkbox checked={done.includes(s)} onCheckedChange={(on) => setDone(on ? [...done, s] : done.filter((d) => d !== s))} />{s}
                </label>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tr-checks">체크 단계 (선택 · 예: 1차, 2차, 마감)</Label>
            <Input id="tr-checks" value={checkpoints} onChange={(e) => setCheckpoints(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>연락처록 구분 (선택 · 고르면 대상을 연락처록에서 고르고 새 대상도 거기 남습니다)</Label>
            <Select value={kind} onValueChange={setKind}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">연결 안 함 (이름만)</SelectItem>
                {CONTACT_KINDS.map((k) => <SelectItem key={k} value={k}>{CONTACT_KIND_LABEL[k as ContactKind]}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter className="gap-2">
          {tracker ? <Button variant="ghost" className="mr-auto text-destructive" onClick={() => { if (confirm(`"${tracker.title}" 과 그 행 ${tracker.counts.total}개를 지울까요? 연락처록은 남습니다.`)) remove.mutate(); }}>현황표 삭제</Button> : null}
          <Button variant="outline" onClick={onClose}>취소</Button>
          <Button disabled={!title.trim() || list.length < 2 || save.isPending} onClick={() => save.mutate()} data-testid="button-save-tracker">저장</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
