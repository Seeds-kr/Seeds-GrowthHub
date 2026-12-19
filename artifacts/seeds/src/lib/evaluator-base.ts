import { useLocation } from "wouter";

/**
 * 평가 화면은 두 틀에서 쓴다 — 운영진은 /admin/evaluations(운영진 사이드바·「모집」 탭 줄 유지),
 * 멘토는 /evaluator. 들어온 틀로 돌아가야 한다(2026-12-19: 운영진이 평가를 열고 돌아가면
 * 멘토용 틀로 빠져 사이드바가 사라졌다).
 */
export function useEvaluatorBase(): string {
  const [location] = useLocation();
  return location.startsWith("/admin") ? "/admin/evaluations" : "/evaluator";
}

/** 지원서 평가 화면 주소 — 운영진 틀이면 /admin/evaluations/:id, 멘토면 /evaluator/applications/:id. */
export function useEvaluationHref(): (applicationId: number) => string {
  const [location] = useLocation();
  return location.startsWith("/admin")
    ? (id) => `/admin/evaluations/${id}`
    : (id) => `/evaluator/applications/${id}`;
}
