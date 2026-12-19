import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/mvp3-api";
import { CONTACT_KINDS, CONTACT_KIND_LABEL, PRIORITIES, PRIORITY_LABEL, PRIORITY_NONE_LABEL, priorityLabel, type Contact, type ContactKind } from "@/lib/trackers";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/EmptyState";
import { toast } from "@/hooks/use-toast";
import { ExternalLink, Loader2, Search } from "lucide-react";

/**
 * 연락처록 (설계 09 §7). 홍보처·학생회·기관·플랫폼 — 운영 프로젝트가 끝나도 남아서 다음 기수에
 * 다시 쓴다. 현황표에서 새 대상을 넣으면 여기에도 생긴다. "최근" 칸은 마지막으로 어느 프로젝트에서
 * 어디까지 갔는지(예: 협조 거절) — 다음에 연락하기 전에 본다.
 */
type Form = { kind: ContactKind; name: string; university: string; campus: string; department: string; priority: string; contactMethod: string; contactValue: string; url: string; notes: string; isActive: boolean };
const empty = (kind: ContactKind = "student_council"): Form => ({ kind, name: "", university: "", campus: "", department: "", priority: "none", contactMethod: "", contactValue: "", url: "", notes: "", isActive: true });
const errText = (e: any) => e?.data?.error ?? e?.message ?? "실패";

