import { Switch, Route, Redirect, Router as WouterRouter, useLocation } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import { page } from "@/lib/lazy-page";
import { PageLoadBoundary } from "@/components/PageLoadBoundary";
import NotFound from "@/pages/not-found";
const StudentLayout = page(() => import("@/components/layout/StudentLayout").then((m) => ({ default: m.StudentLayout })));
const MentorLayout = page(() => import("@/components/layout/MentorLayout").then((m) => ({ default: m.MentorLayout })));
const EvaluatorLayout = page(() => import("@/components/layout/EvaluatorLayout").then((m) => ({ default: m.EvaluatorLayout })));
const AdminLayout = page(() => import("@/components/layout/AdminLayout").then((m) => ({ default: m.AdminLayout })));

const Home = page(() => import("@/pages/home"));
const About = page(() => import("@/pages/about"));
const Program = page(() => import("@/pages/program"));
const Faq = page(() => import("@/pages/faq"));
const Recruit = page(() => import("@/pages/recruit"));
const Apply = page(() => import("@/pages/apply"));
const ApplySuccess = page(() => import("@/pages/apply-success"));
const MyApplication = page(() => import("@/pages/my-application"));
const Join = page(() => import("@/pages/join"));

const AdminLogin = page(() => import("@/pages/admin/login"));
const AdminDashboard = page(() => import("@/pages/admin/dashboard"));
const AdminApplications = page(() => import("@/pages/admin/applications"));
const AdminRecruitments = page(() => import("@/pages/admin/recruitments"));
const AdminOpsProjects = page(() => import("@/pages/admin/ops-projects"));
const AdminOpsProjectDetail = page(() => import("@/pages/admin/ops-project-detail"));
const AdminApplicationDetail = page(() => import("@/pages/admin/application-detail"));
const AdminStudents = page(() => import("@/pages/admin/students"));
const AdminStudentDetail = page(() => import("@/pages/admin/student-detail"));
const AdminCohorts = page(() => import("@/pages/admin/cohorts"));
const AdminPrograms = page(() => import("@/pages/admin/programs"));
const AdminSessions = page(() => import("@/pages/admin/sessions"));
const AdminSessionAttendance = page(() => import("@/pages/admin/session-attendance"));
const AdminAssignments = page(() => import("@/pages/admin/assignments"));
const AdminAssignmentDetail = page(() => import("@/pages/admin/assignment-detail"));
const AdminAnnouncements = page(() => import("@/pages/admin/announcements"));
const AdminActivityRecords = page(() => import("@/pages/admin/activity-records"));
const AdminProjects = page(() => import("@/pages/admin/projects"));
const AdminProjectDetail = page(() => import("@/pages/admin/project-detail"));
const AdminArtifacts = page(() => import("@/pages/admin/artifacts"));
const AdminFeedback = page(() => import("@/pages/admin/feedback"));
const AdminTags = page(() => import("@/pages/admin/tags"));
const AdminStudentTimeline = page(() => import("@/pages/admin/student-timeline"));
const AdminStudentReport = page(() => import("@/pages/admin/student-report"));
const AdminCohortSummary = page(() => import("@/pages/admin/cohort-summary"));
const AdminSiteContent = page(() => import("@/pages/admin/site-content"));

const EvaluatorDashboard = page(() => import("@/pages/evaluator/dashboard"));
const EvaluatorApplicationDetail = page(() => import("@/pages/evaluator/application-detail"));
const MentorInterviewTimes = page(() => import("@/pages/mentor/interview-times"));
const MentorEvaluations = page(() => import("@/pages/mentor/evaluations"));
const EvaluatorRedirectList = page(() => import("@/pages/evaluator/redirect").then((m) => ({ default: () => <m.EvaluatorRedirect /> })));
const EvaluatorRedirectDetail = page(() => import("@/pages/evaluator/redirect").then((m) => ({ default: () => <m.EvaluatorRedirect detail /> })));

const MentorDashboard = page(() => import("@/pages/mentor/dashboard"));
const MentorTeams = page(() => import("@/pages/mentor/teams"));
const MentorProjectDetail = page(() => import("@/pages/mentor/project-detail"));
const MentorFeedback = page(() => import("@/pages/mentor/feedback"));
const MentorProfile = page(() => import("@/pages/mentor/profile"));

