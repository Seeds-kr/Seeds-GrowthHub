import {
  LayoutDashboard,
  LayoutGrid,
  FileText,
  Users,
  GraduationCap,
  CalendarDays,
  ClipboardList,
  Megaphone,
  Briefcase,
  BookUser,
  UserPlus,
  Activity,
  FolderKanban,
  Package,
  MessageSquare,
  Tags,
  FileEdit,
  UserSquare2,
  CalendarCheck,
  CheckSquare,
  FileStack,
  Mic,
  Wallet,
  Gauge,
  BookOpen,
  BarChart3,
  Globe,
  ImageIcon,
  Plug,
  ScrollText,
  Settings,
  Send,
  Mail,
  ClipboardCheck,
  type LucideIcon,
} from "lucide-react";

/** Functional ops roles (ADR-002). Mirrors OPS_ROLES in @workspace/db. */
export type OpsRoleCode =
  | "program_lead"
  | "ops"
  | "recruiting"
  | "finance"
  | "growth"
  | "community"
  | "system";

/**
 * 사이드바 라벨은 **한국어만** 쓴다.
 *
 * 전에는 `발송 이력(Communications)` 처럼 영어를 괄호로 병기했다. 사이드바
 * 내용 폭이 ~180px 인데 그렇게 하면 29~34자가 되어 잘린다 — 실제로
 * `발송 이력(Communicatio...)` 과 `행사 / 모임(Events / Sess...)` 은 **읽을 수가
 * 없었다**(2026-08-25 확인). 잘린 라벨은 없는 라벨과 같다.
 *
 * 영어를 뗀 근거: 문서도 이 화면들을 한국어로 부르고(`발송 이력`, `활동 기록`),
 * 제품 화면 전체가 한국어다. 영어는 설계 문서에서 넘어온 흔적이지 사용자가
 * 찾는 이름이 아니었다.
 */
export const OPS_ROLE_LABELS: Record<OpsRoleCode, string> = {
  program_lead: "총괄",
  ops: "운영",
  recruiting: "모집/선발",
  finance: "회계/행정",
  growth: "성장경험",
  community: "커뮤니티",
  system: "시스템/데이터",
};

/** `program_lead` satisfies every check. Mirrors hasOpsRole() on the server. */
export function hasOpsRole(
  held: readonly string[] | null | undefined,
  code: OpsRoleCode,
): boolean {
  const list = held ?? [];
  return list.includes("program_lead") || list.includes(code);
}

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /**
   * Restricted-read menu: hidden unless the viewer holds this ops role.
   * Cosmetic only — the server gate in requireOpsRole() is the real boundary.
   * Omitted = read-wide (visible to every admin).
   */
  requiredOpsRole?: OpsRoleCode;
  /**
   * 여럿 중 하나만 있으면 되는 경우. `communication_logs` 처럼 두 역할이 공동
   * 소유하는 화면에 쓴다 — 둘 다 무언가를 보내고, 보낸 것을 확인하는 것은
   * 보내는 일의 일부다. 서버의 requireAnyOpsRole() 과 짝이다.
   */
  requiredAnyOpsRole?: OpsRoleCode[];
  /**
   * Which counter from the ops-dashboard summary to show beside this item.
   * Badges are "currently open" counts, not an inbox — there is deliberately
   * no read state (design/05 §5.3), so no notifications table is needed.
   */
  badgeKey?: "tasks" | "teamSupport" | "finance" | "evaluations" | "accountRequests";
};

