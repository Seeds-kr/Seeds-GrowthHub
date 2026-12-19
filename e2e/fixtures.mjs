/**
 * 검증 픽스처를 **운영 DB 사본** 위에 만든다. ops/verify.sh 가 사본을 띄운 뒤 부른다.
 *
 * 전에는 검증이 운영 DB 에 직접 돌았다. 그래서 픽스처 계정(test@·test-mentor@)과 팀이
 * 운영에 상주했고, 스토리가 돌 때마다 "스토리 주행…" 지원서·공지·과제가 운영 화면에
 * 쌓였다(2026-12-05 기준 지원서 169건 중 대부분). 운영 DB 를 비운 뒤로는 검증이 쓸
 * 계정이 없다 — 그래서 매번 사본에 여기서 만든다.
 *
 * 앱 API 로만 만든다(SQL 직접 쓰기 없음). 그래야 만드는 길 자체가 앱의 실제 동작과
 * 같고, 스키마가 바뀌어도 여기가 먼저 깨져서 알 수 있다.
 *
 * 만드는 것:
 *   - 멘토 E2E_MENTOR_EMAIL, 학생 E2E_STUDENT_EMAIL (비밀번호는 env)
 *     학생은 실제 길대로 지원 → 합격 → 학생 전환으로 만든다.
 *   - 기수 1·프로그램 1, 학생을 기수에 넣는다.
 *   - 팀 둘: "검증 팀 A"(학생 팀원 + 멘토) · "검증 팀 B"(멘토 없음 — M4 "담당 아닌 팀")
 *
 * 이미 있으면 건너뛴다(같은 사본에 두 번 돌려도 된다).
 */
const BASE = (process.env.E2E_BASE_URL ?? "").replace(/\/$/, "") + "/api";
const need = (k) => {
  const v = process.env[k];
  if (!v) throw new Error(`${k} 가 비어 있다`);
  return v;
};
const ADMIN = { email: need("E2E_ADMIN_EMAIL"), password: need("E2E_ADMIN_PASSWORD") };
const MENTOR = { email: need("E2E_MENTOR_EMAIL").toLowerCase(), password: need("E2E_MENTOR_PASSWORD") };
const STUDENT = { email: need("E2E_STUDENT_EMAIL").toLowerCase(), password: need("E2E_STUDENT_PASSWORD") };

