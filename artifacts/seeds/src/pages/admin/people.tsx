import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAdminMe } from "@workspace/api-client-react";
import { Link } from "wouter";
import { api, ApiError, type PeopleKind, type PeopleProfile } from "@/lib/mvp3-api";
import { OPS_ROLE_LABELS, hasOpsRole, type OpsRoleCode } from "@/lib/admin-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { toast } from "@/hooks/use-toast";
import { EmptyState } from "@/components/EmptyState";
import { Loader2, Search } from "lucide-react";

/**
 * 사람 — 운영진·멘토·학생 계정과 공개 프로필을 한 곳에서 다룬다.
 *
 * 전에는 네 화면에 흩어져 있었다: 사용자(계정·권한), 사람들 프로필(공개 사이트),
 * 역할 & 권한(설명만), 평가 담당자(멘토 계정 + 배정 수). 한 사람의 일을 하려면 화면을
 * 오가야 했고, "역할 & 권한" 은 저장하는 것이 없었다(2026-12-05 사용자 지적).
 * 이제 목록에서 사람을 누르면 계정·권한·공개 프로필·평가를 한 패널에서 고친다.
 *
 * 서버 경로는 그대로다(/admin/users · /admin/people · create-account · activation-token).
 * 계정·권한을 바꾸는 것은 서버가 '시스템/데이터' 권한으로 막으므로 화면도 같은 기준으로 감춘다.
 */

type AdminUser = {
  id: number;
  name: string;
  email: string;
  role: "admin" | "mentor" | "student";
  extraRoles: string[];
  opsRoles: string[];
  isActive: boolean;
  assignedCount: number;
  completedCount: number;
};

type Person = { key: string; user: AdminUser | null; profile: PeopleProfile | null };
type Filter = "all" | "admin" | "mentor" | "student" | "profile_only";

const OPS_ROLE_ORDER: OpsRoleCode[] = ["program_lead", "ops", "recruiting", "finance", "growth", "community", "system"];
/** 각 권한이 여는 메뉴. 예전 "역할 & 권한" 화면의 설명을 체크박스 옆으로 옮겼다. */
const OPS_ROLE_HINT: Record<OpsRoleCode, string> = {
  program_lead: "전체 접근. 다른 모든 권한을 포함합니다.",
  ops: "회의 · 작업 · 행사 · 운영 문서",
  recruiting: "모집 공고 · 지원서 · 평가 배정 · 면접 · 합격 결정",
  finance: "재정 · 정산 · 증빙",
  growth: "프로젝트 · 활동기록 · 피드백",
  community: "공지 · 사람 디렉터리 · 사이트 콘텐츠",
  system: "계정 만들기 · 권한 바꾸기 · 감사 로그",
};
const ROLE_LABEL: Record<string, string> = { admin: "운영진", mentor: "멘토", student: "학생" };
const KIND_FOR_ROLE: Record<string, PeopleKind> = { admin: "staff", mentor: "mentor", student: "member" };
const errText = (e: unknown) => (e instanceof ApiError && (e.data as any)?.error ? String((e.data as any).error) : (e as Error)?.message ?? "실패");