/**
 * 사이드바 한 줄 = 하는 일 하나(묶음). 묶음 안의 화면들은 위쪽 탭으로 오간다.
 *
 * 2026-12-19 사용자 요청: 메뉴 32개가 너무 많다 → "하는 일" 기준 8개로 묶었다.
 * 화면·주소는 그대로다(탭이 기존 주소를 가리킨다) — 즐겨찾기·검증 스토리·상세 링크가 안 깨진다.
 * 묶음은 그 안에 보이는 탭이 하나라도 있으면 보인다(탭마다 권한을 따로 건다 — 예: 「모집」 의
 * 「내 평가」 는 모집 권한이 없어도 평가자로 배정된 운영진에게 보여야 한다).
 *
 * 예전 IA(Home/Core/Ops/Growth/Content/System)에서 지운 항목과 그 이유(W8):
 *  - `/admin/members` — 사람 목록이 넷이 되어 정본이 흐려진다. 사람 디렉터리는 `/admin/people`.
 *  - `/admin/public-pages` — 게시 상태·SEO 메타 스키마가 없다. 본문 편집은 사이트 콘텐츠가 한다.
 *  - `/admin/integrations` — 자동 sync 는 설계 04 §8 의 비목표. 링크 기반 연동은 미디어/링크.
 *  - `/admin/settings` — 환경변수를 화면에 노출하는 건 보안 후퇴이고, 가시성 정책은 구조로 보장한다(ADR-001).
 *    (아래 「설정」 묶음은 그 설정 화면이 아니라 사이트 콘텐츠·태그·기록 화면을 모은 것이다.)
 * 되살리려면 그 근거부터 뒤집어야 한다. 화면 없는 탭은 넣지 않는다.
 */
export type NavHub = {
  key: string;
  label: string;
  icon: LucideIcon;
  tabs: NavItem[];
};

