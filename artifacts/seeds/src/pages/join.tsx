import { useState } from "react";
import { Link } from "wouter";
import { useMutation } from "@tanstack/react-query";
import { PublicLayout } from "@/components/layout/PublicLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, ApiError } from "@/lib/mvp3-api";
import { CheckCircle2, Loader2 } from "lucide-react";

/**
 * 운영진·멘토 가입 신청(설계 10 §5). 본인이 정보를 넣어 신청하면 총괄 운영진이 수락·거절한다.
 * 수락 전에는 로그인되지 않고, 결과는 메일로 간다.
 */
type Kind = "admin" | "mentor";

export default function Join() {
  const [kind, setKind] = useState<Kind>("mentor");
  const [f, setF] = useState({ name: "", email: "", password: "", password2: "", phone: "", affiliation: "", roleTitle: "", bio: "" });
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  const submit = useMutation({
    mutationFn: () =>
      api("/account-requests", {
        method: "POST",
        body: {
          kind,
          name: f.name.trim(),
          email: f.email.trim(),
          password: f.password,
          phone: f.phone.trim() || undefined,
          affiliation: f.affiliation.trim() || undefined,
          roleTitle: f.roleTitle.trim() || undefined,
          bio: f.bio.trim() || undefined,
        },
      }),
    onError: (e) => setErr(e instanceof ApiError ? ((e.data as { error?: string })?.error ?? "신청하지 못했습니다.") : "신청하지 못했습니다."),
  });

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    if (!f.name.trim() || !/.+@.+\..+/.test(f.email.trim())) return setErr("이름과 이메일을 확인해 주세요.");
    if (f.password.length < 8) return setErr("비밀번호를 8자 이상으로 정해 주세요.");
    if (f.password !== f.password2) return setErr("비밀번호 확인이 다릅니다.");
    submit.mutate();
  };

  if (submit.isSuccess) {
    return (
      <PublicLayout>
        <div className="container mx-auto max-w-xl px-4 py-24 text-center" data-testid="join-done">
          <CheckCircle2 className="mx-auto h-12 w-12 text-primary" aria-hidden />
          <h1 className="mt-6 text-3xl font-serif font-bold">신청했습니다</h1>
          <p className="mt-4 leading-relaxed text-muted-foreground">
            총괄 운영진이 확인하고 수락하면 <span className="font-medium text-foreground">{f.email}</span>로 메일을 보내 드립니다.
            <br />그다음 신청할 때 정한 비밀번호로 로그인하시면 됩니다.
          </p>
          <Link href="/"><Button variant="outline" className="mt-8">홈으로</Button></Link>
        </div>
      </PublicLayout>
    );
  }

  return (
    <PublicLayout>
      <div className="container mx-auto max-w-xl px-4 py-12 md:py-16">
        <h1 className="text-3xl font-serif font-bold">운영진·멘토 가입 신청</h1>
        <p className="mt-3 leading-relaxed text-muted-foreground">
          Seeds 운영진이나 멘토로 함께하실 분이 계정을 신청하는 곳입니다. 총괄 운영진이 확인하고 수락하면 로그인할 수 있습니다.
          <br />
          <span className="text-sm">학생으로 지원하시려면 <Link href="/recruit" className="text-primary underline">모집</Link>에서 지원해 주세요.</span>
        </p>

        <form onSubmit={onSubmit} className="mt-8 space-y-6" data-testid="join-form">
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">어떤 역할로 함께하시나요? *</legend>
            <div className="grid grid-cols-2 gap-2" role="radiogroup">
              {(["mentor", "admin"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={kind === k}
                  onClick={() => setKind(k)}
                  className={`rounded-md border p-3 text-left text-sm transition-colors ${kind === k ? "border-primary bg-primary/5" : "hover:border-primary/50"}`}
                  data-testid={`join-kind-${k}`}
                >
                  <span className="block font-semibold">{k === "mentor" ? "멘토" : "운영진"}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {k === "mentor" ? "팀 프로젝트 멘토링·서류 평가" : "동아리 운영·모집·행사"}
                  </span>
                </button>
              ))}
            </div>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="join-name">이름 *</Label>
              <Input id="join-name" value={f.name} onChange={set("name")} autoComplete="name" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="join-phone">연락처 <span className="font-normal text-muted-foreground">(선택)</span></Label>
              <Input id="join-phone" value={f.phone} onChange={set("phone")} placeholder="010-0000-0000" autoComplete="tel" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="join-email">이메일 * <span className="font-normal text-muted-foreground">(로그인 아이디가 됩니다)</span></Label>
            <Input id="join-email" type="email" value={f.email} onChange={set("email")} autoComplete="email" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="join-pw">비밀번호 * <span className="font-normal text-muted-foreground">(8자 이상)</span></Label>
              <Input id="join-pw" type="password" value={f.password} onChange={set("password")} autoComplete="new-password" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="join-pw2">비밀번호 확인 *</Label>
              <Input id="join-pw2" type="password" value={f.password2} onChange={set("password2")} autoComplete="new-password" />
            </div>
          </div>

          <div className="space-y-4 rounded-lg border bg-muted/20 p-4">
            <p className="text-sm text-muted-foreground">
              아래 소개는 <span className="font-medium text-foreground">지금 써도 되고, 수락된 뒤 '내 프로필'에서 언제든 고칠 수 있습니다.</span>
              {kind === "mentor" ? " 공개 사이트의 멘토 소개에 쓰입니다(총괄 운영진이 확인하고 공개합니다)." : ""}
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="join-aff">소속 <span className="font-normal text-muted-foreground">(선택)</span></Label>
                <Input id="join-aff" value={f.affiliation} onChange={set("affiliation")} placeholder="예: OO컴퍼니 / OO대학교" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="join-title">{kind === "mentor" ? "전문 분야·직함" : "맡고 싶은 일"} <span className="font-normal text-muted-foreground">(선택)</span></Label>
                <Input id="join-title" value={f.roleTitle} onChange={set("roleTitle")} placeholder={kind === "mentor" ? "예: 백엔드 · AI/ML" : "예: 모집·홍보"} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="join-bio">소개 <span className="font-normal text-muted-foreground">(선택)</span></Label>
              <Textarea id="join-bio" rows={5} value={f.bio} onChange={set("bio")} placeholder="경력, 관심 분야, 학생들과 하고 싶은 것 등" />
            </div>
          </div>

          {err ? <p className="text-sm font-medium text-destructive" role="alert">{err}</p> : null}
          <Button type="submit" size="lg" className="w-full" disabled={submit.isPending} data-testid="join-submit">
            {submit.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            가입 신청하기
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            이미 계정이 있으신가요? <Link href="/login" className="text-primary underline">로그인</Link>
          </p>
        </form>
      </div>
    </PublicLayout>
  );
}
