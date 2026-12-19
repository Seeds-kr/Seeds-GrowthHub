import { useEffect } from "react";
import { useLocation, useParams } from "wouter";
import { useAdminMe, getAdminMeQueryKey } from "@workspace/api-client-react";
import { effectiveRoles } from "@/components/layout/RoleSwitcher";

/**
 * 옛 평가 주소(/evaluator, /evaluator/applications/:id). 평가는 이제 각자의 틀 안에 있다 —
 * 운영진은 「모집 → 내 평가」(/admin/evaluations), 멘토는 「평가」(/mentor/evaluations). 2026-12-19.
 * 메일·북마크로 들어온 옛 주소가 끊기지 않게 역할에 맞는 쪽으로 넘긴다.
 */
export function EvaluatorRedirect({ detail = false }: { detail?: boolean }) {
  const params = useParams<{ id?: string }>();
  const [, setLocation] = useLocation();
  const { data: me, isLoading } = useAdminMe({ query: { retry: false, queryKey: getAdminMeQueryKey() } });
  useEffect(() => {
    if (isLoading) return;
    const roles = me ? effectiveRoles(me) : [];
    const admin = roles.includes("admin");
    const base = admin ? "/admin/evaluations" : "/mentor/evaluations";
    const to = detail && params.id ? (admin ? `${base}/${params.id}` : `${base}/applications/${params.id}`) : base;
    setLocation(to, { replace: true });
  }, [isLoading, me, detail, params.id, setLocation]);
  return null;
}
