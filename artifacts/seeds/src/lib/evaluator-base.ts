import { useLocation } from "wouter";

/**
 * 평가 화면은 두 틀에서 쓴다 — 운영진은 /admin/evaluations(운영진 사이드바·「모집」 탭 줄 유지),
 * 멘토는 /mentor/evaluations(멘토 헤더의 「평가」, 2026-12-19). 들어온 틀로 돌아가야 한다.
 * 옛 주소 /evaluator 는 역할에 맞는 쪽으로 넘긴다(App.tsx).
 */
export function useEvaluatorBase(): string {
  const [location] = useLocation();
  if (location.startsWith("/admin")) return "/admin/evaluations";
  if (location.startsWith("/mentor")) return "/mentor/evaluations";
  return "/evaluator";
}

/** 지원서 평가 화면 주소 — 들어온 틀(운영진·멘토) 안의 상세. */
export function useEvaluationHref(): (applicationId: number) => string {
  const [location] = useLocation();
  if (location.startsWith("/admin")) return (id) => `/admin/evaluations/${id}`;
  if (location.startsWith("/mentor")) return (id) => `/mentor/evaluations/applications/${id}`;
  return (id) => `/evaluator/applications/${id}`;
}
