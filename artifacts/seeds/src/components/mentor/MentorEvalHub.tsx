import type { ReactNode } from "react";
import { Link, useLocation } from "wouter";

/**
 * 멘토 「평가」 — 지원서 평가와 면접 시간·면접관을 한곳에서(2026-12-19 사용자 요청).
 * 운영진은 「모집」 묶음의 탭(내 평가·면접)으로 같은 화면을 쓴다.
 */
const TABS = [
  { href: "/mentor/evaluations", label: "지원서 평가", match: (p: string) => p === "/mentor/evaluations" || p.startsWith("/mentor/evaluations/applications/") },
  { href: "/mentor/evaluations/interviews", label: "면접 시간·면접관", match: (p: string) => p.startsWith("/mentor/evaluations/interviews") },
];

export function MentorEvalHub({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return (
    <>
      <div className="mb-6">
        <h1 className="text-3xl font-bold tracking-[-0.02em]">평가</h1>
        <nav className="mt-4 flex gap-1 border-b border-border" aria-label="평가 화면" data-testid="mentor-eval-tabs">
          {TABS.map((t) => {
            const on = t.match(location);
            return (
              <Link
                key={t.href}
                href={t.href}
                aria-current={on ? "page" : undefined}
                className={`-mb-px border-b-2 px-3 py-2 text-sm transition-colors ${on ? "border-primary font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
              >
                {t.label}
              </Link>
            );
          })}
        </nav>
      </div>
      {children}
    </>
  );
}