let cookie = "";
async function call(method, path, body) {
  const r = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = r.headers.getSetCookie?.() ?? [];
  if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
  const text = await r.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, json };
}
async function ok(method, path, body, accept = [200, 201]) {
  const r = await call(method, path, body);
  if (!accept.includes(r.status)) {
    throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`);
  }
  return r.json;
}
const log = (m) => console.log(`[fixtures] ${m}`);

await ok("POST", "/admin/login", ADMIN);

// 기수·프로그램
const cohorts = (await ok("GET", "/admin/cohorts")).items ?? [];
let cohort = cohorts.find((c) => c.name === "검증 기수");
if (!cohort) cohort = await ok("POST", "/admin/cohorts", { name: "검증 기수", status: "active" });
const programs = (await ok("GET", `/admin/programs?cohortId=${cohort.id}`)).items ?? [];
let program = programs.find((p) => p.name === "검증 프로그램");
if (!program) program = await ok("POST", "/admin/programs", { cohortId: cohort.id, name: "검증 프로그램", status: "active" });
log(`기수 #${cohort.id} · 프로그램 #${program.id}`);

// 모집 공고 — 지원은 열린 공고에만 들어간다(설계 08). 학생 픽스처도, 스토리 A2 도 지원으로 만든다.
const recs = (await ok("GET", "/admin/recruitments")).items ?? [];
let rec = recs.find((r) => r.title === "검증 모집");
if (!rec) rec = await ok("POST", "/admin/recruitments", { title: "검증 모집", cohortId: cohort.id });
if (!rec.accepting) await ok("PATCH", `/admin/recruitments/${rec.id}`, { status: "open", opensAt: null, closesAt: null });
log(`모집 #${rec.id}(열림 · 합격자 → 검증 기수)`);

// 계정
const users = (await ok("GET", "/admin/users")).items ?? [];
let mentor = users.find((u) => u.email === MENTOR.email);
if (!mentor) {
  // 실제 길대로: 사람 화면의 "사람 추가" 처럼 프로필을 만들고 거기서 계정을 만든다(멘토 '내 프로필' 이
  // 프로필을 전제한다). 계정은 로그인 링크로 생기므로 검증용 비밀번호는 그 뒤에 넣는다.
  const prof = await ok("POST", "/admin/people", { kind: "mentor", name: "검증 멘토", isPublic: false, tags: [], displayOrder: 0 });
  const acct = await ok("POST", `/admin/people/${prof.id}/create-account`, { email: MENTOR.email, role: "mentor" });
  await ok("PATCH", `/admin/users/${acct.userId}`, { password: MENTOR.password, isActive: true });
  mentor = { id: acct.userId };
}
log(`멘토 #${mentor.id}`);

let student = ((await ok("GET", "/admin/students")).items ?? []).find((s) => s.email === STUDENT.email);
if (!student) {
  // 지원하며 계정이 생기고(설계 10 §2) 응답이 그 지원자로 로그인시킨다 — 운영진 쿠키를 지켰다가 되돌린다.
  // 학생 비밀번호는 여기서 정한 것이 그대로 학생 계정 비밀번호가 된다(전환 때 같은 계정을 쓴다).
  const adminCookie = cookie;
  const app = await ok("POST", "/applications", {
    password: STUDENT.password,
    name: "검증 학생", email: STUDENT.email, phone: "010-0000-0000", school: "검증학교", grade: "2학년",
    birthYear: 2006, interestArea: "웹", motivation: "검증 픽스처", experience: "검증 픽스처",
    problemAwareness: "검증 픽스처", expectation: "검증 픽스처", privacyConsent: true,
    // 공고를 꼭 지정한다. 운영 사본에 진짜 열린 공고가 있으면 열린 공고가 둘이 되고,
    // 지정하지 않은 지원은 409 recruitment_required 로 막힌다(2026-12-19 새벽 검증 실패).
    recruitmentId: rec.id,
  });
  cookie = adminCookie;
  await ok("PATCH", `/admin/applications/${app.id}/final-decision`, { finalDecision: "accepted", reason: "검증 픽스처" });
  student = await ok("POST", `/admin/applications/${app.id}/convert-to-student`, { password: STUDENT.password });
}
log(`학생 #${student.id}`);
await ok("POST", `/admin/students/${student.id}/cohorts`, { cohortId: cohort.id }, [200, 201, 409]);

// 팀
const projects = (await ok("GET", "/admin/projects")).items ?? [];
let teamA = projects.find((p) => p.title === "검증 팀 A");
if (!teamA) teamA = await ok("POST", "/admin/projects", { cohortId: cohort.id, programId: program.id, title: "검증 팀 A", status: "in_progress" });
let teamB = projects.find((p) => p.title === "검증 팀 B");
if (!teamB) teamB = await ok("POST", "/admin/projects", { cohortId: cohort.id, programId: program.id, title: "검증 팀 B", status: "in_progress" });
await ok("POST", `/admin/projects/${teamA.id}/members`, { studentId: student.id, role: "팀원" }, [200, 201, 409]);
await ok("POST", `/admin/projects/${teamA.id}/mentors`, { mentorUserId: mentor.id, roleLabel: "기술 멘토" }, [200, 201, 409]);
log(`팀 A #${teamA.id}(학생+멘토) · 팀 B #${teamB.id}(멘토 없음)`);

// 운영 태스크 하나 — run.mjs 의 끌어 옮기기 검사가 카드 하나를 필요로 한다.
const tasks = await ok("GET", "/admin/ops-tasks");
const taskItems = Array.isArray(tasks) ? tasks : tasks.items ?? [];
if (!taskItems.some((t) => t.title === "검증 작업")) await ok("POST", "/admin/ops-tasks", { title: "검증 작업" });

// 학생 공개 프로필 — 학생이 "내 프로필" 을 처음 열 때 만들어진다(GET /student/profile).
// 실제 학생은 사진을 올리기 전에 반드시 그 화면을 열므로, 같은 길로 만든다(S9).
cookie = "";
await ok("POST", "/admin/login", STUDENT);
await ok("GET", "/student/profile");
log("운영 태스크 1 · 학생 프로필");