const StudentLogin = page(() => import("@/pages/student/login"));
const StudentDashboard = page(() => import("@/pages/student/dashboard"));
const StudentSessions = page(() => import("@/pages/student/sessions"));
const StudentAssignments = page(() => import("@/pages/student/assignments"));
const StudentAssignmentDetail = page(() => import("@/pages/student/assignment-detail"));
const StudentAnnouncements = page(() => import("@/pages/student/announcements"));
const StudentAttendance = page(() => import("@/pages/student/attendance"));
const StudentTimeline = page(() => import("@/pages/student/timeline"));
const StudentProjects = page(() => import("@/pages/student/projects"));
const StudentProjectDetail = page(() => import("@/pages/student/project-detail"));
const StudentArtifacts = page(() => import("@/pages/student/artifacts"));
const StudentStudies = page(() => import("@/pages/student/studies"));
const StudentStudyDetail = page(() => import("@/pages/student/study-detail"));
const StudentReflections = page(() => import("@/pages/student/reflections"));
const StudentFeedback = page(() => import("@/pages/student/feedback"));
const StudentReportPage = page(() => import("@/pages/student/report"));
const ActivatePage = page(() => import("@/pages/activate"));
const PeoplePage = page(() => import("@/pages/people"));
const PersonDetailPage = page(() => import("@/pages/person-detail"));
const AdminPeople = page(() => import("@/pages/admin/people"));
const AdminMeetings = page(() => import("@/pages/admin/meetings"));
const AdminMeetingDetail = page(() => import("@/pages/admin/meeting-detail"));
const AdminTasks = page(() => import("@/pages/admin/tasks"));
const AdminFinance = page(() => import("@/pages/admin/finance"));
const AdminOpsDashboard = page(() => import("@/pages/admin/ops-dashboard"));
const AdminAuditLogs = page(() => import("@/pages/admin/audit-logs"));
const AdminCommunications = page(() => import("@/pages/admin/communications"));
const AdminMailTemplates = page(() => import("@/pages/admin/mail-templates"));
const AdminStudies = page(() => import("@/pages/admin/studies"));
const AdminTeamStatus = page(() => import("@/pages/admin/team-status"));
const AdminDocuments = page(() => import("@/pages/admin/documents"));
const AdminDocumentDetail = page(() => import("@/pages/admin/document-detail"));
const AdminMedia = page(() => import("@/pages/admin/media"));
const AdminInterviews = page(() => import("@/pages/admin/interviews"));
const AdminAttendance = page(() => import("@/pages/admin/attendance"));
const AdminReports = page(() => import("@/pages/admin/reports"));
const AdminSessionDetail = page(() => import("@/pages/admin/session-detail"));
const StudentProfilePage = page(() => import("@/pages/student/profile"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
});


/**
 * 현재 경로에 맞는 셸(레이아웃)을 고른다.
 *
 * 전에는 각 페이지가 저마다 <AdminLayout> 를 감쌌다. 그러면 화면을 옮길 때마다
 * 레이아웃이 통째로 리마운트되고, 사이드바에서 손으로 펼친 섹션이 매번 접혔다
 * (실측으로 확인). 셸을 Switch 바깥에 두면 같은 표면 안에서 이동할 때 레이아웃
 * 컴포넌트가 그대로 유지되고 안쪽 내용만 바뀐다.
 *
 * wouter 의 중첩 라우팅(`<Route path="/admin*">` 안에 Switch)을 쓰지 않는 이유:
 * 3.9 에서 `/admin/:rest*` 는 `/admin` 자체를 못 잡고, `/admin*` 은 하위 경로를
 * 못 잡았다(둘 다 실측). 어느 쪽이 base 를 거는지 문서만으로 확신할 수 없어서,
 * 라우트는 전부 평평한 절대 경로 그대로 두고 셸만 경로로 고른다. 라우팅 동작이
 * 한 줄도 안 바뀌므로 이 변경으로 깨질 경로가 없다.
 *
 * 로그인 화면은 셸 밖이다 — AdminLayout 이 인증을 확인하고 되돌려보내므로
 * 로그인 화면을 그 안에 넣으면 서로를 물고 늘어진다.
 */
const SHELLS: Array<{ prefix: string; except: string[]; Layout: React.ComponentType<{ children: React.ReactNode }> }> = [
  { prefix: "/admin", except: ["/admin/login"], Layout: AdminLayout },
  { prefix: "/evaluator", except: [], Layout: EvaluatorLayout },
  { prefix: "/mentor", except: [], Layout: MentorLayout },
  { prefix: "/student", except: ["/student/login"], Layout: StudentLayout },
];