export default function AdminContacts() {
  const qc = useQueryClient();
  const [kind, setKind] = useState<ContactKind | "all">("all");
  const [q, setQ] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<Contact | "new" | null>(null);
  const { data, isLoading } = useQuery({ queryKey: ["admin-contacts", "all"], queryFn: () => api<{ items: Contact[] }>("/admin/contacts") });

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: 0 };
    for (const x of data?.items ?? []) if (x.isActive || showInactive) { c.all++; c[x.kind] = (c[x.kind] ?? 0) + 1; }
    return c;
  }, [data, showInactive]);
  const shown = useMemo(() => {
    const lo = q.trim().toLowerCase();
    return (data?.items ?? []).filter((c) =>
      (showInactive || c.isActive) && (kind === "all" || c.kind === kind) &&
      (!lo || [c.name, c.university, c.campus, c.department, c.contactValue, c.notes].filter(Boolean).join(" ").toLowerCase().includes(lo)),
    ).sort((a, b) =>
      // 구분은 홍보 계획 순서(플랫폼 → 커뮤니티 → … ), 그 안에서 우선순위 → 대학 → 이름.
      CONTACT_KINDS.indexOf(a.kind) - CONTACT_KINDS.indexOf(b.kind) ||
      (a.priority ?? "P9").localeCompare(b.priority ?? "P9") ||
      (a.university ?? "").localeCompare(b.university ?? "", "ko") ||
      a.name.localeCompare(b.name, "ko"),
    );
  }, [data, kind, q, showInactive]);

  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-serif font-bold">연락처록</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            홍보 플랫폼·학생회·대학 기관 등 운영에 쓰는 대상. 프로젝트가 끝나도 남아 다음에 다시 씁니다. 현황표에서 새 대상을 넣으면 여기에도 생깁니다.
          </p>
        </div>
        <Button onClick={() => setEditing("new")} data-testid="button-new-contact">+ 대상 추가</Button>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Select value={kind} onValueChange={(v) => setKind(v as ContactKind | "all")}>
          <SelectTrigger className="h-9 w-52" data-testid="filter-contact-kind"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">전체 구분 ({counts.all ?? 0})</SelectItem>
            {CONTACT_KINDS.map((k) => <SelectItem key={k} value={k}>{CONTACT_KIND_LABEL[k]} ({counts[k] ?? 0})</SelectItem>)}
          </SelectContent>
        </Select>
        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="pl-9" placeholder="이름·대학·학과·연락처 검색" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <label className="ml-auto flex items-center gap-2 text-sm text-muted-foreground">
          <Switch checked={showInactive} onCheckedChange={setShowInactive} /> 쓰지 않는 대상도 보기
        </label>
      </div>

      {isLoading ? <Loader2 className="mx-auto animate-spin" /> : shown.length === 0 ? (
        <div className="rounded-lg border bg-card"><EmptyState title="대상이 없습니다." hint="운영 프로젝트를 '신규 기수 모집 홍보' 템플릿으로 만들면 플랫폼·대학 목록이 채워집니다." /></div>
      ) : (
        <div className="relative overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted/30 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">구분</th>
                <th className="px-3 py-2 font-medium">대상</th>
                <th className="px-3 py-2 font-medium">우선</th>
                <th className="px-3 py-2 font-medium">연락</th>
                <th className="px-3 py-2 font-medium">최근</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => (
                <tr key={c.id} className={`cursor-pointer border-t hover:bg-muted/40 ${c.isActive ? "" : "text-muted-foreground"}`} onClick={() => setEditing(c)} data-testid={`contact-${c.id}`}>
                  <td className="whitespace-nowrap px-3 py-2"><Badge variant="outline">{CONTACT_KIND_LABEL[c.kind]}</Badge></td>
                  <td className="px-3 py-2">
                    <div className="font-medium">
                      {c.name}
                      {c.url ? <a href={c.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="ml-1 inline-block align-middle text-muted-foreground" aria-label={`${c.name} 홈페이지`}><ExternalLink className="h-3 w-3" /></a> : null}
                    </div>
                    <div className="text-xs text-muted-foreground">{[c.university, c.campus, c.department].filter(Boolean).filter((v) => !c.name.includes(v as string)).join(" · ")}</div>
                  </td>
                  <td className="px-3 py-2">{c.priority ? priorityLabel(c.priority) : "—"}</td>
                  <td className="px-3 py-2 text-xs">{[c.contactMethod, c.contactValue].filter(Boolean).join(" ") || <span className="text-muted-foreground">—</span>}</td>
                  <td className="px-3 py-2 text-xs">{c.lastStatus ? <>{c.lastStatus}<span className="text-muted-foreground"> · {c.lastProject}</span></> : <span className="text-muted-foreground">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ContactDialog contact={editing === "new" ? null : editing} open={!!editing} defaultKind={kind === "all" ? "student_council" : kind} onClose={() => setEditing(null)} onSaved={() => qc.invalidateQueries({ queryKey: ["admin-contacts"] })} />
    </>
  );
}

function ContactDialog({ contact, open, defaultKind, onClose, onSaved }: { contact: Contact | null; open: boolean; defaultKind: ContactKind; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Form>(empty());
  const [loadedFor, setLoadedFor] = useState<number | "new" | null>(null);
  const id = contact?.id ?? "new";
  if (open && loadedFor !== id) {
    setLoadedFor(id);
    setF(contact ? {
      kind: contact.kind, name: contact.name, university: contact.university ?? "", campus: contact.campus ?? "", department: contact.department ?? "",
      priority: contact.priority ?? "none", contactMethod: contact.contactMethod ?? "", contactValue: contact.contactValue ?? "", url: contact.url ?? "", notes: contact.notes, isActive: contact.isActive,
    } : empty(defaultKind));
  }
  if (!open && loadedFor !== null) setLoadedFor(null);
  const body = () => ({ ...f, name: f.name.trim(), priority: f.priority === "none" ? null : f.priority });
  const save = useMutation({
    mutationFn: () => contact ? api(`/admin/contacts/${contact.id}`, { method: "PATCH", body: body() }) : api("/admin/contacts", { method: "POST", body: body() }),
    onSuccess: () => { onSaved(); onClose(); toast({ title: "저장했습니다" }); },
    onError: (e) => toast({ title: "저장하지 못했습니다", description: errText(e), variant: "destructive" }),
  });
  const remove = useMutation({
    mutationFn: () => api(`/admin/contacts/${contact!.id}`, { method: "DELETE" }),
    onSuccess: () => { onSaved(); onClose(); },
    onError: (e) => toast({ title: "지우지 못했습니다", description: errText(e), variant: "destructive" }),
  });
  const input = (k: keyof Form, label: string, ph = "") => (
    <div className="space-y-1">
      <Label htmlFor={`ct-${k}`} className="text-xs">{label}</Label>
      <Input id={`ct-${k}`} placeholder={ph} value={String(f[k])} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </div>
  );
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{contact ? "대상 수정" : "대상 추가"}</DialogTitle>
          {contact?.uses ? <DialogDescription>현황표 {contact.uses}곳에서 썼습니다. 최근: {contact.lastStatus} · {contact.lastProject}</DialogDescription> : null}
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs">구분</Label>
              <Select value={f.kind} onValueChange={(v) => setF({ ...f, kind: v as ContactKind })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{CONTACT_KINDS.map((k) => <SelectItem key={k} value={k}>{CONTACT_KIND_LABEL[k]}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">우선순위</Label>
              <Select value={f.priority} onValueChange={(v) => setF({ ...f, priority: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{PRIORITY_NONE_LABEL}</SelectItem>
                  {PRIORITIES.map((p) => <SelectItem key={p} value={p}>{PRIORITY_LABEL[p]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          {input("name", "이름", "예: 컴퓨터공학과 학생회")}
          <div className="grid gap-3 sm:grid-cols-3">
            {input("university", "대학")}
            {input("campus", "캠퍼스")}
            {input("department", "단과대·학과·기관")}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {input("contactMethod", "연락 수단", "인스타 DM · 이메일 · 카카오 채널")}
            {input("contactValue", "연락처·계정")}
          </div>
          {input("url", "주소")}
          <div className="space-y-1">
            <Label htmlFor="ct-notes" className="text-xs">메모</Label>
            <Textarea id="ct-notes" rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
          </div>
          <label className="flex items-center gap-2 text-sm"><Switch checked={f.isActive} onCheckedChange={(v) => setF({ ...f, isActive: v })} /> 쓰는 대상 (끄면 목록·고르기에서 숨김)</label>
        </div>
        <DialogFooter className="gap-2">
          {contact && !contact.uses ? <Button variant="ghost" className="mr-auto text-destructive" onClick={() => { if (confirm("이 대상을 지울까요?")) remove.mutate(); }}>삭제</Button> : null}
          <Button variant="outline" onClick={onClose}>취소</Button>
          <Button disabled={!f.name.trim() || save.isPending} onClick={() => save.mutate()} data-testid="button-save-contact">저장</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
