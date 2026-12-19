import { ReactNode, useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { useAdminMe, useAdminLogout } from "@workspace/api-client-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/mvp3-api";
import { getAdminMeQueryKey } from "@workspace/api-client-react";
import {
  Loader2,
  LogOut,
  Menu,
  X,
  ChevronDown,
} from "lucide-react";
import { RoleSwitcher, effectiveRoles, pickRedirectFor } from "./RoleSwitcher";
import { ADMIN_HUBS, visibleHubs, locateHub, type NavHub } from "@/lib/admin-nav";
import { CohortSwitcher } from "@/lib/cohort-scope";
import { motion, useReducedMotion } from "framer-motion";
import { BrandMark } from "@/components/BrandMark";
import { isActive } from "./nav-active";
import { useDocumentTitle } from "@/lib/document-title";
import { ThemeToggle } from "@/components/ThemeToggle";

type BadgeCounts = { tasks: number; teamSupport: number; finance: number; evaluations: number; accountRequests: number };

const hubBadge = (hub: NavHub, badges: BadgeCounts) =>
  hub.tabs.reduce((n, t) => n + (t.badgeKey ? badges[t.badgeKey] : 0), 0);

/** 사이드바: 하는 일 하나에 한 줄(2026-12-19 — 32개 → 8개). 묶음 안은 위쪽 탭으로 오간다. */
function SidebarContent({
  currentPath,
  opsRoles,
  badges,
  onNavigate,
}: {
  currentPath: string;
  /** Restricted-read tabs are hidden unless the viewer holds the role. */
  opsRoles: readonly string[];
  badges: BadgeCounts;
  onNavigate?: () => void;
}) {
  const hubs = useMemo(() => visibleHubs(opsRoles), [opsRoles]);
  const here = locateHub(hubs, currentPath, isActive);
  return (
    <nav className="flex-1 overflow-y-auto px-3 py-6">
      <ul className="space-y-0.5">
        {hubs.map((hub) => {
          const active = here?.hub.key === hub.key;
          const Icon = hub.icon;
          const n = hubBadge(hub, badges);
          return (
            <li key={hub.key} className="relative">
              {/* 현재 항목 배경이 항목 사이를 미끄러진다 — 어디서 어디로 옮겼는지 보인다. */}
              {active ? (
                <motion.span
                  layoutId="admin-nav-active"
                  className="absolute inset-0 rounded-md bg-primary/10"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                />
              ) : null}
              <Link
                href={hub.tabs[0].href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={`relative flex items-center gap-3 px-3 py-2.5 rounded-md text-sm transition-colors ${
                  active ? "text-primary font-semibold" : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
                data-testid={`admin-hub-${hub.key}`}
              >
                <Icon className={`w-4 h-4 shrink-0 transition-transform duration-200 ${active ? "scale-110" : ""}`} />
                <span className="truncate">{hub.label}</span>
                {n > 0 ? (
                  <span
                    className="ml-auto shrink-0 rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold leading-none text-primary-foreground"
                    aria-label={`${n}건 처리 필요`}
                  >
                    {n > 99 ? "99+" : n}
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** 지금 묶음의 탭 줄. 탭이 하나뿐인 묶음(사람·재정)에는 띄우지 않는다. 폰에서는 옆으로 민다. */
function HubTabs({ currentPath, opsRoles, badges }: { currentPath: string; opsRoles: readonly string[]; badges: BadgeCounts }) {
  const hubs = useMemo(() => visibleHubs(opsRoles), [opsRoles]);
  const here = locateHub(hubs, currentPath, isActive);
  if (!here || here.hub.tabs.length < 2) return null;
  return (
    <div className="mb-6 flex flex-wrap items-end gap-x-3 gap-y-2 border-b border-border">
      {/* 「기수」 묶음은 어느 기수인지가 먼저다 — 탭 줄 맨 앞에 기수 고르기(설계 12). */}
      {here.hub.key === "cohort" ? (
        <div className="pb-1.5">
          <CohortSwitcher />
        </div>
      ) : null}
      <div className="-mx-1 min-w-0 flex-1 overflow-x-auto" data-testid="admin-hub-tabs">
      <div className="flex min-w-max gap-1 px-1" role="tablist" aria-label={here.hub.label}>
        {here.hub.tabs.map((t) => {
          const on = t.href === here.tab.href;
          const n = t.badgeKey ? badges[t.badgeKey] : 0;
          return (
            <Link
              key={t.href}
              href={t.href}
              role="tab"
              aria-selected={on}
              className={`relative -mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors ${
                on ? "border-primary font-semibold text-primary" : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
              data-testid={`admin-tab-${t.href.replace(/\//g, "-")}`}
            >
              {t.label}
              {n > 0 ? (
                <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold leading-none text-primary-foreground">
                  {n > 99 ? "99+" : n}
                </span>
              ) : null}
            </Link>
          );
        })}
      </div>
      </div>
    </div>
  );
}

export function AdminLayout({ children }: { children: ReactNode }) {
  const [location, setLocation] = useLocation();
  const reduce = useReducedMotion();
  // 사이드바 라벨을 그대로 제목에 쓴다. 섹션이 여럿이라 평탄화해서 찾는다.
  // 상세 화면처럼 네비에 없는 경로는 "운영" 으로 떨어진다.
  useDocumentTitle(locateHub(ADMIN_HUBS, location, isActive)?.tab.label ?? "운영");
  const queryClient = useQueryClient();
  const { data: admin, isLoading, isError } = useAdminMe({
    query: { retry: false, queryKey: getAdminMeQueryKey() },
  });
  const logout = useAdminLogout();
  const [mobileOpen, setMobileOpen] = useState(false);

  const roles = admin ? effectiveRoles(admin) : [];
  const allowed = roles.includes("admin");
  const opsRoles = admin?.opsRoles ?? [];

  // Badges reuse the ops-dashboard aggregate rather than adding a notifications
  // table (design/05 §5.3). They show what is currently OPEN, not unread.
  const { data: summary } = useQuery({
    queryKey: ["admin-nav-badges"],
    queryFn: () =>
      api<{
        overdueTasks: unknown[];
        blockedTasks: unknown[];
        teamSupport: { openCount: number };
        finance: { hooks: { pendingCount: number } };
      }>("/admin/ops-dashboard/summary"),
    enabled: allowed,
    staleTime: 60_000,
    retry: false,
  });

  // 내 평가 — 나에게 배정됐는데 아직 내지 않은 평가.
  const { data: myEvals } = useQuery({
    queryKey: ["admin-nav-my-evaluations"],
    queryFn: () => api<{ items: { hasEvaluation: boolean }[] }>("/evaluator/assignments"),
    enabled: allowed,
    staleTime: 60_000,
    retry: false,
  });

  // 가입 신청 — 수락·거절은 총괄만 하므로 총괄에게만 센다.
  const isLead = opsRoles.includes("program_lead");
  const { data: reqCount } = useQuery({
    queryKey: ["admin-nav-account-requests"],
    queryFn: () => api<{ count: number }>("/admin/account-requests/pending-count"),
    enabled: allowed && isLead,
    staleTime: 60_000,
    retry: false,
  });

  const badges = {
    evaluations: (myEvals?.items ?? []).filter((a) => !a.hasEvaluation).length,
    accountRequests: isLead ? (reqCount?.count ?? 0) : 0,
    tasks: (summary?.overdueTasks.length ?? 0) + (summary?.blockedTasks.length ?? 0),
    teamSupport: summary?.teamSupport.openCount ?? 0,
    finance: summary?.finance.hooks.pendingCount ?? 0,
  };

  useEffect(() => {
    if (isLoading) return;
    if (isError || !admin) {
      setLocation("/login");
      return;
    }
    if (!allowed) {
      setLocation(pickRedirectFor(effectiveRoles(admin)));
    }
  }, [isLoading, isError, admin, allowed, setLocation]);

  if (isLoading || isError || !admin || !allowed) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  const handleLogout = () => {
    logout.mutate(undefined, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getAdminMeQueryKey() });
        setLocation("/login");
      },
    });
  };

  return (
    <div className="min-h-[100dvh] bg-muted/20">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex fixed inset-y-0 left-0 w-60 flex-col border-r border-border bg-card z-40">
        <div className="h-16 px-6 flex items-center border-b border-border">
          <Link href="/admin" className="flex items-center gap-2 text-base font-bold text-primary">
            <BrandMark size={26} />
            Seeds Admin
          </Link>
        </div>
        <SidebarContent currentPath={location} opsRoles={opsRoles} badges={badges} />
        <div className="border-t border-border p-3 space-y-2">
          <div className="px-3 py-1">
            <div className="text-xs text-muted-foreground">로그인 계정</div>
            <div className="text-sm font-medium truncate" title={admin.email}>
              {admin.email}
            </div>
          </div>
          <RoleSwitcher roles={roles} current="admin" />
          <ThemeToggle />
          <Button
            variant="outline"
            size="sm"
            className="w-full justify-start"
            onClick={handleLogout}
            disabled={logout.isPending}
          >
            {logout.isPending ? (
              <Loader2 className="w-4 h-4 animate-spin mr-2" />
            ) : (
              <LogOut className="w-4 h-4 mr-2" />
            )}
            로그아웃
          </Button>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="lg:hidden sticky top-0 z-40 h-14 px-4 flex items-center justify-between bg-card border-b border-border">
        <Link href="/admin" className="flex items-center gap-2 text-base font-bold text-primary">
          <BrandMark size={22} />
          Seeds Admin
        </Link>
        <button
          onClick={() => setMobileOpen(true)}
          className="p-2 -mr-2"
          aria-label="메뉴 열기"
        >
          <Menu className="w-5 h-5" />
        </button>
      </header>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative flex flex-col w-72 max-w-[85vw] bg-card border-r border-border">
            <div className="h-14 px-4 flex items-center justify-between border-b border-border">
              <span className="flex items-center gap-2 text-base font-bold text-primary"><BrandMark size={22} />Seeds Admin</span>
              <button
                onClick={() => setMobileOpen(false)}
                className="p-2 -mr-2"
                aria-label="메뉴 닫기"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <SidebarContent
              currentPath={location}
              opsRoles={opsRoles}
              badges={badges}
              onNavigate={() => setMobileOpen(false)}
            />
            <div className="border-t border-border p-3 space-y-2">
              <div className="px-3 py-1">
                <div className="text-xs text-muted-foreground">로그인 계정</div>
                <div className="text-sm font-medium truncate">{admin.email}</div>
              </div>
              <RoleSwitcher roles={roles} current="admin" />
              <Button
                variant="outline"
                size="sm"
                className="w-full justify-start"
                onClick={handleLogout}
              >
                <LogOut className="w-4 h-4 mr-2" />
                로그아웃
              </Button>
            </div>
          </aside>
        </div>
      ) : null}

      <motion.main
        key={location}
        className="lg:pl-60"
        initial={reduce ? false : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      >
        <div className="px-6 lg:px-10 py-8 max-w-[1400px] mx-auto">
          <HubTabs currentPath={location} opsRoles={opsRoles} badges={badges} />
          {children}
        </div>
      </motion.main>
    </div>
  );
}