function Passthrough({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

function shellFor(location: string) {
  for (const { prefix, except, Layout } of SHELLS) {
    if (except.includes(location)) continue;
    if (location === prefix || location.startsWith(prefix + "/")) return Layout;
  }
  return Passthrough;
}

function PageLoading() {
  return (
    <div className="flex justify-center py-16" role="status" aria-label="화면을 불러오는 중">
      <Loader2 className="animate-spin text-muted-foreground" />
    </div>
  );
}

function Router() {
  const [location] = useLocation();
  const Shell = shellFor(location);

  // Suspense 가 둘이다. 안쪽(셸 안)은 화면 조각을 받는 동안 내용 칸만 대기 표시로
  // 바꾼다 — 바깥 하나만 두면 화면을 옮길 때마다 레이아웃까지 대기 화면으로 바뀌어,
  // 셸을 Switch 밖에 둔 이유(사이드바 상태 유지)가 깨진다. 바깥은 셸(레이아웃) 조각을
  // 처음 받을 때만 쓰인다. 셸 컴포넌트는 모듈 수준 상수라 한 번 받은 뒤에는 같은 표면
  // 안에서 다시 마운트되지 않는다.
  // 경계(PageLoadBoundary)도 같은 두 자리에 둔다. 조각을 끝내 못 받으면 빈 화면
  // 대신 안내가 뜨고, 안쪽 것은 셸을 남긴 채 내용 칸에만 뜬다.
  return (
    <PageLoadBoundary resetKey={location}>
    <Suspense fallback={<PageLoading />}>
    <Shell>
    <PageLoadBoundary resetKey={location}>
    <Suspense fallback={<PageLoading />}>
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/about" component={About} />
      <Route path="/program" component={Program} />
      <Route path="/faq" component={Faq} />
      <Route path="/recruit" component={Recruit} />
      <Route path="/apply" component={Apply} />
      <Route path="/apply/success" component={ApplySuccess} />
      <Route path="/my-application" component={MyApplication} />
      <Route path="/join" component={Join} />
      <Route path="/people" component={PeoplePage} />
      <Route path="/mentors" component={PeoplePage} />
      <Route path="/staff" component={PeoplePage} />
      <Route path="/members" component={PeoplePage} />
      <Route path="/people/:kind/:id" component={PersonDetailPage} />

      <Route path="/activate/:token" component={ActivatePage} />
      <Route path="/login" component={AdminLogin} />
      <Route path="/admin/login" component={AdminLogin} />
      <Route path="/admin" component={AdminDashboard} />
      <Route path="/admin/recruitments" component={AdminRecruitments} />
      <Route path="/admin/ops-projects" component={AdminOpsProjects} />
      <Route path="/admin/ops-projects/:id" component={AdminOpsProjectDetail} />
      {/* 연락처록 화면은 없앴다(2026-12-19 사용자 결정) — 대상 명부는 현황표가 안에서만 쓴다. */}
      <Route path="/admin/contacts"><Redirect to="/admin/ops-projects" replace /></Route>
      <Route path="/admin/applications" component={AdminApplications} />
      <Route path="/admin/applications/:id" component={AdminApplicationDetail} />
      {/* 사람 화면으로 합쳤다(2026-12-05). 옛 주소·즐겨찾기는 그리로 넘긴다. */}
      <Route path="/admin/evaluators"><Redirect to="/admin/people" replace /></Route>
      <Route path="/admin/students" component={AdminStudents} />
      <Route path="/admin/students/:id" component={AdminStudentDetail} />
      <Route path="/admin/cohorts" component={AdminCohorts} />
      <Route path="/admin/programs" component={AdminPrograms} />
      <Route path="/admin/sessions" component={AdminSessions} />
      <Route path="/admin/sessions/:id/attendance" component={AdminSessionAttendance} />
      <Route path="/admin/sessions/:id" component={AdminSessionDetail} />
      <Route path="/admin/assignments" component={AdminAssignments} />
      <Route path="/admin/assignments/:id" component={AdminAssignmentDetail} />
      <Route path="/admin/announcements" component={AdminAnnouncements} />
      <Route path="/admin/activity-records" component={AdminActivityRecords} />
      <Route path="/admin/projects" component={AdminProjects} />
      <Route path="/admin/projects/:id" component={AdminProjectDetail} />
      <Route path="/admin/artifacts" component={AdminArtifacts} />
      <Route path="/admin/feedback" component={AdminFeedback} />
      <Route path="/admin/tags" component={AdminTags} />
      <Route path="/admin/students/:id/timeline" component={AdminStudentTimeline} />
      <Route path="/admin/students/:id/report" component={AdminStudentReport} />
      <Route path="/admin/cohorts/:id/summary" component={AdminCohortSummary} />
      <Route path="/admin/site-content" component={AdminSiteContent} />
      <Route path="/admin/people" component={AdminPeople} />
      <Route path="/admin/meetings" component={AdminMeetings} />
      <Route path="/admin/meetings/:id" component={AdminMeetingDetail} />
      <Route path="/admin/tasks" component={AdminTasks} />
      <Route path="/admin/finance" component={AdminFinance} />
      <Route path="/admin/ops-dashboard" component={AdminOpsDashboard} />
      {/* 「모집 → 내 평가」 탭(2026-12-19). 평가 목록 화면을 운영진 틀 안에서 그대로 쓴다 — 멘토는 /evaluator. */}
      <Route path="/admin/evaluations" component={EvaluatorDashboard} />
      <Route path="/admin/evaluations/:id" component={EvaluatorApplicationDetail} />
      <Route path="/admin/audit-logs" component={AdminAuditLogs} />
      <Route path="/admin/communications" component={AdminCommunications} />
      <Route path="/admin/mail-templates" component={AdminMailTemplates} />
      <Route path="/admin/studies" component={AdminStudies} />
      <Route path="/admin/team-status" component={AdminTeamStatus} />
      <Route path="/admin/users"><Redirect to="/admin/people" replace /></Route>
      <Route path="/admin/roles"><Redirect to="/admin/people" replace /></Route>
      <Route path="/admin/documents" component={AdminDocuments} />
      <Route path="/admin/documents/:id" component={AdminDocumentDetail} />

      <Route path="/admin/media" component={AdminMedia} />
      <Route path="/admin/interviews" component={AdminInterviews} />
      <Route path="/admin/attendance" component={AdminAttendance} />
      <Route path="/admin/reports" component={AdminReports} />

      {/* 옛 평가 주소 → 역할에 맞는 틀 안의 평가(2026-12-19). */}
      <Route path="/evaluator" component={EvaluatorRedirectList} />
      <Route path="/evaluator/applications/:id" component={EvaluatorRedirectDetail} />

      <Route path="/mentor" component={MentorDashboard} />
      <Route path="/mentor/teams" component={MentorTeams} />
      <Route path="/mentor/projects/:id" component={MentorProjectDetail} />
      <Route path="/mentor/feedback" component={MentorFeedback} />
      <Route path="/mentor/profile" component={MentorProfile} />
      {/* 멘토 「평가」 — 지원서 평가와 면접 시간·면접관을 한곳에(2026-12-19). */}
      <Route path="/mentor/evaluations" component={MentorEvaluations} />
      <Route path="/mentor/evaluations/interviews" component={MentorInterviewTimes} />
      <Route path="/mentor/evaluations/applications/:id" component={EvaluatorApplicationDetail} />
      <Route path="/mentor/interview-times"><Redirect to="/mentor/evaluations/interviews" replace /></Route>

      <Route path="/student/login" component={StudentLogin} />
      <Route path="/student" component={StudentDashboard} />
      <Route path="/student/sessions" component={StudentSessions} />
      <Route path="/student/assignments" component={StudentAssignments} />
      <Route path="/student/assignments/:id" component={StudentAssignmentDetail} />
      <Route path="/student/announcements" component={StudentAnnouncements} />
      <Route path="/student/attendance" component={StudentAttendance} />
      <Route path="/student/timeline" component={StudentTimeline} />
      <Route path="/student/projects" component={StudentProjects} />
      <Route path="/student/projects/:id" component={StudentProjectDetail} />
      <Route path="/student/artifacts" component={StudentArtifacts} />
      <Route path="/student/studies" component={StudentStudies} />
      <Route path="/student/studies/:id" component={StudentStudyDetail} />
      <Route path="/student/reflections" component={StudentReflections} />
      <Route path="/student/feedback" component={StudentFeedback} />
      <Route path="/student/report" component={StudentReportPage} />
      <Route path="/student/profile" component={StudentProfilePage} />

      <Route component={NotFound} />
    </Switch>
    </Suspense>
    </PageLoadBoundary>
    </Shell>
    </Suspense>
    </PageLoadBoundary>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
