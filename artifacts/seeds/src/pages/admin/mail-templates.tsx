import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useAdminMe, getAdminMeQueryKey } from "@workspace/api-client-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { api, ApiError } from "@/lib/mvp3-api";
import { hasOpsRole } from "@/lib/admin-nav";

/**
 * 메일 문구(설계 11 §4) — 「설정·기록 → 메일 문구」.
 * 모집 메일 8가지의 제목·본문을 고친다. {{이름}} 같은 칸은 보낼 때 채워지고,
 * 값이 비는 칸이 든 줄은 통째로 빠진다(예: 면접 링크가 없으면 링크 줄이 없어진다).
 * 보기는 운영진 누구나, 고치기·시험 발송은 모집·커뮤니티 담당.
 */
type Item = {
  key: string;
  label: string;
  when: string;
  vars: string[];
  subject: string;
  body: string;
  custom: boolean;
  defaultSubject: string;
  defaultBody: string;
};
type Resp = { items: Item[]; sample: Record<string, string>; mailEnabled: boolean };

/** 서버 renderTemplate 과 같은 규칙(미리 보기용). */
function render(tpl: string, vars: Record<string, string>) {
  return tpl
    .split("\n")
    .filter((line) => [...line.matchAll(/\{\{\s*([^}\s]+)\s*\}\}/g)].every((m) => vars[m[1]] !== ""))
    .join("\n")
    .replace(/\{\{\s*([^}\s]+)\s*\}\}/g, (_m, n: string) => vars[n] ?? `{{${n}}}`)
    .replace(/\n{3,}/g, "\n\n");
}

export default function AdminMailTemplates() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data: admin } = useAdminMe({ query: { retry: false, queryKey: getAdminMeQueryKey() } });
  const canEdit = hasOpsRole(admin?.opsRoles, "recruiting") || hasOpsRole(admin?.opsRoles, "community");
  const { data, isLoading } = useQuery({ queryKey: ["mail-templates"], queryFn: () => api<Resp>("/admin/mail-templates") });

  const [key, setKey] = useState<string | null>(null);
  const item = data?.items.find((i) => i.key === key) ?? data?.items[0];
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (item) { setSubject(item.subject); setBody(item.body); }
  }, [item?.key, item?.subject, item?.body]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = !!item && (subject !== item.subject || body !== item.body);
  const vars = useMemo(() => ({ 사이트: window.location.origin, ...(data?.sample ?? {}) }), [data?.sample]);

  const err = (e: unknown) =>
    toast({ title: "하지 못했습니다", description: e instanceof ApiError ? (e.data as { error?: string })?.error : undefined, variant: "destructive" });
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast({ title: ok });
      await qc.invalidateQueries({ queryKey: ["mail-templates"] });
    } catch (e) {
      err(e);
    } finally {
      setBusy(false);
    }
  };
  const insertVar = (v: string) => {
    const el = bodyRef.current;
    const tag = `{{${v}}}`;
    if (!el) { setBody((b) => b + tag); return; }
    const a = el.selectionStart, b = el.selectionEnd;
    setBody(body.slice(0, a) + tag + body.slice(b));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + tag.length, a + tag.length); });
  };
  const pick = (k: string) => {
    if (dirty && !window.confirm("고친 내용을 저장하지 않았습니다. 버리고 넘어갈까요?")) return;
    setKey(k);
  };

  if (isLoading || !data || !item) return <Loader2 className="mx-auto mt-24 animate-spin" />;

  return (
    <>
      <div className="mb-6">
        <h1 className="text-3xl font-serif font-bold">메일 문구</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          모집 과정에서 지원자에게 저절로 나가는 메일입니다. {"{{이름}}"} 같은 칸은 보낼 때 채워지고, 값이 없는 칸이 든 줄은 빠집니다.
          {canEdit ? "" : " 고치기는 모집·커뮤니티 담당만 할 수 있습니다."}
        </p>
        {!data.mailEnabled ? <p className="mt-2 text-sm font-medium text-destructive">지금 서버에 메일 설정이 없어 실제로는 나가지 않습니다.</p> : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
        <nav className="flex gap-2 overflow-x-auto lg:flex-col lg:overflow-visible" aria-label="메일 종류">
          {data.items.map((i) => (
            <button
              key={i.key}
              type="button"
              onClick={() => pick(i.key)}
              className={`shrink-0 rounded-md border px-3 py-2 text-left text-sm transition-colors ${i.key === item.key ? "border-primary bg-primary/5 font-semibold" : "hover:bg-muted/50"}`}
              data-testid={`mail-template-${i.key}`}
            >
              <span className="flex items-center gap-2">
                {i.label}
                {i.custom ? <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal">고침</Badge> : null}
              </span>
              <span className="mt-0.5 hidden text-xs font-normal text-muted-foreground lg:block">{i.when}</span>
            </button>
          ))}
        </nav>

        <div className="grid gap-6 xl:grid-cols-2">
          <section className="space-y-4" aria-label="고치기">
            <p className="text-sm text-muted-foreground lg:hidden">{item.when}</p>
            <div className="space-y-1">
              <Label htmlFor="mt-subject">제목</Label>
              <Input id="mt-subject" value={subject} disabled={!canEdit} onChange={(e) => setSubject(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="mt-body">본문</Label>
              <Textarea id="mt-body" ref={bodyRef} rows={16} value={body} disabled={!canEdit} onChange={(e) => setBody(e.target.value)} className="font-mono text-sm leading-relaxed" />
            </div>
            {canEdit ? (
              <div>
                <p className="mb-1.5 text-xs text-muted-foreground">눌러서 넣기</p>
                <div className="flex flex-wrap gap-1.5">
                  {["사이트", ...item.vars.filter((v) => v !== "사이트")].map((v) => (
                    <button key={v} type="button" onClick={() => insertVar(v)} className="rounded-full border px-2.5 py-0.5 text-xs hover:border-primary hover:text-primary">
                      {`{{${v}}}`}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {canEdit ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={!dirty || busy || !subject.trim() || !body.trim()}
                  onClick={() => run(() => api(`/admin/mail-templates/${item.key}`, { method: "PUT", body: { subject, body } }), "저장했습니다")}
                  data-testid="mail-template-save"
                >
                  저장
                </Button>
                <Button
                  variant="outline"
                  disabled={busy || !data.mailEnabled || !subject.trim() || !body.trim()}
                  onClick={() => run(() => api(`/admin/mail-templates/${item.key}/test`, { method: "POST", body: { subject, body } }), "내 메일로 시험 발송했습니다")}
                >
                  나에게 시험 발송
                </Button>
                {item.custom ? (
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm("기본 문구로 되돌릴까요? 고친 내용은 사라집니다.")) run(() => api(`/admin/mail-templates/${item.key}`, { method: "DELETE" }), "기본 문구로 되돌렸습니다");
                    }}
                  >
                    기본 문구로
                  </Button>
                ) : null}
              </div>
            ) : null}
          </section>

          <section className="rounded-lg border bg-muted/30 p-4" aria-label="미리 보기" data-testid="mail-template-preview">
            <p className="mb-3 text-xs font-medium text-muted-foreground">미리 보기 · 예시 값으로 채움</p>
            <p className="border-b pb-2 font-semibold">{render(subject, vars)}</p>
            <pre className="mt-3 whitespace-pre-wrap break-words font-sans text-sm leading-relaxed">{render(body, vars)}</pre>
          </section>
        </div>
      </div>
    </>
  );
}
