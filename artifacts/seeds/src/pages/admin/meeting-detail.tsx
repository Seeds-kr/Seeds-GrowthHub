import { OpsProjectSelect } from "@/components/ops/OpsProjectSelect";
import { useEffect, useState } from "react";
import { Link, useParams } from "wouter";
import ReactMarkdown from "react-markdown";
import { NotionEditor } from "@/components/editor/NotionEditor";
import { CategorySelect, ParticipantsPicker } from "@/components/meetings/MeetingPickers";
import { useAutosave, autosaveLabel } from "@/hooks/use-autosave";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/mvp3-api";
import {
  type MeetingDetail,
  type OpsTask,
  MEETING_TYPE_LABEL,
  MEETING_VISIBILITY_LABEL,
  OPS_TASK_STATUS_LABEL,
  OPS_TASK_PRIORITY_LABEL,
  OPS_TASK_PRIORITIES,
  isOverdue,
} from "@/lib/meetings-api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { Loader2, ArrowLeft, Plus, Trash2, AlertTriangle } from "lucide-react";

type AdminUserListItem = {
  id: number;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
};

/**
 * 노션처럼 바로 쓰는 회의록(2026-12-19 피드백). 따로 「편집」 을 누르지 않고, 운영진 누구나 들어와서
 * 쓰면 잠깐 멈출 때마다 자동 저장된다. 그사이 다른 사람이 고쳤으면 덮지 않고 묻는다.
 * 결정사항은 따로 둔다(ADR-006 — 인수인계·감사에서 결정만 뽑아 본다).
 */
