import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { api } from "@/lib/mvp3-api";
import {
  OPS_PROJECT_STATUS_LABEL,
  OPS_PROJECT_STATUS_TONE,
  dday,
  fmtDay,
  type OpsProjectListItem,
  type OpsProjectTemplate,
} from "@/lib/ops-projects";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/EmptyState";
import { toast } from "@/hooks/use-toast";
import { Loader2 } from "lucide-react";

/**
 * 운영 프로젝트 목록 (설계 09). 운영진이 하는 일 한 덩어리마다 카드 하나 —
 * 진행률·지난 할 일·다음 마감을 보고 들어간다.
 */
export default function AdminOpsProjects() {
  const [, setLocation] = useLocation();
  const [creating, setCreating] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const { data, isLoading } = useQuery({
    queryKey: ["admin-ops-projects"],
    queryFn: () => api<{ items: OpsProjectListItem[] }>("/admin/ops-projects"),
  });
  const items = (data?.items ?? []).filter((p) => showArchived || p.status !== "archived");
  const archivedCount = (data?.items ?? []).filter((p) => p.status === "archived").length;

  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-serif font-bold">운영 프로젝트</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            모집 홍보·정기모임·해커톤처럼 운영진이 함께 하는 일을 묶습니다. 할 일은 작업 보드에도 같이 뜹니다.
          </p>
        </div>
        <Button onClick={() => setCreating(true)} data-testid="button-new-ops-project">+ 새 운영 프로젝트</Button>
      </div>

      {isLoading ? (
        <Loader2 className="mx-auto animate-spin" />
      ) : items.length === 0 ? (
        <Card><CardContent className="p-0"><EmptyState title="운영 프로젝트가 없습니다." hint="템플릿을 고르면 할 일이 날짜와 함께 만들어집니다." /></CardContent></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((p) => {
            const pct = p.counts.total ? Math.round((p.counts.done / p.counts.total) * 100) : 0;
            return (
              <Link key={p.id} href={`/admin/ops-projects/${p.id}`} className="block" data-testid={`ops-project-${p.id}`}>
                <Card className="h-full transition-colors hover:border-primary/50">
                  <CardContent className="space-y-3 p-5">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="text-lg font-semibold">{p.title}</h2>
                      <Badge variant="outline" className={OPS_PROJECT_STATUS_TONE[p.status]}>{OPS_PROJECT_STATUS_LABEL[p.status]}</Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {p.startDate || p.endDate ? `${fmtDay(p.startDate) || "?"} ~ ${fmtDay(p.endDate) || "?"}` : "기간 없음"}
                      {p.ownerName ? ` · 책임 ${p.ownerName}` : ""}
                    </p>
                    <div>
                      <div className="mb-1 flex justify-between text-xs text-muted-foreground">
                        <span>할 일 {p.counts.done}/{p.counts.total}</span>
                        <span className="tabular-nums">{pct}%</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded bg-muted">
                        <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                    <p className="text-sm">
                      {p.counts.overdue > 0 ? <span className="font-medium text-red-600 dark:text-red-400">지난 할 일 {p.counts.overdue}개 · </span> : null}
                      {p.nextDue ? <>다음 마감 {fmtDay(p.nextDue)} ({dday(p.nextDue)})</> : p.counts.total ? "남은 마감 없음" : "할 일 없음"}
                    </p>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
      {archivedCount > 0 ? (
        <button type="button" className="mt-4 text-sm text-muted-foreground underline" onClick={() => setShowArchived((v) => !v)}>
          {showArchived ? "보관한 프로젝트 숨기기" : `보관한 프로젝트 ${archivedCount}개 보기`}
        </button>
      ) : null}

      <CreateDialog open={creating} onClose={() => setCreating(false)} onCreated={(id) => setLocation(`/admin/ops-projects/${id}`)} />
    </>
  );
}

function CreateDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: number) => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ title: "", description: "", templateKey: "none", ownerId: "none", recruitmentId: "none", startDate: "", endDate: "" });
  const templates = useQuery({ queryKey: ["ops-project-templates"], queryFn: () => api<{ items: OpsProjectTemplate[] }>("/admin/ops-project-templates"), enabled: open });
  const users = useQuery({ queryKey: ["admin", "users"], queryFn: () => api<{ items: { id: number; name: string; role: string; isActive: boolean }[] }>("/admin/users"), enabled: open });
  const recs = useQuery({
    queryKey: ["admin-recruitments"],
    queryFn: () => api<{ items: { id: number; title: string; opensAt: string | null; closesAt: string | null }[] }>("/admin/recruitments"),
    enabled: open,
    retry: false, // 모집 권한이 없으면 403 — 연결 칸만 숨긴다
  });
  const tpl = templates.data?.items.find((t) => t.key === form.templateKey);
  const startLabel = tpl?.startLabel ?? "시작일";
  const endLabel = tpl?.endLabel ?? "종료일";

  const create = useMutation({
    mutationFn: () =>
      api<{ id: number; createdTasks: number }>("/admin/ops-projects", {
        method: "POST",
        body: {
          title: form.title.trim(),
          description: form.description,
          templateKey: form.templateKey === "none" ? null : form.templateKey,
          ownerId: form.ownerId === "none" ? null : Number(form.ownerId),
          recruitmentId: form.recruitmentId === "none" ? null : Number(form.recruitmentId),
          startDate: form.startDate || null,
          endDate: form.endDate || null,
        },
      }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["admin-ops-projects"] });
      qc.invalidateQueries({ queryKey: ["admin-ops-tasks"] });
      toast({ title: r.createdTasks ? `할 일 ${r.createdTasks}개와 함께 만들었습니다` : "만들었습니다" });
      setForm({ title: "", description: "", templateKey: "none", ownerId: "none", recruitmentId: "none", startDate: "", endDate: "" });
      onClose();
      onCreated(r.id);
    },
    onError: (e: any) => toast({ title: "만들지 못했습니다", description: e?.data?.error ?? e.message, variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>새 운영 프로젝트</DialogTitle>
          <DialogDescription>템플릿을 고르면 할 일이 기준일 기준 날짜로 만들어집니다. 기준일은 나중에 바꿔도 할 일 날짜가 같이 움직입니다.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="op-title">이름</Label>
            <Input id="op-title" placeholder="예: 2027 1기 모집 홍보" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label>템플릿</Label>
            <Select value={form.templateKey} onValueChange={(v) => setForm({ ...form, templateKey: v })}>
              <SelectTrigger data-testid="select-ops-template"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">없음 (빈 프로젝트)</SelectItem>
                {templates.data?.items.map((t) => <SelectItem key={t.key} value={t.key}>{t.label} · 할 일 {t.taskCount}개{t.trackerCount ? ` · 현황표 ${t.trackerCount}개` : ""}</SelectItem>)}
              </SelectContent>
            </Select>
            {tpl ? <p className="text-xs text-muted-foreground">{tpl.description}</p> : null}
          </div>
          {recs.data?.items.length ? (
            <div className="space-y-1.5">
              <Label>연결할 모집 공고 <span className="font-normal text-muted-foreground">(선택 · 날짜를 비우면 공고 기간을 씁니다)</span></Label>
              <Select value={form.recruitmentId} onValueChange={(v) => setForm({ ...form, recruitmentId: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">연결 안 함</SelectItem>
                  {recs.data.items.map((r) => <SelectItem key={r.id} value={String(r.id)}>{r.title}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="op-start">{startLabel}</Label>
              <Input id="op-start" type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="op-end">{endLabel}</Label>
              <Input id="op-end" type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>책임자 <span className="font-normal text-muted-foreground">(선택)</span></Label>
            <Select value={form.ownerId} onValueChange={(v) => setForm({ ...form, ownerId: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">정하지 않음</SelectItem>
                {users.data?.items.filter((u) => u.isActive && u.role === "admin").map((u) => <SelectItem key={u.id} value={String(u.id)}>{u.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="op-desc">설명 <span className="font-normal text-muted-foreground">(선택)</span></Label>
            <Textarea id="op-desc" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>취소</Button>
          <Button disabled={!form.title.trim() || create.isPending} onClick={() => create.mutate()} data-testid="button-create-ops-project">만들기</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
