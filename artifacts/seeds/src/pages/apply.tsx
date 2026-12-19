import { PublicLayout } from "@/components/layout/PublicLayout";
import { Link, useLocation } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CreateApplicationBody } from "@workspace/api-zod";
import { useCreateApplication } from "@workspace/api-client-react";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { koErrorMap } from "@/lib/zod-ko";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getAdminMeQueryKey } from "@workspace/api-client-react";
import { useOpenRecruitments, closesLabel } from "@/lib/recruitments";
import { REFERRAL_OPTIONS } from "@/lib/referral";

type ApplyFormValues = z.input<typeof CreateApplicationBody>;

const GRADE_OPTIONS = ["고1", "고2", "고3", "대학 1학년", "대학 2학년", "대학 3학년", "대학 4학년"] as const;
const GRADE_OTHER = "__other";

export default function Apply() {
  const [, setLocation] = useLocation();
  const createMutation = useCreateApplication();
  const { toast } = useToast();

  const form = useForm<ApplyFormValues>({
    // 유입 경로는 API 에선 선택(옛 클라이언트 호환)이지만 지원 화면에선 필수로 받는다.
    resolver: zodResolver(
      CreateApplicationBody.refine((d) => !!d.referralSource, {
        path: ["referralSource"],
        message: "Seeds 모집을 처음 어디서 알게 되셨는지 골라 주세요.",
      }),
      { errorMap: koErrorMap },
    ),
    defaultValues: {
      name: "",
      email: "",
      phone: "",
      school: "",
      grade: "",
      birthYear: 2005,
      interestArea: "",
      motivation: "",
      experience: "",
      problemAwareness: "",
      expectation: "",
      privacyConsent: false as unknown as true,
      referralDetail: "",
      referralSources: [],
    },
  });

  // 지원은 지금 열린 모집 공고에 낸다(설계 08). 하나면 그것, 여럿이면 고르게 한다.
  const open = useOpenRecruitments();
  const items = open.data?.items ?? [];
  const [picked, setPicked] = useState<string>("");
  const [gradeChoice, setGradeChoice] = useState<string>("");
  const [gradeOther, setGradeOther] = useState("");
  // 지원하며 계정을 만든다(설계 10 §2). 생성된 폼 스키마에 없는 값이라 따로 들고 있다.
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [pwError, setPwError] = useState("");
  const queryClient = useQueryClient();
  const recruitment = items.length === 1 ? items[0] : items.find((r) => String(r.id) === picked);

  const onSubmit = (data: ApplyFormValues) => {
    if (!recruitment) {
      toast({ title: "지원할 모집을 골라 주세요.", variant: "destructive" });
      return;
    }
    if (password.length < 8) {
      setPwError("비밀번호를 8자 이상으로 정해 주세요.");
      return;
    }
    if (password !== password2) {
      setPwError("비밀번호 확인이 다릅니다.");
      return;
    }
    setPwError("");
    // password 는 생성된 요청 타입에 없어 넓혀 보낸다(서버가 따로 읽는다).
    const body = { ...data, recruitmentId: recruitment.id, password } as typeof data & { recruitmentId: number };
    createMutation.mutate({ data: body }, {
      onSuccess: () => {
        // 제출하면 바로 로그인된 상태 — 내 지원 화면으로.
        queryClient.invalidateQueries({ queryKey: getAdminMeQueryKey() });
        setLocation("/my-application");
      },
      onError: (e: any) => {
        // 409 = 그사이 모집이 마감됨. 서버 문구를 그대로 보여준다.
        const serverMsg = e?.data?.error;
        toast({
          title: "제출 실패",
          description: serverMsg ?? "지원서 제출 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요.",
          variant: "destructive"
        });
        if (e?.status === 409) open.refetch();
      }
    });
  };

  if (open.isLoading) {
    return (
      <PublicLayout>
        <div className="flex justify-center py-32"><Loader2 className="animate-spin text-muted-foreground" /></div>
      </PublicLayout>
    );
  }
  if (items.length === 0) {
    return (
      <PublicLayout>
        <div className="container mx-auto max-w-2xl px-4 py-24 text-center" data-testid="apply-closed">
          <h1 className="mb-4 text-3xl font-serif font-bold">지금은 모집 기간이 아닙니다</h1>
          <p className="mb-8 text-muted-foreground">모집이 열리면 이 화면에서 지원할 수 있습니다. 일정은 모집 안내에서 확인해 주세요.</p>
          <Link href="/recruit"><Button variant="outline">모집 안내 보기</Button></Link>
        </div>
      </PublicLayout>
    );
  }

  return (
    <PublicLayout>
      <div className="bg-muted/30 border-b border-border py-12">
        <div className="container mx-auto px-4 max-w-3xl">
          <h1 className="text-3xl md:text-4xl font-serif font-bold mb-4">지원서 작성</h1>
          {items.length === 1 ? (
            <p className="mb-3 font-medium text-primary" data-testid="apply-recruitment">
              {items[0].title}
              {items[0].closesAt ? ` · ${closesLabel(items[0].closesAt)} 마감` : ""}
            </p>
          ) : (
            <div className="mb-4 max-w-md space-y-1.5">
              <p className="text-sm font-medium">지원할 모집 *</p>
              <Select value={picked} onValueChange={setPicked}>
                <SelectTrigger data-testid="apply-recruitment-select"><SelectValue placeholder="모집을 골라 주세요" /></SelectTrigger>
                <SelectContent>
                  {items.map((r) => (
                    <SelectItem key={r.id} value={String(r.id)}>
                      {r.title}{r.closesAt ? ` · ${closesLabel(r.closesAt)} 마감` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {recruitment?.descriptionMd ? (
            <p className="mb-4 whitespace-pre-line text-sm leading-relaxed text-foreground/80">{recruitment.descriptionMd}</p>
          ) : null}
          <p className="text-muted-foreground">
            모든 문항은 꼼꼼히 검토됩니다. 본인의 이야기와 열정을 진솔하게 담아주세요.
          </p>
        </div>
      </div>

      <div className="container mx-auto px-4 py-12 max-w-3xl">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-12">
            
            {/* 기본 정보 */}
            <div className="space-y-6">
              <h2 className="text-2xl font-serif font-bold border-b border-border pb-2">기본 정보</h2>
              
              <div className="grid md:grid-cols-2 gap-6">
                <FormField control={form.control} name="name" render={({ field }) => (
                  <FormItem>
                    <FormLabel>이름 *</FormLabel>
                    <FormControl><Input placeholder="홍길동" className="" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="email" render={({ field }) => (
                  <FormItem>
                    <FormLabel>이메일 *</FormLabel>
                    <FormControl><Input type="email" placeholder="example@email.com" className="" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="phone" render={({ field }) => (
                  <FormItem>
                    <FormLabel>연락처 *</FormLabel>
                    <FormControl><Input type="tel" placeholder="010-0000-0000" className="" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="birthYear" render={({ field }) => (
                  <FormItem>
                    <FormLabel>출생연도 *</FormLabel>
                    <FormControl>
                      <Input type="number" min={1950} max={2025} className="" 
                        {...field} 
                        onChange={e => field.onChange(parseInt(e.target.value, 10) || 0)} 
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="school" render={({ field }) => (
                  <FormItem>
                    <FormLabel>학교 *</FormLabel>
                    <FormControl><Input placeholder="ㅇㅇ고등학교 / ㅇㅇ대학교" className="" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="grade" render={({ field }) => (
                  <FormItem>
                    <FormLabel>학년 *</FormLabel>
                    {/* 대학은 학년마다 따로 받는다(2026-12-19). '기타' 는 직접 적은 글이 그대로 저장된다
                        — 대학원생·졸업생·휴학생처럼 목록에 없는 경우. */}
                    <Select
                      value={gradeChoice}
                      onValueChange={(v) => {
                        setGradeChoice(v);
                        field.onChange(v === GRADE_OTHER ? gradeOther.trim() : v);
                      }}
                    >
                      <FormControl>
                        <SelectTrigger className="" data-testid="select-grade">
                          <SelectValue placeholder="학년 선택" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {GRADE_OPTIONS.map((g) => <SelectItem key={g} value={g}>{g}</SelectItem>)}
                        <SelectItem value={GRADE_OTHER}>기타 (직접 입력)</SelectItem>
                      </SelectContent>
                    </Select>
                    {gradeChoice === GRADE_OTHER ? (
                      <Input
                        className="mt-2"
                        placeholder="예: 대학원생, 졸업생, 휴학생"
                        value={gradeOther}
                        onChange={(e) => { setGradeOther(e.target.value); field.onChange(e.target.value.trim()); }}
                        data-testid="input-grade-other"
                        aria-label="학년 직접 입력"
                      />
                    ) : null}
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="interestArea" render={({ field }) => (
                  <FormItem className="md:col-span-2">
                    <FormLabel>주요 관심 분야 *</FormLabel>
                    <FormControl><Input placeholder="예: 환경, 교육, 기술, 사회적 기업 등" className="" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
            </div>

            {/* 서술형 문항 */}
            <div className="space-y-6">
              <h2 className="text-2xl font-serif font-bold border-b border-border pb-2">서술형 문항</h2>
              
              <FormField control={form.control} name="motivation" render={({ field }) => (
                <FormItem>
                  <FormLabel>1. 지원 동기 *</FormLabel>
                  <p className="text-sm text-muted-foreground mb-2">Seeds 프로그램에 지원하게 된 계기와 이를 통해 이루고 싶은 목표를 서술해 주세요.</p>
                  <FormControl>
                    <Textarea className="min-h-[150px]" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              
              <FormField control={form.control} name="experience" render={({ field }) => (
                <FormItem>
                  <FormLabel>2. 관련 경험 *</FormLabel>
                  <p className="text-sm text-muted-foreground mb-2">지금까지 사이드 프로젝트·해커톤·스터디 등에서 무언가를 직접 만들어 본 경험을 구체적으로 서술해 주세요. 사용한 기술, 맡은 역할, 배운 점을 함께 적어주시면 좋습니다.</p>
                  <FormControl>
                    <Textarea className="min-h-[150px]" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />

              <FormField control={form.control} name="problemAwareness" render={({ field }) => (
                <FormItem>
                  <FormLabel>3. 문제 인식 *</FormLabel>
                  <p className="text-sm text-muted-foreground mb-2">현재 우리 사회에서 가장 시급하게 해결해야 한다고 생각하는 문제는 무엇이며, 그 이유는 무엇인가요?</p>
                  <FormControl>
                    <Textarea className="min-h-[150px]" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />

              <FormField control={form.control} name="expectation" render={({ field }) => (
                <FormItem>
                  <FormLabel>4. 프로그램 기대사항 *</FormLabel>
                  <p className="text-sm text-muted-foreground mb-2">본 프로그램을 통해 본인에게 어떤 변화가 일어나기를 기대하시나요?</p>
                  <FormControl>
                    <Textarea className="min-h-[150px]" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />
            </div>

            {/* 유입 경로 — 홍보 채널별 성과를 세는 원자료(설계 08 §6) */}
            <div className="space-y-6">
              <h2 className="text-2xl font-serif font-bold border-b border-border pb-2">지원 경로</h2>
              <FormField control={form.control} name="referralSource" render={({ field }) => (
                <FormItem>
                  <FormLabel>Seeds 모집을 처음 어디에서 알게 되셨나요? *</FormLabel>
                  <Select value={field.value ?? ""} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger data-testid="select-referral-source"><SelectValue placeholder="하나를 골라 주세요" /></SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {REFERRAL_OPTIONS.map(([k, label, hint]) => (
                        <SelectItem key={k} value={k}>{label}{hint ? ` (${hint})` : ""}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="referralDetail" render={({ field }) => (
                <FormItem>
                  <FormLabel>구체적으로 어디였나요? <span className="font-normal text-muted-foreground">(선택 · 예: 링커리어, OO대 에브리타임, 컴퓨터공학과 학생회)</span></FormLabel>
                  <FormControl><Input maxLength={200} {...field} value={field.value ?? ""} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="referralSources" render={({ field }) => {
                const picked = new Set(field.value ?? []);
                return (
                  <FormItem>
                    <FormLabel>여러 곳에서 보셨다면 모두 골라 주세요 <span className="font-normal text-muted-foreground">(선택)</span></FormLabel>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {REFERRAL_OPTIONS.map(([k, label]) => (
                        <label key={k} className="flex items-center gap-2 text-sm">
                          <Checkbox
                            checked={picked.has(k)}
                            onCheckedChange={(on) => {
                              const next = new Set(picked);
                              if (on) next.add(k); else next.delete(k);
                              field.onChange([...next]);
                            }}
                            data-testid={`referral-multi-${k}`}
                          />
                          {label}
                        </label>
                      ))}
                    </div>
                  </FormItem>
                );
              }} />
            </div>

            {/* 계정 (설계 10 §2) */}
            <div className="space-y-4 pt-6 border-t border-border">
              <h2 className="text-xl font-serif font-bold">계정 만들기</h2>
              <p className="text-sm leading-relaxed text-muted-foreground">
                지원서를 내면 위에 적은 <span className="font-medium text-foreground">이메일</span>과 아래 비밀번호로 계정이 만들어집니다.
                로그인해서 서류·면접 진행 상황을 확인하고, 서류에 합격하면 면접 시간을 직접 고릅니다.
                <br />
                불합격하거나 지원을 철회하면 <span className="font-medium text-foreground">결과 안내 7일 뒤 계정과 지원서 개인정보가 삭제</span>됩니다.
              </p>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="apply-password" className="text-sm font-medium">비밀번호 * <span className="font-normal text-muted-foreground">(8자 이상)</span></label>
                  <Input id="apply-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} data-testid="input-password" />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="apply-password2" className="text-sm font-medium">비밀번호 확인 *</label>
                  <Input id="apply-password2" type="password" autoComplete="new-password" value={password2} onChange={(e) => setPassword2(e.target.value)} data-testid="input-password-confirm" />
                </div>
              </div>
              {pwError ? <p className="text-sm font-medium text-destructive" role="alert">{pwError}</p> : null}
            </div>

            {/* 동의 및 제출 */}
            <div className="space-y-6 pt-6 border-t border-border">
              <FormField control={form.control} name="privacyConsent" render={({ field }) => (
                <FormItem className="flex flex-row items-start space-x-3 space-y-0 p-4 border border-border bg-muted/30">
                  <FormControl>
                    <Checkbox
                      checked={field.value}
                      onCheckedChange={field.onChange}
                      className="mt-1"
                    />
                  </FormControl>
                  <div className="space-y-1 leading-none">
                    <FormLabel>개인정보 수집 및 이용 동의 *</FormLabel>
                    <p className="text-sm text-muted-foreground mt-2 leading-relaxed">
                      지원서 평가 및 선발 전형 진행을 위해 이름, 연락처, 학교 등 제공해주신 개인정보를 수집 및 이용합니다. 
                      수집된 정보는 선발 전형 종료 후 6개월 이내에 파기됩니다. 귀하는 동의를 거부할 권리가 있으나, 
                      거부 시 프로그램 지원이 불가능합니다.
                    </p>
                  </div>
                </FormItem>
              )} />

              <Button type="submit" size="lg" className="w-full text-lg h-14" disabled={createMutation.isPending}>
                {createMutation.isPending ? <Loader2 className="w-6 h-6 animate-spin mr-2" /> : null}
                지원서 제출하기
              </Button>
            </div>

          </form>
        </Form>
      </div>
    </PublicLayout>
  );
}