function LiveMeeting({ data }: { data: MeetingDetail }) {
  const qc = useQueryClient();
  const save = useAutosave(`/admin/meetings/${data.id}`, data.updatedAt);
  const [title, setTitle] = useState(data.title);
  const [body, setBody] = useState(data.bodyMd);
  const [decisions, setDecisions] = useState(data.decisionsMd);
  const [categoryId, setCategoryId] = useState<number | null>(data.categoryId ?? null);
  const [people, setPeople] = useState({ userIds: data.participantUserIds ?? [], externals: data.participants });
  const [visibility, setVisibility] = useState(data.visibility);
  const [when, setWhen] = useState(() => toLocalInput(data.meetingDate));

  // 목록·연결 화면은 저장되면 새로 읽게 한다(이 화면 자체는 다시 읽지 않는다 — 쓰는 중 내용을 잃지 않게).
  useEffect(() => {
    if (save.status.kind === "saved") qc.invalidateQueries({ queryKey: ["admin-meetings"] });
  }, [save.status, qc]);

  const takeTheirs = () => {
    if (save.status.kind !== "conflict") return;
    const c = save.status.current as unknown as MeetingDetail;
    setTitle(c.title);
    setBody(c.bodyMd);
    setDecisions(c.decisionsMd);
    setCategoryId(c.categoryId ?? null);
    setPeople({ userIds: c.participantUserIds ?? [], externals: c.participants });
    setVisibility(c.visibility);
    setWhen(toLocalInput(c.meetingDate));
    save.acceptTheirs(c.updatedAt);
  };

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-1 flex items-center justify-end gap-2 text-xs text-muted-foreground" aria-live="polite" data-testid="autosave-status">
        {autosaveLabel(save.status)}
      </div>
      {save.status.kind === "conflict" ? (
        <div className="mb-4 rounded-md border border-amber-500/50 bg-amber-50 p-3 text-sm dark:bg-amber-950/30" role="alert">
          <p className="font-medium">이 회의록을 그사이 다른 사람이 고쳤습니다.</p>
          <p className="mt-1 text-xs text-muted-foreground">내가 쓴 내용은 아직 저장되지 않았습니다. 어느 쪽을 남길지 골라 주세요.</p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" variant="outline" onClick={takeTheirs}>그 사람이 고친 내용 불러오기</Button>
            <Button size="sm" onClick={save.overwrite}>내 내용으로 덮기</Button>
          </div>
        </div>
      ) : null}

      <input
        value={title}
        onChange={(e) => { setTitle(e.target.value); if (e.target.value.trim()) save.change({ title: e.target.value.trim() }); }}
        className="w-full bg-transparent text-3xl font-serif font-bold outline-none placeholder:text-muted-foreground/50"
        placeholder="제목 없음"
        aria-label="회의 제목"
        data-testid="meeting-title"
      />

      <dl className="mt-4 grid grid-cols-[6rem_1fr] items-center gap-x-3 gap-y-2 text-sm">
        <dt className="text-muted-foreground">유형</dt>
        <dd className="max-w-xs"><CategorySelect value={categoryId} onChange={(v) => { setCategoryId(v); save.change({ categoryId: v }); }} testId="meeting-detail-category" /></dd>
        <dt className="text-muted-foreground">일시</dt>
        <dd>
          <Input
            type="datetime-local"
            className="h-9 w-56"
            value={when}
            onChange={(e) => { setWhen(e.target.value); if (e.target.value) save.change({ meetingDate: new Date(e.target.value).toISOString() }); }}
          />
        </dd>
        <dt className="text-muted-foreground">공개 범위</dt>
        <dd className="max-w-xs">
          <Select value={visibility} onValueChange={(v) => { setVisibility(v as typeof visibility); save.change({ visibility: v }); }}>
            <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(MEETING_VISIBILITY_LABEL) as (keyof typeof MEETING_VISIBILITY_LABEL)[]).map((k) => (
                <SelectItem key={k} value={k}>{MEETING_VISIBILITY_LABEL[k]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </dd>
        <dt className="self-start pt-1 text-muted-foreground">참석자</dt>
        <dd>
          <ParticipantsPicker
            userIds={people.userIds}
            externals={people.externals}
            onChange={(v) => { setPeople(v); save.change({ participantUserIds: v.userIds, participants: v.externals }); }}
            testId="meeting-detail-participants"
          />
        </dd>
      </dl>

      <hr className="my-6 border-border" />
      <NotionEditor
        value={body}
        onChange={(md) => { setBody(md); save.change({ bodyMd: md }); }}
        uploadTarget={{ linkedObjectType: "meeting", linkedObjectId: data.id }}
        testId="meeting-body-editor"
      />

      <h2 className="mt-10 flex items-baseline gap-2 border-b pb-1.5 text-lg font-semibold">
        결정사항
        <span className="text-xs font-normal text-muted-foreground">인수인계·감사에서 따로 모아 보는 칸입니다</span>
      </h2>
      <NotionEditor
        value={decisions}
        onChange={(md) => { setDecisions(md); save.change({ decisionsMd: md }); }}
        placeholder="정한 것을 한 줄씩 적으세요."
        className="mt-3"
        uploadTarget={{ linkedObjectType: "meeting", linkedObjectId: data.id }}
        testId="meeting-decisions-editor"
      />
    </div>
  );
}

function toLocalInput(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function AdminMeetingDetailPage() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const qc = useQueryClient();

  const { data, isLoading, error } = useQuery<MeetingDetail, ApiError>({
    queryKey: ["admin-meeting", id],
    queryFn: () => api<MeetingDetail>(`/admin/meetings/${id}`),
    enabled: Number.isFinite(id),
  });

  const { data: users } = useQuery({
    queryKey: ["admin-users-all"],
    queryFn: () => api<{ items: AdminUserListItem[] }>("/admin/users"),
  });

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    title: "",
    description: "",
    assigneeId: "" as string,
    dueDate: "",
    priority: "medium" as (typeof OPS_TASK_PRIORITIES)[number],
  });

  const createTask = useMutation({
    mutationFn: () =>
      api<OpsTask>(`/admin/meetings/${id}/action-items`, {
        method: "POST",
        body: {
          title: form.title,
          description: form.description,
          assigneeId: form.assigneeId ? Number(form.assigneeId) : null,
          dueDate: form.dueDate || null,
          priority: form.priority,
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-meeting", id] });
      qc.invalidateQueries({ queryKey: ["admin-ops-tasks"] });
      toast({ title: "액션 아이템이 추가되었습니다." });
      setOpen(false);
      setForm({
        title: "",
        description: "",
        assigneeId: "",
        dueDate: "",
        priority: "medium",
      });
    },
    onError: (e: any) =>
      toast({
        title: "추가 실패",
        description: e?.data?.error ?? e.message,
        variant: "destructive",
      }),
  });

  const linkProject = useMutation({
    mutationFn: (opsProjectId: number | null) => api(`/admin/meetings/${id}`, { method: "PATCH", body: { opsProjectId } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-meeting", id] });
      qc.invalidateQueries({ queryKey: ["admin-ops-project"] });
      toast({ title: "운영 프로젝트 연결을 바꿨습니다." });
    },
    onError: (e: any) => toast({ title: "실패", description: e?.data?.error ?? e.message, variant: "destructive" }),
  });

  const updateMeeting = useMutation({
    mutationFn: (body: Record<string, string>) =>
      api(`/admin/meetings/${id}`, { method: "PATCH", body }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-meeting", id] });
      toast({ title: "저장되었습니다." });
    },
    onError: (e: any) =>
      toast({ title: "실패", description: e?.data?.error ?? e.message, variant: "destructive" }),
  });

  const removeMeeting = useMutation({
    mutationFn: () =>
      api(`/admin/meetings/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-meetings"] });
      window.history.back();
    },
    onError: (e: any) =>
      toast({
        title: "삭제 실패",
        description: e?.data?.error ?? e.message,
        variant: "destructive",
      }),
  });

  if (isLoading) {
    return (
      <>
        <Loader2 className="w-6 h-6 animate-spin" />
      </>
    );
  }
  if (error || !data) {
    return (
      <>
        <div className="text-muted-foreground">회의록을 찾을 수 없습니다.</div>
        <Link href="/admin/meetings" className="text-primary text-sm mt-4 inline-block">
          ← 목록으로
        </Link>
      </>
    );
  }

  return (
    <>
      <Link
        href="/admin/meetings"
        className="text-sm text-muted-foreground hover:text-foreground inline-flex items-center gap-1 mb-4"
      >
        <ArrowLeft className="w-4 h-4" /> 회의록 목록
      </Link>

      {/* 관련 운영 프로젝트(설계 09 §8). 연결하면 이후 액션 아이템이 그 프로젝트 할 일로도 들어간다. */}
      <div className="mb-3">
        <OpsProjectSelect compact value={data.opsProjectId ?? null} onChange={(v) => linkProject.mutate(v)} testId="meeting-detail-ops-project" />
      </div>

      <div className="mb-4 flex justify-end gap-2">
        <Button onClick={() => setOpen(true)} data-testid="btn-new-action-item">
          <Plus className="w-4 h-4 mr-1" /> 액션 아이템 추가
        </Button>
        <Button
          variant="outline"
          aria-label="회의록 삭제"
          onClick={() => {
            if (confirm("이 회의록을 삭제하시겠습니까? 연결된 액션 아이템의 출처 참조도 끊깁니다.")) {
              removeMeeting.mutate();
            }
          }}
        >
          <Trash2 className="w-4 h-4" />
        </Button>
      </div>

      {/* key: 다른 회의록으로 옮기면 편집 상태를 새로 시작한다. */}
      <LiveMeeting key={data.id} data={data} />

      <div className="mt-10 grid grid-cols-1 lg:grid-cols-2 gap-4">
        {(data.agendaMd.trim() || data.pendingMd.trim() || data.notesMd.trim()) && (
          <Card className="border-dashed">
            <CardHeader>
              <CardTitle className="text-base text-muted-foreground">
                이전 형식 기록
              </CardTitle>
              <p className="text-xs text-muted-foreground">
                구 고정 섹션입니다. 내용은 위 &ldquo;회의 내용&rdquo;으로 옮겨졌으며 여기서는 읽기 전용입니다.
              </p>
            </CardHeader>
            <CardContent className="prose prose-sm max-w-none dark:prose-invert opacity-70">
              {data.agendaMd.trim() && <><h3>안건</h3><ReactMarkdown>{data.agendaMd}</ReactMarkdown></>}
              {data.pendingMd.trim() && <><h3>보류</h3><ReactMarkdown>{data.pendingMd}</ReactMarkdown></>}
              {data.notesMd.trim() && <><h3>메모</h3><ReactMarkdown>{data.notesMd}</ReactMarkdown></>}
            </CardContent>
          </Card>
        )}
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            액션 아이템
            <Badge variant="secondary">{data.actionItems.length}</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {data.actionItems.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              아직 액션 아이템이 없습니다. 위 "액션 아이템 추가"로 시작하세요.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {data.actionItems.map((t) => (
                <li
                  key={t.id}
                  className="py-3 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-sm flex items-center gap-2 flex-wrap">
                      {t.title}
                      {isOverdue(t) ? (
                        <Badge variant="destructive" className="gap-1">
                          <AlertTriangle className="w-3 h-3" /> 기한 초과
                        </Badge>
                      ) : null}
                    </div>
                    {t.description ? (
                      <p className="text-xs text-muted-foreground mt-1 whitespace-pre-wrap">
                        {t.description}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground shrink-0">
                    <Badge variant="outline">{OPS_TASK_STATUS_LABEL[t.status]}</Badge>
                    <Badge variant="outline">{OPS_TASK_PRIORITY_LABEL[t.priority]}</Badge>
                    {t.dueDate ? <span>{t.dueDate}</span> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3">
            <Link
              href="/admin/tasks"
              className="text-xs text-primary hover:underline"
            >
              전체 작업 보드 보기 →
            </Link>
          </div>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>액션 아이템 추가</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label htmlFor="ai-title">제목 *</Label>
              <Input
                id="ai-title"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="ai-desc">설명</Label>
              <Textarea
                id="ai-desc"
                rows={3}
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
              />
            </div>
            {/* W11 — B tier, same reasoning as the meeting create dialog. */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <Label>담당자</Label>
                <Select
                  value={form.assigneeId || "_none"}
                  onValueChange={(v) =>
                    setForm({ ...form, assigneeId: v === "_none" ? "" : v })
                  }
                >
                  <SelectTrigger><SelectValue placeholder="미지정" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="_none">미지정</SelectItem>
                    {users?.items
                      .filter((u) => u.isActive)
                      .map((u) => (
                        <SelectItem key={u.id} value={String(u.id)}>
                          {u.name || u.email}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>우선순위</Label>
                <Select
                  value={form.priority}
                  onValueChange={(v) =>
                    setForm({
                      ...form,
                      priority: v as (typeof OPS_TASK_PRIORITIES)[number],
                    })
                  }
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {OPS_TASK_PRIORITIES.map((p) => (
                      <SelectItem key={p} value={p}>
                        {OPS_TASK_PRIORITY_LABEL[p]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="ai-due">기한</Label>
                <Input
                  id="ai-due"
                  type="date"
                  value={form.dueDate}
                  onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              취소
            </Button>
            <Button
              onClick={() => createTask.mutate()}
              disabled={!form.title.trim() || createTask.isPending}
              data-testid="btn-save-action-item"
            >
              {createTask.isPending && (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              )}
              추가
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
