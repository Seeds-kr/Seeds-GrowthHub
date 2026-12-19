import { useSyncExternalStore } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { api, type Cohort } from "@/lib/mvp3-api";
import { COHORT_STATUS_LABEL } from "@/lib/admin-labels";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Settings2 } from "lucide-react";

/**
 * 「기수」 묶음의 기수 고르기(설계 12). 모든 탭이 같은 기수를 따른다.
 *
 * 고른 값은 이 브라우저에 남긴다("all" = 전체 기수). 처음에는 진행 중인 기수 → 없으면 가장 최근 기수.
 * 남긴 기수가 지워졌으면 처음 규칙으로 돌아간다.
 */
const KEY = "seeds-admin-cohort";
const listeners = new Set<() => void>();
function read(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
function write(v: string) {
  try {
    localStorage.setItem(KEY, v);
  } catch {
    /* 저장이 막혀도 이번 화면에서는 바뀐 값으로 보인다 */
  }
  memo = v;
  listeners.forEach((l) => l());
}
let memo: string | null = read();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useCohorts() {
  return useQuery({ queryKey: ["admin-cohorts"], queryFn: () => api<{ items: Cohort[] }>("/admin/cohorts") });
}

export type CohortScope = {
  /** 고른 기수 id. 전체 기수면 null. */
  cohortId: number | null;
  cohort: Cohort | null;
  cohorts: Cohort[];
  ready: boolean;
  setCohort: (v: number | "all") => void;
  /** API 거르기 쿼리 문자열(앞에 ? 없음). 전체면 빈 문자열. */
  query: string;
};

function pickDefault(items: Cohort[]): Cohort | null {
  return (
    items.find((c) => c.status === "active") ??
    [...items].sort((a, b) => (b.startDate ?? b.createdAt).localeCompare(a.startDate ?? a.createdAt))[0] ??
    null
  );
}

export function useCohortScope(): CohortScope {
  const stored = useSyncExternalStore(subscribe, () => memo, () => null);
  const { data, isSuccess } = useCohorts();
  const items = data?.items ?? [];
  let cohort: Cohort | null = null;
  if (stored === "all") cohort = null;
  else cohort = items.find((c) => String(c.id) === stored) ?? pickDefault(items);
  const cohortId = cohort?.id ?? null;
  return {
    cohortId,
    cohort,
    cohorts: items,
    ready: isSuccess,
    setCohort: (v) => write(String(v)),
    query: cohortId ? `cohortId=${cohortId}` : "",
  };
}

/** 탭 줄 맨 앞의 기수 고르기와 「기수 관리」(기수 만들기·기간·상태·프로그램). */
export function CohortSwitcher() {
  const s = useCohortScope();
  if (!s.ready) return <div className="h-8 w-40 animate-pulse rounded-md bg-muted" aria-hidden />;
  return (
    <div className="flex items-center gap-1">
      <Select value={s.cohortId ? String(s.cohortId) : "all"} onValueChange={(v) => s.setCohort(v === "all" ? "all" : Number(v))}>
        <SelectTrigger className="h-8 w-auto min-w-36 gap-2 border-primary/40 font-semibold" aria-label="기수" data-testid="cohort-switcher">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {s.cohorts.map((c) => (
            <SelectItem key={c.id} value={String(c.id)}>
              {c.name} <span className="ml-1 text-xs text-muted-foreground">{COHORT_STATUS_LABEL[c.status]}</span>
            </SelectItem>
          ))}
          <SelectItem value="all">전체 기수</SelectItem>
        </SelectContent>
      </Select>
      <Link
        href="/admin/cohorts"
        className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
        title="기수 만들기·기간·상태·프로그램"
        data-testid="cohort-manage"
      >
        <Settings2 className="h-3.5 w-3.5" aria-hidden /> 기수 관리
      </Link>
    </div>
  );
}
