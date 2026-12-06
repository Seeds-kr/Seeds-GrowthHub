import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useParams } from "wouter";
import { api } from "@/lib/mvp3-api";
import { OPS_TASK_STATUSES, OPS_TASK_STATUS_LABEL, isOverdue, type OpsTask, type OpsTaskStatus } from "@/lib/meetings-api";
import {
  OPS_PROJECT_STATUS_LABEL,
  OPS_PROJECT_STATUS_TONE,
  anchorLabel,
  dday,
  fmtDay,
  type OpsProjectDetail,
  type OpsProjectStatus,
  type OpsProjectTemplate,
} from "@/lib/ops-projects";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { Loader2, ExternalLink, Trash2 } from "lucide-react";
import { Trackers } from "@/components/ops/Trackers";

/**
 * 운영 프로젝트 상세 (설계 09). 위: 기간·책임자·상태. 아래: 할 일 — 체크로 끝내고, 담당자·
 * 상태·결과물 링크를 그 자리에서 고친다. 기준일을 바꾸면 기준에 묶인 할 일 날짜가 같이 움직인다.
 */
type Anchor = "date" | "start" | "mid" | "end";
const errText = (e: any) => e?.data?.error ?? e?.message ?? "실패";

export default function AdminOpsProjectDetail() {
  const { id } = useParams<{ id: string }>();
  const [, setLocation] = useLocation();
  const qc = useQueryClient();
  const key = ["admin-ops-project", id];
  const { data: p, isLoading } = useQuery({ queryKey: key, queryFn: () => api<OpsProjectDetail>(`/admin/ops-projects/${id}`) });
  const users = useQuery({ queryKey: ["admin", "users"], queryFn: () => api<{ items: { id: number; name: string; role: string; isActive: boolean }[] }>("/admin/users") });
  const templates = useQuery({ queryKey: ["ops-project-templates"], queryFn: () => api<{ items: OpsProjectTemplate[] }>("/admin/ops-project-templates") });
  const staff = (users.data?.items ?? []).filter((u) => u.isActive && u.role === "admin");

  const refresh = () => {
    qc.invalidateQueries({ queryKey: key });
    qc.invalidateQueries({ queryKey: ["admin-ops-projects"] });
    qc.invalidateQueries({ queryKey: ["admin-ops-tasks"] });
  };
  const patchProject = useMutation({
    mutationFn: (body: Record<string, unknown>) => api(`/admin/ops-projects/${id}`, { method: "PATCH", body }),
    onSuccess: refresh,
    onError: (e) => toast({ title: "저장하지 못했습니다", description: errText(e), variant: "destructive" }),
  });
  const patchTask = useMutation({
    mutationFn: ({ taskId, body }: { taskId: number; body: Record<string, unknown> }) => api(`/admin/ops-tasks/${taskId}`, { method: "PATCH", body }),
    onSuccess: refresh,
    onError: (e) => toast({ title: "저장하지 못했습니다", description: errText(e), variant: "destructive" }),
  });
  const deleteTask = useMutation({
    mutationFn: (taskId: number) => api(`/admin/ops-tasks/${taskId}`, { method: "DELETE" }),
    onSuccess: refresh,
  });
  const applyTemplate = useMutation({
    mutationFn: (templateKey: string) => api<{ createdTasks: number }>(`/admin/ops-projects/${id}/apply-template`, { method: "POST", body: { templateKey } }),
    onSuccess: (r) => { refresh(); toast({ title: `할 일 ${r.createdTasks}개를 더했습니다` }); },
    onError: (e) => toast({ title: "실패", description: errText(e), variant: "destructive" }),
  });
  const removeProject = useMutation({
    mutationFn: () => api(`/admin/ops-projects/${id}`, { method: "DELETE" }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin-ops-projects"] }); setLocation("/admin/ops-projects"); },
    onError: (e) => toast({ title: "지우지 못했습니다", description: errText(e), variant: "destructive" }),
  });

  if (isLoading) return <Loader2 className="mx-auto animate-spin" />;
  if (!p) return <p className="text-muted-foreground">운영 프로젝트를 찾을 수 없습니다.</p>;

  const live = p.tasks.filter((t) => t.status !== "canceled");
  const done = live.filter((t) => t.status === "done").length;
  const pct = live.length ? Math.round((done / live.length) * 100) : 0;

  return (
    <>
      <div className="mb-2 text-sm"><Link href="/admin/ops-projects" className="text-muted-foreground hover:underline">← 운영 프로젝트</Link></div>
      <div className="mb-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-3xl font-serif font-bold">{p.title}</h1>
            {p.description ? <p className="mt-2 max-w-3xl whitespace-pre-line text-sm text-muted-foreground">{p.description}</p> : null}
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className={OPS_PROJECT_STATUS_TONE[p.status]}>{OPS_PROJECT_STATUS_LABEL[p.status]}</Badge>
            <Select value={p.status} onValueChange={(v) => patchProject.mutate({ status: v })}>
              <SelectTrigger className="h-9 w-32" aria-label="상태 바꾸기"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.keys(OPS_PROJECT_STATUS_LABEL) as OpsProjectStatus[]).map((s) => <SelectItem key={s} value={s}>{OPS_PROJECT_STATUS_LABEL[s]}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
          <DateField label={p.startLabel} value={p.startDate} testId="op-start" onSave={(v) => patchProject.mutate({ startDate: v })} />
          <DateField label={p.endLabel} value={p.endDate} testId="op-end" onSave={(v) => patchProject.mutate({ endDate: v })} />
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">책임자</Label>
            <Select value={p.ownerId ? String(p.ownerId) : "none"} onValueChange={(v) => patchProject.mutate({ ownerId: v === "none" ? null : Number(v) })}>
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">정하지 않음</SelectItem>
                {staff.map((u) => <SelectItem key={u.id} value={String(u.id)}>{u.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <div className="flex justify-between text-xs text-muted-foreground"><span>진행 {done}/{live.length}</span><span className="tabular-nums">{pct}%</span></div>
            <div className="mt-2 h-2 overflow-hidden rounded bg-muted"><div className="h-full bg-primary" style={{ width: `${pct}%` }} data-testid="op-progress" /></div>
          </div>
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          <Link href={`/admin/tasks?projectId=${p.id}`} className="underline underline-offset-4">작업 보드에서 보기</Link>
          {p.recruitmentId ? <Link href="/admin/recruitments" className="underline underline-offset-4">연결된 모집 공고: {p.recruitmentTitle}</Link> : null}
        </div>
      </div>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">할 일</h2>
          {templates.data?.items.length ? (
            <TemplateAdder templates={templates.data.items} busy={applyTemplate.isPending} onApply={(k) => applyTemplate.mutate(k)} />
          ) : null}
        </div>

        {p.tasks.length === 0 ? (
          <p className="rounded-lg border bg-card p-6 text-center text-sm text-muted-foreground">할 일이 없습니다. 아래에서 추가하거나 템플릿 할 일을 불러오세요.</p>
        ) : (
          <div className="relative overflow-x-auto rounded-lg border bg-card">
            <table className="w-full text-sm">
              <thead className="bg-muted/30 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="w-10 px-3 py-2"><span className="sr-only">완료</span></th>
                  <th className="px-3 py-2 font-medium">할 일</th>
                  <th className="px-3 py-2 font-medium">기한</th>
                  <th className="px-3 py-2 font-medium">담당자</th>
                  <th className="px-3 py-2 font-medium">상태</th>
                  <th className="px-3 py-2 font-medium">결과물</th>
                  <th className="w-10 px-3 py-2"><span className="sr-only">삭제</span></th>
                </tr>
              </thead>
              <tbody>
                {p.tasks.map((t) => (
                  <TaskRow
                    key={t.id}
                    t={t}
                    p={p}
                    staff={staff}
                    onPatch={(body) => patchTask.mutate({ taskId: t.id, body })}
                    onDelete={() => { if (confirm(`"${t.title}" 를 지울까요?`)) deleteTask.mutate(t.id); }}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
        <AddTask p={p} staff={staff} onAdded={refresh} />
      </section>

      {/* 회의·문서(설계 09 §8). 회의에서 남긴 액션 아이템은 위 할 일에도 들어온다. */}
      <section className="mt-10 grid gap-4 lg:grid-cols-2">
        <div className="rounded-lg border bg-card p-4" data-testid="op-meetings">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="font-semibold">회의 <span className="text-sm font-normal text-muted-foreground">{p.meetings.length}</span></h2>
            <Link href={`/admin/meetings?new=1&opsProjectId=${p.id}`} className="text-sm underline underline-offset-4" data-testid="op-new-meeting">+ 회의</Link>
          </div>
          {p.meetings.length === 0 ? <p className="text-sm text-muted-foreground">연결된 회의가 없습니다. 이 프로젝트로 회의를 열면 결정·액션 아이템이 여기에 모입니다.</p> : (
            <ul className="space-y-1.5 text-sm">
              {p.meetings.map((m) => (
                <li key={m.id} className="flex items-baseline justify-between gap-3">
                  <Link href={`/admin/meetings/${m.id}`} className="min-w-0 truncate font-medium hover:underline">{m.title}</Link>
                  <span className="shrink-0 text-xs text-muted-foreground">{new Date(m.meetingDate).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" })}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="rounded-lg border bg-card p-4" data-testid="op-documents">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="font-semibold">문서 <span className="text-sm font-normal text-muted-foreground">{p.documents.length}</span></h2>
            <Link href={`/admin/documents?new=1&opsProjectId=${p.id}`} className="text-sm underline underline-offset-4" data-testid="op-new-document">+ 문서</Link>
          </div>
          {p.documents.length === 0 ? <p className="text-sm text-muted-foreground">연결된 문서가 없습니다. 기획안·요청 문구·회고처럼 이 일에 딸린 글을 여기에 묶습니다.</p> : (
            <ul className="space-y-1.5 text-sm">
              {p.documents.map((d) => (
                <li key={d.id} className="flex items-baseline justify-between gap-3">
                  <Link href={`/admin/documents/${d.id}`} className="min-w-0 truncate font-medium hover:underline">{d.title}</Link>
                  <span className="shrink-0 text-xs text-muted-foreground">{new Date(d.updatedAt).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" })} 고침</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <Trackers projectId={p.id} staff={staff} />

      {p.tasks.length === 0 ? (
        <div className="mt-10 border-t pt-4">
          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => { if (confirm("이 운영 프로젝트를 지울까요?")) removeProject.mutate(); }}>프로젝트 삭제</Button>
        </div>
      ) : null}
    </>
  );
}

function DateField({ label, value, testId, onSave }: { label: string; value: string | null; testId: string; onSave: (v: string | null) => void }) {
  const [v, setV] = useState(value ?? "");
  useEffect(() => setV(value ?? ""), [value]);
  return (
    <div className="space-y-1">
      <Label htmlFor={testId} className="text-xs text-muted-foreground">{label}</Label>
      <Input id={testId} type="date" className="h-9" value={v} onChange={(e) => setV(e.target.value)} onBlur={() => { if ((v || null) !== value) onSave(v || null); }} />
    </div>
  );
}

function TaskRow({ t, p, staff, onPatch, onDelete }: {
  t: OpsTask; p: OpsProjectDetail; staff: { id: number; name: string }[];
  onPatch: (body: Record<string, unknown>) => void; onDelete: () => void;
}) {
  const [url, setUrl] = useState(t.resultUrl ?? "");
  useEffect(() => setUrl(t.resultUrl ?? ""), [t.resultUrl]);
  const doneish = t.status === "done" || t.status === "canceled";
  const anchor = anchorLabel(p, t);
  return (
    <tr className={`border-t ${doneish ? "text-muted-foreground" : ""}`} data-testid={`op-task-${t.id}`}>
      <td className="px-3 py-2">
        <Checkbox checked={t.status === "done"} onCheckedChange={(on) => onPatch({ status: on ? "done" : "todo" })} aria-label={`${t.title} 완료`} />
      </td>
      <td className={`px-3 py-2 font-medium ${t.status === "done" ? "line-through" : ""}`}>{t.title}</td>
      <td className="whitespace-nowrap px-3 py-2">
        {t.dueDate ? (
          <span className={!doneish && isOverdue(t) ? "font-medium text-red-600 dark:text-red-400" : ""}>
            {fmtDay(t.dueDate)} <span className="text-xs">({dday(t.dueDate)})</span>
          </span>
        ) : <span className="text-muted-foreground">{anchor ? "기준일을 정하면 잡힘" : "—"}</span>}
        {anchor ? <div className="text-xs text-muted-foreground">{anchor}</div> : null}
      </td>
      <td className="px-3 py-2">
        <Select value={t.assigneeId ? String(t.assigneeId) : "none"} onValueChange={(v) => onPatch({ assigneeId: v === "none" ? null : Number(v) })}>
          <SelectTrigger className="h-8 w-32 text-xs" aria-label="담당자"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">없음</SelectItem>
            {staff.map((u) => <SelectItem key={u.id} value={String(u.id)}>{u.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </td>
      <td className="px-3 py-2">
        <Select value={t.status} onValueChange={(v) => onPatch({ status: v as OpsTaskStatus })}>
          <SelectTrigger className="h-8 w-24 text-xs" aria-label="상태"><SelectValue /></SelectTrigger>
          <SelectContent>{OPS_TASK_STATUSES.map((s) => <SelectItem key={s} value={s}>{OPS_TASK_STATUS_LABEL[s]}</SelectItem>)}</SelectContent>
        </Select>
      </td>
      <td className="px-3 py-2">
        <div className="flex items-center gap-1">
          <Input
            className="h-8 w-40 text-xs"
            placeholder="링크"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onBlur={() => { if (url.trim() !== (t.resultUrl ?? "")) onPatch({ resultUrl: url.trim() || null }); }}
            aria-label="결과물 링크"
          />
          {t.resultUrl ? <a href={t.resultUrl} target="_blank" rel="noreferrer" aria-label="결과물 열기"><ExternalLink className="h-4 w-4 text-muted-foreground" /></a> : null}
        </div>
      </td>
      <td className="px-3 py-2">
        <button type="button" onClick={onDelete} aria-label={`${t.title} 삭제`} className="text-muted-foreground hover:text-destructive"><Trash2 className="h-4 w-4" /></button>
      </td>
    </tr>
  );
}

function AddTask({ p, staff, onAdded }: { p: OpsProjectDetail; staff: { id: number; name: string }[]; onAdded: () => void }) {
  const [title, setTitle] = useState("");
  const [anchor, setAnchor] = useState<Anchor>("date");
  const [days, setDays] = useState("0");
  const [date, setDate] = useState("");
  const [assignee, setAssignee] = useState("none");
  const add = useMutation({
    mutationFn: () =>
      api("/admin/ops-tasks", {
        method: "POST",
        body: {
          title: title.trim(),
          projectId: p.id,
          assigneeId: assignee === "none" ? null : Number(assignee),
          ...(anchor === "date"
            ? { dueDate: date || null }
            // 화면은 "며칠 전" 으로 받는다 — 음수를 입력하게 하지 않는다.
            : { dueAnchor: anchor, dueOffsetDays: -Number(days || 0) }),
        },
      }),
    onSuccess: () => { setTitle(""); setDays("0"); setDate(""); onAdded(); },
    onError: (e) => toast({ title: "추가하지 못했습니다", description: errText(e), variant: "destructive" }),
  });
  return (
    <form
      className="flex flex-wrap items-end gap-2 rounded-lg border border-dashed p-3"
      onSubmit={(e) => { e.preventDefault(); if (title.trim()) add.mutate(); }}
    >
      <div className="min-w-[12rem] flex-1 space-y-1">
        <Label htmlFor="new-task-title" className="text-xs">새 할 일</Label>
        <Input id="new-task-title" className="h-9" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="예: 인스타그램 모집 포스터 게시" />
      </div>
      <div className="space-y-1">
        <Label className="text-xs">기한</Label>
        <Select value={anchor} onValueChange={(v) => setAnchor(v as Anchor)}>
          <SelectTrigger className="h-9 w-36" data-testid="new-task-anchor"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="date">날짜로</SelectItem>
            <SelectItem value="start">{p.startLabel} 기준</SelectItem>
            <SelectItem value="mid">기간 중간 기준</SelectItem>
            <SelectItem value="end">{p.endLabel} 기준</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {anchor === "date" ? (
        <div className="space-y-1">
          <Label htmlFor="new-task-date" className="text-xs">날짜</Label>
          <Input id="new-task-date" type="date" className="h-9 w-40" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      ) : (
        <div className="space-y-1">
          <Label htmlFor="new-task-days" className="text-xs">며칠 전 (뒤면 음수)</Label>
          <Input id="new-task-days" type="number" className="h-9 w-24" value={days} onChange={(e) => setDays(e.target.value)} />
        </div>
      )}
      <div className="space-y-1">
        <Label className="text-xs">담당자</Label>
        <Select value={assignee} onValueChange={setAssignee}>
          <SelectTrigger className="h-9 w-32"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">없음</SelectItem>
            {staff.map((u) => <SelectItem key={u.id} value={String(u.id)}>{u.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <Button type="submit" className="h-9" disabled={!title.trim() || add.isPending} data-testid="button-add-op-task">추가</Button>
    </form>
  );
}

function TemplateAdder({ templates, busy, onApply }: { templates: OpsProjectTemplate[]; busy: boolean; onApply: (key: string) => void }) {
  const [k, setK] = useState(templates[0]?.key ?? "");
  return (
    <div className="flex items-center gap-2">
      <Select value={k} onValueChange={setK}>
        <SelectTrigger className="h-9 w-56 text-xs"><SelectValue /></SelectTrigger>
        <SelectContent>{templates.map((t) => <SelectItem key={t.key} value={t.key}>{t.label} · {t.taskCount}개</SelectItem>)}</SelectContent>
      </Select>
      <Button variant="outline" size="sm" disabled={!k || busy} onClick={() => { if (confirm("템플릿 할 일을 이 프로젝트에 더할까요?")) onApply(k); }}>템플릿 할 일 더하기</Button>
    </div>
  );
}
