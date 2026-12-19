import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/mvp3-api";
import { toast } from "@/hooks/use-toast";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { Check, ChevronDown, Plus, X } from "lucide-react";

/**
 * 회의 유형 · 참석자 고르기(2026-12-19 피드백).
 *  - 유형: 노션 선택 칸처럼 그 자리에서 적어 만들고 ×로 지운다. 처음엔 「일반」 하나.
 *  - 참석자: 운영진·멘토 계정에서 고르고, 계정 없는 바깥 사람은 이름을 적는다.
 */

export type MeetingCategory = { id: number; name: string };
const errText = (e: unknown) => (e instanceof ApiError ? ((e.data as { error?: string })?.error ?? e.message) : String(e));

export function useMeetingCategories() {
  return useQuery({
    queryKey: ["meeting-categories"],
    queryFn: () => api<{ items: MeetingCategory[] }>("/admin/meeting-categories"),
  });
}

export function CategorySelect({
  value,
  onChange,
  testId,
}: {
  value: number | null;
  onChange: (id: number | null) => void;
  testId?: string;
}) {
  const qc = useQueryClient();
  const cats = useMeetingCategories();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const items = cats.data?.items ?? [];
  const current = items.find((c) => c.id === value)?.name ?? "일반";
  const term = q.trim();
  const shown = items.filter((c) => !term || c.name.includes(term));
  const exact = term === "일반" || items.some((c) => c.name === term);

  const create = useMutation({
    mutationFn: (name: string) => api<MeetingCategory>("/admin/meeting-categories", { method: "POST", body: { name } }),
    onSuccess: (c) => {
      qc.invalidateQueries({ queryKey: ["meeting-categories"] });
      onChange(c.id);
      setQ("");
      setOpen(false);
    },
    onError: (e) => toast({ title: "유형을 만들지 못했습니다", description: errText(e), variant: "destructive" }),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api(`/admin/meeting-categories/${id}`, { method: "DELETE" }),
    onSuccess: (_d, id) => {
      qc.invalidateQueries({ queryKey: ["meeting-categories"] });
      qc.invalidateQueries({ queryKey: ["admin-meetings"] });
      if (value === id) onChange(null);
    },
    onError: (e) => toast({ title: "지우지 못했습니다", description: errText(e), variant: "destructive" }),
  });

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex h-9 w-full items-center justify-between rounded-md border border-input bg-background px-3 text-sm"
          data-testid={testId}
        >
          <span className="truncate">{current}</span>
          <ChevronDown className="h-4 w-4 opacity-50" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-2" align="start">
        <Input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (term && !exact) create.mutate(term);
              else if (term) {
                const hit = term === "일반" ? null : items.find((c) => c.name === term)?.id ?? null;
                onChange(hit);
                setOpen(false);
              }
            }
          }}
          placeholder="유형을 고르거나 새로 적기"
          className="h-8"
          data-testid={testId ? `${testId}-input` : undefined}
        />
        <ul className="mt-2 max-h-60 space-y-0.5 overflow-y-auto">
          {(!term || "일반".includes(term)) && (
            <li>
              <button type="button" className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted" onClick={() => { onChange(null); setOpen(false); }}>
                <Check className={`h-3.5 w-3.5 ${value === null ? "" : "invisible"}`} aria-hidden />
                일반 <span className="ml-auto text-xs text-muted-foreground">기본</span>
              </button>
            </li>
          )}
          {shown.map((c) => (
            <li key={c.id} className="group flex items-center rounded hover:bg-muted">
              <button type="button" className="flex flex-1 items-center gap-2 px-2 py-1.5 text-left text-sm" onClick={() => { onChange(c.id); setOpen(false); }}>
                <Check className={`h-3.5 w-3.5 ${value === c.id ? "" : "invisible"}`} aria-hidden />
                {c.name}
              </button>
              <button
                type="button"
                className="mr-1 rounded p-1 text-muted-foreground opacity-60 hover:bg-background hover:opacity-100"
                aria-label={`유형 '${c.name}' 지우기`}
                onClick={() => { if (confirm(`유형 '${c.name}' 을 지울까요? 이 유형을 쓰던 회의록은 '일반' 이 됩니다.`)) remove.mutate(c.id); }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
          {term && !exact ? (
            <li>
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm text-primary hover:bg-muted"
                onClick={() => create.mutate(term)}
                disabled={create.isPending}
                data-testid={testId ? `${testId}-create` : undefined}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden /> '{term}' 유형 만들기
              </button>
            </li>
          ) : null}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

type Account = { id: number; name: string; email: string; role: string; extraRoles?: string[]; isActive?: boolean };

export function useStaffAccounts() {
  return useQuery({
    queryKey: ["admin-users-all"],
    queryFn: () => api<{ items: Account[] }>("/admin/users"),
    select: (d) => ({
      items: d.items.filter(
        (u) => u.isActive !== false && [u.role, ...(u.extraRoles ?? [])].some((r) => r === "admin" || r === "mentor"),
      ),
    }),
  });
}

export function ParticipantsPicker({
  userIds,
  externals,
  onChange,
  testId,
}: {
  userIds: number[];
  externals: string[];
  onChange: (v: { userIds: number[]; externals: string[] }) => void;
  testId?: string;
}) {
  const accounts = useStaffAccounts();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const all = accounts.data?.items ?? [];
  const byId = useMemo(() => new Map(all.map((u) => [u.id, u])), [all]);
  const term = q.trim();
  const shown = all.filter((u) => !userIds.includes(u.id) && (!term || u.name.includes(term) || u.email.includes(term)));
  const addExternal = () => {
    if (!term || externals.includes(term)) return;
    onChange({ userIds, externals: [...externals, term] });
    setQ("");
  };

  return (
    <div className="space-y-2" data-testid={testId}>
      <div className="flex flex-wrap gap-1.5">
        {userIds.map((id) => (
          <span key={`u${id}`} className="inline-flex items-center gap-1 rounded-full border bg-muted/50 px-2.5 py-0.5 text-sm">
            {byId.get(id)?.name ?? `#${id}`}
            <button type="button" aria-label="빼기" className="text-muted-foreground hover:text-foreground" onClick={() => onChange({ userIds: userIds.filter((x) => x !== id), externals })}>
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        {externals.map((n) => (
          <span key={`e${n}`} className="inline-flex items-center gap-1 rounded-full border border-dashed px-2.5 py-0.5 text-sm" title="계정 없는 바깥 참석자">
            {n}
            <button type="button" aria-label="빼기" className="text-muted-foreground hover:text-foreground" onClick={() => onChange({ userIds, externals: externals.filter((x) => x !== n) })}>
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button type="button" className="inline-flex items-center gap-1 rounded-full border border-primary/50 px-2.5 py-0.5 text-sm text-primary hover:bg-primary/5" data-testid={testId ? `${testId}-add` : undefined}>
              <Plus className="h-3 w-3" aria-hidden /> 참석자
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-72 p-2" align="start">
            <Input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (shown.length === 1) { onChange({ userIds: [...userIds, shown[0].id], externals }); setQ(""); }
                  else addExternal();
                }
              }}
              placeholder="이름·이메일로 찾기"
              className="h-8"
            />
            <ul className="mt-2 max-h-60 space-y-0.5 overflow-y-auto">
              {shown.slice(0, 30).map((u) => (
                <li key={u.id}>
                  <button
                    type="button"
                    className="flex w-full items-baseline gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted"
                    onClick={() => { onChange({ userIds: [...userIds, u.id], externals }); setQ(""); }}
                  >
                    {u.name}
                    <span className="truncate text-xs text-muted-foreground">{u.role === "mentor" ? "멘토" : "운영진"} · {u.email}</span>
                  </button>
                </li>
              ))}
              {term ? (
                <li>
                  <button type="button" className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm text-primary hover:bg-muted" onClick={addExternal}>
                    <Plus className="h-3.5 w-3.5" aria-hidden /> 계정 없는 사람으로 '{term}' 넣기
                  </button>
                </li>
              ) : null}
            </ul>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
}