export const ADMIN_HUBS: NavHub[] = [
  {
    key: "home",
    label: "홈",
    icon: LayoutDashboard,
    tabs: [
      { href: "/admin", label: "오늘", icon: LayoutDashboard },
      { href: "/admin/ops-dashboard", label: "운영 대시보드", icon: Gauge, badgeKey: "teamSupport" },
    ],
  },
  {
    key: "recruit",
    label: "모집",
    icon: UserPlus,
    tabs: [
      { href: "/admin/recruitments", label: "공고", icon: UserPlus, requiredOpsRole: "recruiting" },
      { href: "/admin/applications", label: "지원서", icon: FileText, requiredOpsRole: "recruiting" },
      // 평가자로 배정된 운영진이 갈 곳. 평가 목록은 멘토와 같이 쓰는 화면이라 권한을 걸지 않는다
      // (`/evaluator/*` 에 requireOpsRole 을 붙이지 않는다 — 배정된 사람은 누구나 평가).
      { href: "/admin/evaluations", label: "내 평가", icon: ClipboardCheck, badgeKey: "evaluations" },
      { href: "/admin/interviews", label: "면접", icon: Mic, requiredOpsRole: "recruiting" },
    ],
  },
  {
    key: "cohort",
    label: "기수 운영",
    icon: Users,
    tabs: [
      { href: "/admin/cohorts", label: "기수", icon: Users },
      { href: "/admin/students", label: "학생", icon: GraduationCap },
      { href: "/admin/projects", label: "팀 프로젝트", icon: FolderKanban },
      { href: "/admin/team-status", label: "팀 상태", icon: LayoutGrid },
      // 출석 입력은 모임 상세 안이고, 「출석 집계」 는 기수 단위 집계다(특정 모임에 속하지 않는 질문).
      { href: "/admin/sessions", label: "모임", icon: CalendarDays },
      { href: "/admin/attendance", label: "출석 집계", icon: ClipboardList },
      { href: "/admin/assignments", label: "과제", icon: ClipboardList },
      { href: "/admin/announcements", label: "공지", icon: Megaphone },
      { href: "/admin/studies", label: "스터디", icon: BookOpen },
      { href: "/admin/programs", label: "프로그램", icon: FolderKanban },
    ],
  },
  {
    key: "growth",
    label: "성장 기록",
    icon: Activity,
    tabs: [
      { href: "/admin/activity-records", label: "활동 기록", icon: Activity },
      { href: "/admin/artifacts", label: "산출물", icon: Package },
      { href: "/admin/feedback", label: "피드백", icon: MessageSquare },
      { href: "/admin/reports", label: "리포트", icon: BarChart3 },
    ],
  },
  {
    key: "ops",
    label: "운영진 업무",
    icon: Briefcase,
    tabs: [
      // 운영진이 함께 하는 일 한 덩어리(모집 홍보·정기모임 …) — 할 일은 작업 보드에도 뜬다(설계 09).
      { href: "/admin/ops-projects", label: "운영 프로젝트", icon: Briefcase },
      { href: "/admin/tasks", label: "작업 보드", icon: CheckSquare, badgeKey: "tasks" },
      { href: "/admin/meetings", label: "회의록", icon: CalendarCheck },
      { href: "/admin/documents", label: "문서", icon: FileStack },
      // 연락처록 탭은 없앴다(2026-12-19 사용자 결정: 따로 볼 일이 없고, 필요하면 문서로 쓴다).
      // 현황표의 대상 명부(contacts)는 안에서만 쓴다.
    ],
  },
  {
    key: "people",
    label: "사람",
    icon: UserSquare2,
    tabs: [
      // 계정·권한·공개 프로필·평가 + 가입 신청(총괄). 배지 = 검토 중인 가입 신청(총괄에게만).
      { href: "/admin/people", label: "사람", icon: UserSquare2, badgeKey: "accountRequests" },
    ],
  },
  {
    key: "finance",
    label: "재정",
    icon: Wallet,
    tabs: [{ href: "/admin/finance", label: "재정", icon: Wallet, requiredOpsRole: "finance", badgeKey: "finance" }],
  },
  {
    key: "settings",
    label: "설정 · 기록",
    icon: Settings,
    tabs: [
      { href: "/admin/site-content", label: "사이트 문구", icon: FileEdit },
      { href: "/admin/media", label: "미디어 / 링크", icon: ImageIcon },
      { href: "/admin/tags", label: "태그", icon: Tags },
      // 무엇을 보냈는지(메일·디스코드) — 보내는 두 역할이 같이 본다.
      { href: "/admin/mail-templates", label: "메일 문구", icon: Mail },
      { href: "/admin/communications", label: "발송 이력", icon: Send, requiredAnyOpsRole: ["recruiting", "community"] },
      { href: "/admin/audit-logs", label: "감사 로그", icon: ScrollText, requiredOpsRole: "system" },
    ],
  },
];

function tabVisible(item: NavItem, opsRoles: readonly string[] | null | undefined) {
  return (
    (!item.requiredOpsRole || hasOpsRole(opsRoles, item.requiredOpsRole)) &&
    (!item.requiredAnyOpsRole || item.requiredAnyOpsRole.some((c) => hasOpsRole(opsRoles, c)))
  );
}

/** 이 사람에게 보이는 묶음과 탭. 보이는 탭이 없는 묶음은 뺀다. */
export function visibleHubs(opsRoles: readonly string[] | null | undefined): NavHub[] {
  return ADMIN_HUBS.map((h) => ({ ...h, tabs: h.tabs.filter((t) => tabVisible(t, opsRoles)) })).filter(
    (h) => h.tabs.length > 0,
  );
}

/** 지금 주소가 속한 묶음·탭(상세 화면은 접두어로 부모 탭에 붙는다). 가장 긴 주소가 이긴다. */
export function locateHub(
  hubs: NavHub[],
  path: string,
  isActive: (path: string, href: string) => boolean,
): { hub: NavHub; tab: NavItem } | null {
  let best: { hub: NavHub; tab: NavItem } | null = null;
  for (const hub of hubs) {
    for (const tab of hub.tabs) {
      if (isActive(path, tab.href) && (!best || tab.href.length > best.tab.href.length)) best = { hub, tab };
    }
  }
  return best;
}