export default function AdminPeople() {
  const { data: me } = useAdminMe();
  const canAccount = hasOpsRole(me?.opsRoles, "system");
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const users = useQuery({ queryKey: ["admin", "users"], queryFn: () => api<{ items: AdminUser[] }>("/admin/users") });
  const profiles = useQuery({ queryKey: ["admin-people"], queryFn: () => api<{ items: PeopleProfile[] }>("/admin/people") });

  const people = useMemo<Person[]>(() => {
    const ps = profiles.data?.items ?? [];
    const byUser = new Map(ps.filter((p) => p.userId).map((p) => [p.userId!, p]));
    const withAccount = (users.data?.items ?? []).map((u) => ({ key: `u${u.id}`, user: u, profile: byUser.get(u.id) ?? null }));
    const linked = new Set(withAccount.map((x) => x.user.id));
    const profileOnly = ps.filter((p) => !p.userId || !linked.has(p.userId)).map((p) => ({ key: `p${p.id}`, user: null, profile: p }));
    return [...withAccount, ...profileOnly];
  }, [users.data, profiles.data]);

  const counts = useMemo(() => {
    const c = { all: people.length, admin: 0, mentor: 0, student: 0, profile_only: 0 };
    for (const p of people) {
      if (!p.user) c.profile_only++;
      else c[p.user.role]++;
    }
    return c;
  }, [people]);

  const shown = useMemo(() => {
    const lo = q.trim().toLowerCase();
    return people.filter((p) => {
      if (filter === "profile_only" ? p.user : filter !== "all" && p.user?.role !== filter) return false;
      if (!lo) return true;
      const name = (p.user?.name ?? p.profile?.name ?? "").toLowerCase();
      return name.includes(lo) || (p.user?.email ?? "").toLowerCase().includes(lo) || (p.profile?.affiliation ?? "").toLowerCase().includes(lo);
    });
  }, [people, filter, q]);

  const selected = people.find((p) => p.key === selectedKey) ?? null;
  const loading = users.isLoading || profiles.isLoading;

  const FILTERS: [Filter, string][] = [
    ["all", "전체"], ["admin", "운영진"], ["mentor", "멘토"], ["student", "학생"], ["profile_only", "계정 없는 프로필"],
  ];

  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-serif font-bold">사람</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            계정·운영진 권한·공개 프로필·평가 배정을 여기서 함께 관리합니다. 사람을 누르면 오른쪽에서 고칩니다.
            학생 계정은 모집 공고 → 합격 → 학생 전환으로 만들어집니다.
          </p>
        </div>
        <Button onClick={() => setAdding(true)} data-testid="button-add-person">+ 사람 추가</Button>
      </div>

      {hasOpsRole(me?.opsRoles, "program_lead") ? <AccountRequests /> : null}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-md border bg-card p-1" role="tablist">
          {FILTERS.map(([k, label]) => (
            <button
              key={k}
              role="tab"
              aria-selected={filter === k}
              onClick={() => setFilter(k)}
              className={`rounded px-3 py-1.5 text-sm ${filter === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}
              data-testid={`filter-${k}`}
            >
              {label} <span className="tabular-nums opacity-70">{counts[k]}</span>
            </button>
          ))}
        </div>
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="pl-9" placeholder="이름·이메일·소속 검색" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {loading ? (
        <Loader2 className="mx-auto animate-spin" />
      ) : shown.length === 0 ? (
        <div className="rounded-lg border bg-card"><EmptyState title="조건에 맞는 사람이 없습니다." /></div>
      ) : (
        <div className="relative overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted/30 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">이름</th>
                <th className="px-3 py-2 font-medium">구분</th>
                <th className="px-3 py-2 font-medium">운영진 권한</th>
                <th className="px-3 py-2 font-medium">평가 배정·완료</th>
                <th className="px-3 py-2 font-medium">공개 프로필</th>
                <th className="px-3 py-2 font-medium">상태</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => {
                const u = p.user;
                const name = u?.name ?? p.profile?.name ?? "";
                return (
                  <tr
                    key={p.key}
                    className="cursor-pointer border-t hover:bg-muted/40"
                    onClick={() => setSelectedKey(p.key)}
                    data-testid={`person-row-${p.key}`}
                  >
                    <td className="px-3 py-2.5">
                      <button type="button" className="text-left font-medium underline-offset-4 hover:underline" onClick={(e) => { e.stopPropagation(); setSelectedKey(p.key); }}>
                        {name}
                      </button>
                      <div className="text-xs text-muted-foreground">{u?.email ?? p.profile?.affiliation ?? ""}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      {u ? <Badge variant="outline">{ROLE_LABEL[u.role]}</Badge> : <span className="text-muted-foreground">프로필만</span>}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {(u?.opsRoles ?? []).map((r) => <Badge key={r} variant="secondary">{OPS_ROLE_LABELS[r as OpsRoleCode] ?? r}</Badge>)}
                        {u?.role === "admin" && !u.opsRoles.length ? <span className="text-xs text-muted-foreground">없음</span> : null}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 tabular-nums">{u && u.role !== "student" ? `${u.assignedCount} · ${u.completedCount}` : "—"}</td>
                    <td className="px-3 py-2.5">{p.profile ? (p.profile.isPublic ? "공개" : "비공개") : <span className="text-muted-foreground">없음</span>}</td>
                    <td className="px-3 py-2.5">
                      {!u ? <span className="text-muted-foreground">계정 없음</span> : u.isActive ? "활성" : <span className="text-muted-foreground">비활성</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <PersonSheet person={selected} canAccount={canAccount} onClose={() => setSelectedKey(null)} />
      <AddPersonDialog open={adding} canAccount={canAccount} onClose={() => setAdding(false)} />
    </>
  );
}

/* ───────────────────────── 한 사람 패널 ───────────────────────── */

function PersonSheet({ person, canAccount, onClose }: { person: Person | null; canAccount: boolean; onClose: () => void }) {
  const u = person?.user ?? null;
  const name = u?.name ?? person?.profile?.name ?? "";
  return (
    <Sheet open={!!person} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl" data-testid="person-sheet">
        {person ? (
          <>
            <SheetHeader>
              <SheetTitle>{name}</SheetTitle>
              <SheetDescription>
                {u ? `${ROLE_LABEL[u.role]} · ${u.email}` : "로그인 계정이 없는 공개 프로필"}
              </SheetDescription>
            </SheetHeader>
            <div className="mt-6 space-y-8">
              <AccountSection person={person} canAccount={canAccount} />
              {u?.role === "admin" ? <OpsRolesSection user={u} canAccount={canAccount} /> : null}
              <ProfileSection person={person} />
              {u && u.role !== "student" ? (
                <Section title="평가">
                  <p className="text-sm">배정 <strong className="tabular-nums">{u.assignedCount}</strong>건 · 완료 <strong className="tabular-nums">{u.completedCount}</strong>건</p>
                  <p className="text-sm text-muted-foreground">
                    활성 운영진·멘토는 누구나 평가자로 배정할 수 있습니다. 배정은 <Link href="/admin/applications" className="underline">지원서</Link> 상세에서 합니다.
                  </p>
                </Section>
              ) : null}
              {u?.role === "student" ? (
                <Section title="학생 활동">
                  <p className="text-sm text-muted-foreground">기수·출석·과제·리포트는 <Link href="/admin/students" className="underline">학생 관리</Link>에서 봅니다.</p>
                </Section>
              ) : null}
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="border-b pb-1.5 text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function ActivationLink({ path, onClose }: { path: string | null; onClose: () => void }) {
  const url = path ? `${window.location.origin}${path}` : "";
  return (
    <Dialog open={!!path} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>로그인 링크가 만들어졌습니다</DialogTitle>
          <DialogDescription>
            이 링크를 본인에게 전달하세요. 링크를 열면 본인이 비밀번호를 정하고 로그인합니다. 메일은 자동으로 가지 않습니다.
          </DialogDescription>
        </DialogHeader>
        <Input readOnly value={url} onFocus={(e) => e.currentTarget.select()} data-testid="activation-link" />
        <DialogFooter>
          <Button variant="outline" onClick={() => { void navigator.clipboard?.writeText(url); toast({ title: "복사했습니다" }); }}>복사</Button>
          <Button onClick={onClose}>닫기</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AccountSection({ person, canAccount }: { person: Person; canAccount: boolean }) {
  const qc = useQueryClient();
  const u = person.user;
  const [link, setLink] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  // 계정 이름 — 로그인 계정에 붙는 이름(운영진 화면·평가·감사 로그에 보이는 이름). 공개 프로필 이름과는 따로다.
  const [accountName, setAccountName] = useState(u?.name ?? "");
  useEffect(() => setAccountName(u?.name ?? ""), [u?.id, u?.name]);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["admin", "users"] }); qc.invalidateQueries({ queryKey: ["admin-people"] }); };

  const setActive = useMutation({
    mutationFn: (isActive: boolean) => api(`/admin/users/${u!.id}`, { method: "PATCH", body: { isActive } }),
    onSuccess: (_d, v) => { refresh(); toast({ title: v ? "활성화했습니다" : "비활성화했습니다" }); },
    onError: (e) => toast({ title: "실패", description: errText(e), variant: "destructive" }),
  });
  const rename = useMutation({
    mutationFn: (name: string) => api(`/admin/users/${u!.id}`, { method: "PATCH", body: { name } }),
    onSuccess: () => { refresh(); toast({ title: "이름을 바꿨습니다" }); },
    onError: (e) => toast({ title: "이름을 바꾸지 못했습니다", description: errText(e), variant: "destructive" }),
  });
  const nameDirty = !!u && accountName.trim() !== "" && accountName.trim() !== u.name;
  const resetLink = useMutation({
    mutationFn: () => api<{ activationPath: string }>(`/admin/users/${u!.id}/activation-token`, { method: "POST" }),
    onSuccess: (r) => setLink(r.activationPath),
    onError: (e) => toast({ title: "실패", description: errText(e), variant: "destructive" }),
  });
  const createAccount = useMutation({
    mutationFn: () => api<{ activationPath: string }>(`/admin/people/${person.profile!.id}/create-account`, { method: "POST", body: { email: email.trim() } }),
    onSuccess: (r) => { refresh(); setEmail(""); setLink(r.activationPath); },
    onError: (e) => toast({ title: "계정 만들기 실패", description: errText(e), variant: "destructive" }),
  });

  return (
    <Section title="계정">
      {u ? (
        <>
          {canAccount ? (
            <div className="space-y-1">
              <Label htmlFor="account-name" className="text-xs">이름</Label>
              <div className="flex gap-2">
                <Input
                  id="account-name"
                  value={accountName}
                  maxLength={100}
                  onChange={(e) => setAccountName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && nameDirty) rename.mutate(accountName.trim()); }}
                  data-testid="input-account-name"
                />
                <Button size="sm" variant="outline" disabled={!nameDirty || rename.isPending} onClick={() => rename.mutate(accountName.trim())} data-testid="button-save-account-name">
                  이름 저장
                </Button>
              </div>
              {person.profile ? (
                <p className="text-xs text-muted-foreground">공개 사이트에 보이는 이름은 아래 '공개 프로필'에서 따로 바꿉니다.</p>
              ) : null}
            </div>
          ) : null}
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium">로그인 허용</div>
              <div className="text-xs text-muted-foreground">끄면 로그인할 수 없습니다. 기록은 남습니다.</div>
            </div>
            <Switch checked={u.isActive} disabled={!canAccount || setActive.isPending} onCheckedChange={(v) => setActive.mutate(v)} aria-label="로그인 허용" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" disabled={resetLink.isPending} onClick={() => resetLink.mutate()} data-testid="button-reset-link">
              비밀번호 재설정 링크 만들기
            </Button>
            <span className="text-xs text-muted-foreground">비밀번호를 잊었을 때 — 링크로 본인이 새로 정합니다.</span>
          </div>
        </>
      ) : person.profile ? (
        canAccount ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">로그인 계정이 없어 프로젝트 배정·평가·로그인을 할 수 없습니다. 이메일을 넣으면 계정을 만들고 로그인 링크를 줍니다.</p>
            <div className="flex gap-2">
              <Input type="email" placeholder="이메일" value={email} onChange={(e) => setEmail(e.target.value)} />
              <Button disabled={!email.trim() || createAccount.isPending} onClick={() => createAccount.mutate()} data-testid="button-create-account">계정 만들기</Button>
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">로그인 계정이 없습니다. 계정은 '시스템/데이터' 권한이 있는 운영진이 만듭니다.</p>
        )
      ) : null}
      {!canAccount && u ? <p className="text-xs text-muted-foreground">계정 상태와 권한은 '시스템/데이터' 권한이 있어야 바꿀 수 있습니다.</p> : null}
      <ActivationLink path={link} onClose={() => setLink(null)} />
    </Section>
  );
}

function OpsRolesSection({ user, canAccount }: { user: AdminUser; canAccount: boolean }) {
  const qc = useQueryClient();
  const [selected, setSelected] = useState<string[]>(user.opsRoles);
  useEffect(() => setSelected(user.opsRoles), [user]);
  const dirty = [...selected].sort().join() !== [...user.opsRoles].sort().join();
  const save = useMutation({
    mutationFn: () => api(`/admin/users/${user.id}`, { method: "PATCH", body: { opsRoles: selected } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin", "users"] }); toast({ title: "권한을 저장했습니다" }); },
    // 409 = 마지막 총괄을 빼려 함. 서버 문구를 그대로 보인다.
    onError: (e) => toast({ title: "저장하지 못했습니다", description: errText(e), variant: "destructive" }),
  });
  return (
    <Section title="운영진 권한">
      <div className="space-y-1.5">
        {OPS_ROLE_ORDER.map((code) => (
          <label key={code} className="flex cursor-pointer items-start gap-3 rounded border p-2.5 hover:bg-muted/40">
            <Checkbox
              checked={selected.includes(code)}
              disabled={!canAccount}
              onCheckedChange={() => setSelected((s) => (s.includes(code) ? s.filter((c) => c !== code) : [...s, code]))}
              className="mt-0.5"
              data-testid={`ops-role-${code}`}
            />
            <span>
              <span className="block text-sm font-medium">{OPS_ROLE_LABELS[code]}</span>
              <span className="block text-xs text-muted-foreground">{OPS_ROLE_HINT[code]}</span>
            </span>
          </label>
        ))}
      </div>
      {canAccount ? (
        <Button size="sm" disabled={!dirty || save.isPending} onClick={() => save.mutate()} data-testid="button-save-ops-roles">권한 저장</Button>
      ) : null}
    </Section>
  );
}

type ProfileForm = { name: string; roleTitle: string; affiliation: string; bio: string; photoUrl: string; phone: string; tags: string; displayOrder: number; isPublic: boolean };
const toForm = (p: PeopleProfile | null, fallbackName: string): ProfileForm => ({
  name: p?.name ?? fallbackName,
  roleTitle: p?.roleTitle ?? "",
  affiliation: p?.affiliation ?? "",
  bio: p?.bio ?? "",
  photoUrl: p?.photoUrl ?? "",
  phone: p?.phone ?? "",
  tags: (p?.tags ?? []).join(", "),
  displayOrder: p?.displayOrder ?? 0,
  isPublic: p?.isPublic ?? false,
});

function ProfileSection({ person }: { person: Person }) {
  const qc = useQueryClient();
  const p = person.profile;
  const u = person.user;
  const [form, setForm] = useState<ProfileForm>(toForm(p, u?.name ?? ""));
  const [creating, setCreating] = useState(false);
  useEffect(() => { setForm(toForm(person.profile, person.user?.name ?? "")); setCreating(false); }, [person.key, person.profile, person.user]);

  const body = () => ({
    name: form.name.trim(),
    roleTitle: form.roleTitle.trim() || null,
    affiliation: form.affiliation.trim() || null,
    bio: form.bio.trim() || null,
    photoUrl: form.photoUrl.trim() || null,
    phone: form.phone.trim() || null,
    tags: form.tags.split(",").map((s) => s.trim()).filter(Boolean),
    displayOrder: Number.isFinite(form.displayOrder) ? form.displayOrder : 0,
    isPublic: form.isPublic,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin-people"] });
  const save = useMutation({
    mutationFn: () =>
      p
        ? api(`/admin/people/${p.id}`, { method: "PATCH", body: body() })
        : api(`/admin/people`, { method: "POST", body: { ...body(), kind: KIND_FOR_ROLE[u!.role], userId: u!.id } }),
    onSuccess: () => { refresh(); toast({ title: "프로필을 저장했습니다" }); },
    onError: (e) => toast({ title: "실패", description: errText(e), variant: "destructive" }),
  });
  const remove = useMutation({
    mutationFn: () => api(`/admin/people/${p!.id}`, { method: "DELETE" }),
    onSuccess: () => { refresh(); toast({ title: "프로필을 지웠습니다" }); },
    onError: (e) => toast({ title: "실패", description: errText(e), variant: "destructive" }),
  });

  if (!p && !creating) {
    return (
      <Section title="공개 프로필">
        <p className="text-sm text-muted-foreground">공개 사이트 '사람들' 에 보일 프로필이 없습니다.</p>
        {u ? <Button size="sm" variant="outline" onClick={() => setCreating(true)} data-testid="button-create-profile">공개 프로필 만들기</Button> : null}
      </Section>
    );
  }
  const field = (k: keyof ProfileForm, label: string, opts: { area?: boolean; placeholder?: string } = {}) => (
    <div className="space-y-1">
      <Label htmlFor={`pf-${k}`} className="text-xs">{label}</Label>
      {opts.area ? (
        <Textarea id={`pf-${k}`} rows={4} value={String(form[k])} placeholder={opts.placeholder} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
      ) : (
        <Input id={`pf-${k}`} value={String(form[k])} placeholder={opts.placeholder} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
      )}
    </div>
  );
  return (
    <Section title="공개 프로필">
      <div className="flex items-center justify-between gap-3 rounded border p-2.5">
        <div>
          <div className="text-sm font-medium">공개 사이트에 보이기</div>
          <div className="text-xs text-muted-foreground">끄면 운영진 화면에만 남습니다.</div>
        </div>
        <Switch checked={form.isPublic} onCheckedChange={(v) => setForm({ ...form, isPublic: v })} aria-label="공개 사이트에 보이기" data-testid="switch-profile-public" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {field("name", "이름")}
        {field("roleTitle", "직함", { placeholder: "예: 백엔드 멘토" })}
        {field("affiliation", "소속", { placeholder: "예: OO컴퍼니" })}
        {field("phone", "연락처 (회원에게만 보임)")}
      </div>
      {field("bio", "소개", { area: true })}
      <div className="grid gap-3 sm:grid-cols-[1fr_6rem]">
        {field("tags", "태그 (쉼표로 구분)")}
        <div className="space-y-1">
          <Label htmlFor="pf-order" className="text-xs">표시 순서</Label>
          <Input id="pf-order" type="number" value={form.displayOrder} onChange={(e) => setForm({ ...form, displayOrder: Number(e.target.value) })} />
        </div>
      </div>
      {field("photoUrl", "사진 주소 (선택)")}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={!form.name.trim() || save.isPending} onClick={() => save.mutate()} data-testid="button-save-profile">프로필 저장</Button>
        {p ? (
          <Button size="sm" variant="ghost" disabled={remove.isPending} onClick={() => { if (confirm("공개 프로필을 지울까요? 계정은 그대로 남습니다.")) remove.mutate(); }}>
            프로필 삭제
          </Button>
        ) : null}
      </div>
    </Section>
  );
}

/* ───────────────────────── 사람 추가 ───────────────────────── */

function AddPersonDialog({ open, canAccount, onClose }: { open: boolean; canAccount: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [kind, setKind] = useState<"admin" | "mentor">("mentor");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [withAccount, setWithAccount] = useState(canAccount);
  const [ops, setOps] = useState<string[]>([]);
  const [isPublic, setIsPublic] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  useEffect(() => { if (open) { setKind("mentor"); setName(""); setEmail(""); setWithAccount(canAccount); setOps([]); setIsPublic(false); } }, [open, canAccount]);

  const add = useMutation({
    mutationFn: async () => {
      // 프로필을 먼저 만들고 거기서 계정을 만든다 — 기존 "프로필 → 계정 만들기" 길과 같다.
      const profile = await api<PeopleProfile>(`/admin/people`, {
        method: "POST",
        body: { kind: kind === "admin" ? "staff" : "mentor", name: name.trim(), isPublic, tags: [], displayOrder: 0 },
      });
      if (!withAccount) return null;
      const acct = await api<{ activationPath: string; userId?: number }>(`/admin/people/${profile.id}/create-account`, {
        method: "POST",
        body: { email: email.trim(), role: kind },
      });
      if (kind === "admin" && ops.length && acct.userId) {
        await api(`/admin/users/${acct.userId}`, { method: "PATCH", body: { opsRoles: ops } });
      }
      return acct.activationPath;
    },
    onSuccess: (path) => {
      qc.invalidateQueries({ queryKey: ["admin", "users"] });
      qc.invalidateQueries({ queryKey: ["admin-people"] });
      onClose();
      if (path) setLink(path); else toast({ title: "프로필을 추가했습니다" });
    },
    onError: (e) => toast({ title: "추가하지 못했습니다", description: errText(e), variant: "destructive" }),
  });

  const valid = name.trim() && (!withAccount || /.+@.+\..+/.test(email.trim()));
  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>사람 추가</DialogTitle>
            <DialogDescription>운영진·멘토를 추가합니다. 학생은 모집 공고 → 합격 → 학생 전환으로 추가됩니다.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>구분</Label>
                <Select value={kind} onValueChange={(v) => setKind(v as "admin" | "mentor")}>
                  <SelectTrigger data-testid="add-person-kind"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="mentor">멘토</SelectItem>
                    <SelectItem value="admin">운영진</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="add-name">이름</Label>
                <Input id="add-name" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <Checkbox checked={withAccount} disabled={!canAccount} onCheckedChange={(v) => setWithAccount(!!v)} className="mt-0.5" />
              <span>
                로그인 계정도 만들기
                <span className="block text-xs text-muted-foreground">
                  {canAccount ? "끄면 공개 프로필만 만듭니다(예: 아직 합류 전인 멘토)." : "계정은 '시스템/데이터' 권한이 있어야 만들 수 있어 공개 프로필만 만듭니다."}
                </span>
              </span>
            </label>
            {withAccount ? (
              <div className="space-y-1.5">
                <Label htmlFor="add-email">이메일</Label>
                <Input id="add-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                <p className="text-xs text-muted-foreground">비밀번호는 본인이 로그인 링크로 정합니다.</p>
              </div>
            ) : null}
            {withAccount && kind === "admin" ? (
              <div className="space-y-1.5">
                <Label>운영진 권한</Label>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {OPS_ROLE_ORDER.map((code) => (
                    <label key={code} className="flex items-center gap-2 text-sm" title={OPS_ROLE_HINT[code]}>
                      <Checkbox checked={ops.includes(code)} onCheckedChange={() => setOps((s) => (s.includes(code) ? s.filter((c) => c !== code) : [...s, code]))} />
                      {OPS_ROLE_LABELS[code]}
                    </label>
                  ))}
                </div>
              </div>
            ) : null}
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={isPublic} onCheckedChange={(v) => setIsPublic(!!v)} />
              공개 사이트 '사람들' 에 바로 보이기
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>취소</Button>
            <Button disabled={!valid || add.isPending} onClick={() => add.mutate()} data-testid="button-add-person-save">추가</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ActivationLink path={link} onClose={() => setLink(null)} />
    </>
  );
}


/* ───────────────────────── 가입 신청 (설계 10 §5, 총괄만) ───────────────────────── */

type AccountRequest = {
  id: number;
  kind: "admin" | "mentor";
  name: string;
  email: string;
  phone: string | null;
  affiliation: string | null;
  roleTitle: string | null;
  bio: string | null;
  createdAt: string;
};
type RequestsResp = { items: AccountRequest[]; linkableMentorProfiles: { id: number; name: string; affiliation: string | null }[] };

function AccountRequests() {
  const qc = useQueryClient();
  const reqs = useQuery({
    queryKey: ["admin-account-requests"],
    queryFn: () => api<RequestsResp>("/admin/account-requests?status=pending"),
    retry: false,
  });
  const items = reqs.data?.items ?? [];
  if (!items.length) return null;
  return (
    <section className="mb-6 rounded-lg border border-primary/40 bg-primary/5 p-4" data-testid="account-requests">
      <h2 className="font-semibold">가입 신청 {items.length}건</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        본인이 /join 에서 신청했습니다. 수락하면 신청 때 정한 비밀번호로 바로 로그인할 수 있고, 결과는 메일로 갑니다.
      </p>
      <ul className="mt-3 space-y-3">
        {items.map((r) => (
          <AccountRequestCard
            key={r.id}
            r={r}
            profiles={reqs.data?.linkableMentorProfiles ?? []}
            onDone={() => {
              qc.invalidateQueries({ queryKey: ["admin-account-requests"] });
              qc.invalidateQueries({ queryKey: ["admin-nav-account-requests"] });
              qc.invalidateQueries({ queryKey: ["admin", "users"] });
              qc.invalidateQueries({ queryKey: ["admin-people"] });
            }}
          />
        ))}
      </ul>
    </section>
  );
}

function AccountRequestCard({ r, profiles, onDone }: { r: AccountRequest; profiles: RequestsResp["linkableMentorProfiles"]; onDone: () => void }) {
  const [roles, setRoles] = useState<OpsRoleCode[]>(["ops"]);
  const [profileId, setProfileId] = useState<string>("new");
  const approve = useMutation({
    mutationFn: () =>
      api(`/admin/account-requests/${r.id}/approve`, {
        method: "POST",
        body: r.kind === "admin" ? { opsRoles: roles } : { profileId: profileId === "new" ? null : Number(profileId) },
      }),
    onSuccess: () => { toast({ title: `${r.name} 님을 수락했습니다`, description: "수락 메일을 보냈습니다." }); onDone(); },
    onError: (e) => toast({ title: "수락하지 못했습니다", description: errText(e), variant: "destructive" }),
  });
  const reject = useMutation({
    mutationFn: (reason: string) => api(`/admin/account-requests/${r.id}/reject`, { method: "POST", body: reason ? { reason } : {} }),
    onSuccess: () => { toast({ title: `${r.name} 님의 신청을 거절했습니다` }); onDone(); },
    onError: (e) => toast({ title: "거절하지 못했습니다", description: errText(e), variant: "destructive" }),
  });
  return (
    <li className="rounded-md border bg-card p-3" data-testid={`account-request-${r.id}`}>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <Badge variant="outline">{r.kind === "admin" ? "운영진" : "멘토"}</Badge>
        <span className="font-medium">{r.name}</span>
        <span className="text-sm text-muted-foreground">{r.email}{r.phone ? ` · ${r.phone}` : ""}</span>
        <span className="ml-auto text-xs text-muted-foreground">{new Date(r.createdAt).toLocaleDateString("ko-KR")}</span>
      </div>
      {r.affiliation || r.roleTitle ? <p className="mt-1 text-sm">{[r.affiliation, r.roleTitle].filter(Boolean).join(" · ")}</p> : null}
      {r.bio ? <p className="mt-1 line-clamp-3 whitespace-pre-line text-sm text-muted-foreground">{r.bio}</p> : null}
      <div className="mt-3 flex flex-wrap items-end gap-2">
        {r.kind === "admin" ? (
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {OPS_ROLE_ORDER.map((c) => (
              <label key={c} className="flex items-center gap-1.5 text-xs">
                <Checkbox checked={roles.includes(c)} onCheckedChange={() => setRoles((x) => (x.includes(c) ? x.filter((y) => y !== c) : [...x, c]))} />
                {OPS_ROLE_LABELS[c]}
              </label>
            ))}
          </div>
        ) : (
          <div className="w-64">
            <Select value={profileId} onValueChange={setProfileId}>
              <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="new">새 멘토 프로필 만들기(신청 내용으로)</SelectItem>
                {profiles.map((p) => (
                  <SelectItem key={p.id} value={String(p.id)}>기존 프로필에 잇기: {p.name}{p.affiliation ? ` (${p.affiliation})` : ""}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <div className="ml-auto flex gap-2">
          <Button size="sm" variant="ghost" disabled={reject.isPending} onClick={() => {
            const reason = prompt("거절 사유(선택 — 메일에 들어갑니다)") ;
            if (reason !== null) reject.mutate(reason.trim());
          }}>거절</Button>
          <Button size="sm" disabled={approve.isPending || (r.kind === "admin" && roles.length === 0)} onClick={() => approve.mutate()} data-testid={`approve-${r.id}`}>수락</Button>
        </div>
      </div>
    </li>
  );
}
