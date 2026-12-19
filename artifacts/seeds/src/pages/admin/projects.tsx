import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { useCohortScope } from "@/lib/cohort-scope";
import { TeamStatusBoard } from "@/pages/admin/team-status";
import {
  api, PROJECT_STATUSES, PROJECT_STATUS_LABEL,
  type Project, type ProjectStatus, type Cohort, type Program,
} from "@/lib/mvp3-api";
import { formatKoreanDate } from "@/lib/admin-labels";
import { Loader2 } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { useState } from "react";
import { toast } from "@/hooks/use-toast";
import { EmptyState } from "@/components/EmptyState";

export default function AdminProjects() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    cohortId: "", programId: "", title: "", description: "",
    status: "ideation" as ProjectStatus,
  });

  const scope = useCohortScope();
  const { data, isLoading } = useQuery({
    queryKey: ["admin-projects", scope.query],
    queryFn: () => api<{ items: Project[] }>(`/admin/projects${scope.query ? `?${scope.query}` : ""}`),
    enabled: scope.ready,
  });
  const { data: cohorts } = useQuery({ queryKey: ["admin-cohorts"], queryFn: () => api<{ items: Cohort[] }>("/admin/cohorts") });
  const { data: programs } = useQuery({ queryKey: ["admin-programs"], queryFn: () => api<{ items: Program[] }>("/admin/programs") });

  const create = useMutation({
    mutationFn: () => api("/admin/projects", { method: "POST", body: {
      cohortId: Number(form.cohortId),
      programId: form.programId ? Number(form.programId) : null,
      title: form.title, description: form.description || null,
      status: form.status,
    } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin-projects"] }); setOpen(false); toast({ title: "생성됨" }); },
    onError: (e: any) => toast({ title: "실패", description: e?.data?.error ?? e.message, variant: "destructive" }),
  });

  return (
    <>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-3xl font-serif font-bold">팀</h1>
        <Button onClick={() => { setForm({ cohortId: scope.cohortId ? String(scope.cohortId) : "", programId: "", title: "", description: "", status: "ideation" }); setOpen(true); }}>+ 새 팀</Button>
      </div>
      {/* 멘토 상태체크 신호판을 위에 — 도움이 필요한 팀부터 눈에 들어오게(설계 12: 팀 상태 탭을 합침). */}
      <div className="mb-8"><TeamStatusBoard embedded /></div>
      <h2 className="mb-3 text-lg font-semibold">팀 프로젝트</h2>
      <div className="rounded-lg bg-card border border-border elev-1">
        <Table>
          <TableHeader><TableRow><TableHead>제목</TableHead><TableHead>기수</TableHead><TableHead>프로그램</TableHead><TableHead>상태</TableHead><TableHead>생성일</TableHead><TableHead></TableHead></TableRow></TableHeader>
          <TableBody>
            {isLoading ? <TableRow><TableCell colSpan={6} className="h-24 text-center"><Loader2 className="animate-spin mx-auto" /></TableCell></TableRow>
            : data?.items.length === 0 ? <TableRow><TableCell colSpan={6} className="p-0">
                <EmptyState title="프로젝트가 없습니다."
                  hint="기수를 만들고 팀을 편성하면 여기에 나타납니다." />
              </TableCell></TableRow>
            : data?.items.map((p) => (
              <TableRow key={p.id}>
                <TableCell className="font-medium">{p.title}</TableCell>
                <TableCell>{p.cohortName ?? `#${p.cohortId}`}</TableCell>
                <TableCell>{p.programName ?? "-"}</TableCell>
                <TableCell><Badge variant="outline">{PROJECT_STATUS_LABEL[p.status]}</Badge></TableCell>
                <TableCell className="text-sm">{formatKoreanDate(p.createdAt)}</TableCell>
                <TableCell><Link href={`/admin/projects/${p.id}`}><Button variant="outline" size="sm">상세</Button></Link></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>새 프로젝트</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>제목</Label>
              <Input placeholder="예: 학교 식단 알림 봇" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>설명 <span className="text-muted-foreground font-normal">(선택)</span></Label>
              <Textarea placeholder="프로젝트 한 줄 소개 또는 목표" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>기수</Label>
                <Select value={form.cohortId} onValueChange={(v) => setForm({ ...form, cohortId: v })}>
                  <SelectTrigger><SelectValue placeholder="기수 선택…" /></SelectTrigger>
                  <SelectContent>{cohorts?.items.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>프로그램 <span className="text-muted-foreground font-normal">(선택)</span></Label>
                <Select value={form.programId || "none"} onValueChange={(v) => setForm({ ...form, programId: v === "none" ? "" : v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="none">없음</SelectItem>{programs?.items.map((p) => <SelectItem key={p.id} value={String(p.id)}>{p.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>상태</Label>
              <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v as ProjectStatus })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{PROJECT_STATUSES.map((s) => <SelectItem key={s} value={s}>{PROJECT_STATUS_LABEL[s]}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>취소</Button>
            <Button disabled={!form.cohortId || !form.title || create.isPending} onClick={() => create.mutate()}>생성</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
