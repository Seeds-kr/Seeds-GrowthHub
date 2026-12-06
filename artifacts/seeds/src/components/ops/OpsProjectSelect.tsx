import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { api } from "@/lib/mvp3-api";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/**
 * "관련 운영 프로젝트" 고르기(설계 09 §8). 회의·문서가 쓴다. 보관한 프로젝트는 목록에서 빼되,
 * 이미 연결돼 있으면 그대로 보인다.
 */
export function OpsProjectSelect({
  value,
  onChange,
  label = "관련 운영 프로젝트",
  compact = false,
  testId,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  label?: string;
  compact?: boolean;
  testId?: string;
}) {
  const { data } = useQuery({
    queryKey: ["admin-ops-projects"],
    queryFn: () => api<{ items: { id: number; title: string; status: string }[] }>("/admin/ops-projects"),
  });
  const items = (data?.items ?? []).filter((p) => p.status !== "archived" || p.id === value);
  return (
    <div className={compact ? "flex items-center gap-2" : "space-y-1.5"}>
      <Label className={compact ? "shrink-0 text-xs text-muted-foreground" : undefined}>{label}</Label>
      <Select value={value ? String(value) : "none"} onValueChange={(v) => onChange(v === "none" ? null : Number(v))}>
        <SelectTrigger className={compact ? "h-8 w-56 text-xs" : undefined} data-testid={testId}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="none">없음</SelectItem>
          {items.map((p) => <SelectItem key={p.id} value={String(p.id)}>{p.title}</SelectItem>)}
        </SelectContent>
      </Select>
      {compact && value ? <Link href={`/admin/ops-projects/${value}`} className="text-xs underline underline-offset-4">열기</Link> : null}
    </div>
  );
}

/** ?new=1&opsProjectId=N 으로 들어왔는지 — 운영 프로젝트 화면의 "+ 회의 / + 문서" 가 이렇게 넘긴다. */
export function readNewFromProject(): number | null {
  const sp = new URLSearchParams(window.location.search);
  if (sp.get("new") !== "1") return null;
  const n = Number(sp.get("opsProjectId"));
  return Number.isInteger(n) && n > 0 ? n : null;
}
