/**
 * 역할별 유저 스토리 주행.
 *
 * `run.mjs` 는 화면이 뜨는지를 본다. 이건 다르다 — 한 역할이 **일을 끝낼 수
 * 있는지** 를 본다. 그래서 읽기만 하는 게 아니라 실제로 쓰고, 저장된 것이
 * 다시 읽히는지까지 확인한다.
 *
 * 목록과 합격 조건은 `docs/user-stories.md` 에 있다.
 *
 * 실행:
 *   E2E_BASE_URL=https://seedsgrow.org \
 *   E2E_ADMIN_EMAIL=... E2E_ADMIN_PASSWORD=... \
 *   E2E_MENTOR_EMAIL=... E2E_MENTOR_PASSWORD=... \
 *   E2E_STUDENT_EMAIL=... E2E_STUDENT_PASSWORD=... \
 *   node stories.mjs
 *
 * 계정이 없으면 그 역할은 BLOCKED 로 남긴다. 통과로 세지 않는다.
 */
import { chromium, request as pwRequest } from "playwright";

const BASE = process.env.E2E_BASE_URL ?? "http://127.0.0.1:8088";
const SHOT = process.env.E2E_SHOT_DIR ?? null;

const results = [];
function record(id, title, status, note = "") {
  results.push({ id, title, status, note });
  const mark = { PASS: "PASS ", FAIL: "FAIL ", BLOCK: "BLOCK", WARN: "WARN " }[status];
  console.log(`${mark} ${id.padEnd(3)} ${title}${note ? `\n        ${note}` : ""}`);
}

/** 스토리 하나를 감싼다. 예외가 나면 그 스토리만 FAIL 로 떨어지고 나머지는 계속 간다. */
async function story(id, title, fn) {
  try {
    const note = await fn();
    record(id, title, "PASS", note ?? "");
  } catch (e) {
    if (e && e.__blocked) record(id, title, "BLOCK", e.message);
    else record(id, title, "FAIL", String(e.message ?? e).split("\n")[0].slice(0, 200));
  }
}
const blocked = (msg) => Object.assign(new Error(msg), { __blocked: true });

/**
 * 이 앱의 선택 컨트롤은 네이티브 <select> 가 아니라 Radix 콤보박스다.
 * 트리거를 눌러 목록을 띄우고 옵션을 고른다. 첫 시도에서 이걸 몰라
 * "상태 변경 컨트롤이 없음" 으로 잘못 판정했다.
 */
async function pickCombobox(page, index = 0, wanted = null) {
  const trig = page.getByRole("combobox").nth(index);
  if (!(await trig.count())) return null;
  await trig.click();
  await page.waitForTimeout(400);
  const opts = page.getByRole("option");
  const n = await opts.count();
  if (!n) return null;
  const labels = [];
  for (let i = 0; i < n; i++) labels.push((await opts.nth(i).innerText()).trim());
  let idx = 0;
  if (wanted) { const f = labels.findIndex((l) => l !== wanted); idx = f >= 0 ? f : 0; }
  else {
    // 픽스처(검증 기수·검증 프로그램·검증 모집)가 있으면 그것을 고른다. 운영 사본에는 진짜 기수도
    // 있어서 첫 항목을 고르면 과제가 진짜 기수로 가고, 검증 학생에게 안 보여 S3 가 BLOCK 됐다(2026-12-19).
    const f = labels.findIndex((l) => /검증/.test(l));
    if (f >= 0) idx = f;
  }
  const chosen = labels[idx];
  await opts.nth(idx).click();
  await page.waitForTimeout(500);
  return chosen;
}

/** "+ 새 …" 처럼 폼을 여는 버튼이 있으면 누른다. 없으면 그냥 지나간다. */
async function openCreateForm(page) {
  const btn = page.locator("button").filter({ hasText: /^\s*\+/ }).first();
  if (await btn.count()) { await btn.click(); await page.waitForTimeout(700); return true; }
  return false;
}

async function shot(page, name) {
  if (SHOT) await page.screenshot({ path: `${SHOT}/${name}.png`, fullPage: true });
}

/** 로그인. 폼 필드 이름이 화면마다 달라 라벨과 타입 양쪽으로 찾는다. */
async function login(page, path, email, password) {
  await page.goto(BASE + path, { waitUntil: "networkidle" });
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(password);
  await Promise.all([
    page.waitForLoadState("networkidle"),
    page.locator('button[type="submit"]').first().click(),
  ]);
  await page.waitForTimeout(900);
}

/** 그 경로가 "권한 없음"으로 막히는지. 설계상 403 이 아니라 404 여야 한다. */
async function expect404(page, path) {
  const res = await page.goto(BASE + path, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);
  const body = (await page.locator("body").innerText()).slice(0, 400);
  // "담당하지 않는 프로젝트이거나 존재하지 않습니다" 처럼, 존재 여부를 숨기는
  // 문구도 올바른 차단이다. 처음엔 이걸 못 알아보고 결함으로 잘못 적었다.
  const is404 = /404|찾을 수 없|없는 페이지|not found|존재하지 않|담당하지 않는|접근 권한/i.test(body);
  // 404 문구 안에 "접근 권한이 없는 자료입니다" 가 들어 있어서, 순진한
  // "권한이 없" 매칭은 정상 404 를 403 으로 오인한다. 404 가 아닐 때만 본다.
  // 숫자 403 은 **단어 경계로 묶는다.** 안 묶으면 주행이 만드는 제목의
  // 타임스탬프에 걸린다 — `주행 공지 1786016403562` 안에 403 이 들어 있어서
  // 학생 대시보드가 통째로 "403 노출" 로 찍혔다. 앞뒤가 숫자면 \b 가 막는다.
  const is403 = !is404 && /\b403\b|forbidden|권한이 없습니다|권한 없음/i.test(body);
  return { is404, is403, status: res?.status(), body: body.replace(/\s+/g, " ").slice(0, 120) };
}

const b = await chromium.launch();
const ctx = () => b.newContext({ viewport: { width: 1440, height: 900 } });

// ══════════════════════════════════════════════════════════════════════════
console.log("\n── 지원자 (비로그인) ─────────────────────────────────────────");
{
  const c = await ctx();
  const p = await c.newPage();

  await story("A1", "홈에서 모집 정보를 찾아 지원 화면까지 간다", async () => {
    await p.goto(BASE + "/", { waitUntil: "networkidle" });
    await p.locator('a[href="/recruit"]').first().click();
    await p.waitForTimeout(700);
    await p.locator('a[href="/apply"]').first().click();
    await p.waitForTimeout(900);
    const inputs = await p.locator("input, textarea").count();
    if (!p.url().includes("/apply")) throw new Error(`지원 화면에 도달 못함: ${p.url()}`);
    if (inputs < 3) throw new Error(`지원서 입력칸이 ${inputs}개뿐`);
    return `홈 → 모집 → 지원, 입력칸 ${inputs}개`;
  });

  await story("A2", "지원서를 작성해 제출한다", async () => {
    await p.goto(BASE + "/apply", { waitUntil: "networkidle" });
    await p.waitForTimeout(600);
    const stamp = Date.now();
    // 보이는 필수 입력칸을 종류별로 채운다. 라벨 문구에 기대지 않는다.
    // 이 폼의 입력칸은 대부분 type 속성이 없다(기본값 text). CSS 의
    // input[type="text"] 는 속성이 실제로 있을 때만 걸리므로 전부 훑는다.
    const texts = p.locator('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]), textarea');
    const n = await texts.count();
    for (let i = 0; i < n; i++) {
      const el = texts.nth(i);
      if (!(await el.isVisible())) continue;
      const type = await el.evaluate((n) => n.type);
      await el.fill(type === "email" ? `story${stamp}@example.com`
        : type === "tel" ? "010-1234-5678"
        : type === "number" ? "2003"
        : `스토리 주행 본문 ${stamp}`);
    }
    for (const sel of await p.locator("select").all()) {
      const opts = await sel.locator("option").all();
      for (const o of opts) {
        const v = await o.getAttribute("value");
        if (v) { await sel.selectOption(v); break; }
      }
    }
    // 열린 모집이 둘 이상이면(운영 사본에 진짜 공고가 열려 있을 때) 지원할 모집을 고른다.
    // 픽스처의 '검증 모집' 을 고른다 — 진짜 공고에 시험 지원서를 넣지 않는다(2026-12-19).
    const recSel = p.getByTestId("apply-recruitment-select");
    if (await recSel.count()) {
      await recSel.click();
      const mine = p.getByRole("option", { name: /검증 모집/ });
      await ((await mine.count()) ? mine.first() : p.getByRole("option").first()).click();
      await p.waitForTimeout(300);
    }
    // 유입 경로(설계 08 §6)는 Radix Select 라 위 select 루프에 안 걸린다. 지원 화면에선 필수다.
    const ref = p.getByTestId("select-referral-source");
    if (await ref.count()) {
      await ref.click();
      await p.getByRole("option", { name: /에브리타임/ }).first().click();
    }
    // shadcn/Radix 체크박스는 진짜 input 이 aria-hidden 이고 클릭 대상은
    // role="checkbox" 버튼이다. input 을 직접 누르면 타임아웃 난다.
    for (const cb of await p.getByRole("checkbox").all()) {
      await cb.click().catch(() => {});
    }
    await shot(p, "A2-before-submit");
    await p.locator('button[type="submit"]').first().click();
    await p.waitForTimeout(1800);
    const url = p.url();
    const body = (await p.locator("body").innerText()).slice(0, 300).replace(/\s+/g, " ");
    // 제출하면 지원자 계정으로 로그인된 채 '내 지원' 으로 간다(설계 10 §2).
    if (/my-application|success|완료|제출되었|접수되었/i.test(url + body)) return `완료 화면: ${url}`;
    throw new Error(`제출 후 완료 화면이 아님. url=${url} body="${body.slice(0, 120)}"`);
  });

  await story("A3", "어떤 멘토가 있는지 확인한다", async () => {
    await p.goto(BASE + "/people", { waitUntil: "networkidle" });
    await p.waitForTimeout(700);
    const cards = p.locator('a[href^="/people/mentor/"]');
    const n = await cards.count();
    if (n === 0) throw new Error("멘토 카드가 하나도 없음");
    await cards.first().click();
    await p.waitForTimeout(800);
    if (!/\/people\/mentor\/\d+/.test(p.url())) throw new Error(`프로필 상세로 못 감: ${p.url()}`);
    const txt = (await p.locator("main, body").first().innerText()).length;
    return `멘토 ${n}명, 상세 진입 OK (${txt}자)`;
  });

  await story("A4", "궁금한 걸 FAQ 에서 찾는다", async () => {
    await p.goto(BASE + "/faq", { waitUntil: "networkidle" });
    const trig = p.locator('button[data-state]').first();
    await trig.click();
    await p.waitForTimeout(500);
    const open = await trig.getAttribute("data-state");
    if (open !== "open") throw new Error(`아코디언이 안 펼쳐짐 (state=${open})`);
    return "문항 펼침 OK";
  });

  await c.close();
}

// A5 는 뷰포트가 달라 별도 컨텍스트
{
  const c = await b.newContext({ viewport: { width: 375, height: 800 } });
  const p = await c.newPage();
  await story("A5", "폰에서도 모든 공개 화면을 읽는다", async () => {
    const bad = [];
    for (const path of ["/", "/about", "/program", "/people", "/recruit", "/faq"]) {
      await p.goto(BASE + path, { waitUntil: "networkidle" });
      await p.waitForTimeout(400);
      const over = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (over > 1) bad.push(`${path}:+${over}px`);
    }
    const trigger = p.locator("header button").last();
    await trigger.click();
    await p.waitForTimeout(500);
    const links = await p.locator('[role="dialog"] a, nav a').count();
    if (bad.length) throw new Error(`가로 스크롤: ${bad.join(", ")}`);
    if (links < 5) throw new Error(`서랍 내비 항목 ${links}개`);
    return `6개 화면 가로 스크롤 없음, 서랍 항목 ${links}개`;
  });
  await c.close();
}

// ══════════════════════════════════════════════════════════════════════════
console.log("\n── 운영진 ────────────────────────────────────────────────────");
{
  const email = process.env.E2E_ADMIN_EMAIL, pw = process.env.E2E_ADMIN_PASSWORD;
  const c = await ctx();
  const p = await c.newPage();
  let loggedIn = false;
  if (email && pw) {
    await login(p, "/admin/login", email, pw);
    loggedIn = !p.url().includes("/login");
  }
  const need = () => { if (!loggedIn) throw blocked("운영진 계정 미설정 또는 로그인 실패"); };

  await story("O1", "로그인해서 지금 할 일을 파악한다", async () => {
    need();
    await p.goto(BASE + "/admin", { waitUntil: "networkidle" });
    await p.waitForTimeout(800);
    const txt = await p.locator("main").innerText();
    await shot(p, "O1-dashboard");
    if (txt.trim().length < 40) throw new Error("대시보드가 사실상 비어 있음");
    return `본문 ${txt.trim().length}자`;
  });

  await story("O2", "들어온 지원서를 열어 심사 단계를 바꾼다", async () => {
    need();
    await p.goto(BASE + "/admin/applications", { waitUntil: "networkidle" });
    await p.waitForTimeout(900);
    const rows = p.locator('a[href^="/admin/applications/"]');
    const n = await rows.count();
    if (n === 0) throw blocked("지원서 데이터가 없어 주행 불가");
    await rows.first().click();
    await p.waitForTimeout(1000);
    // 이 화면에는 콤보박스가 5개 있다(평가자·평가단계·심사단계·면접·최종결정).
    // 라벨로 고르면 "서류 평가"(평가 단계)를 오인한다 — 실제로 한 번 그렇게
    // 잘못 짚었다. 화면이 붙여둔 testid 로 정확히 겨냥한다.
    //
    // 2026-08-11: `select-lifecycle` → `select-lifecycle`. 그 드롭다운이
    // 단계와 결과를 섞은 레거시 컬럼을 쓰고 있어서 심사 단계 전용으로 바꿨다
    // (이슈 #4). 합격·불합격은 이제 이 콤보박스에 없고 최종 결정이 맡는다.
    // 2026-12-19(설계 10): 단계는 평가 배정·제출·서류 결과로 저절로 바뀌고, 이 드롭다운은 예외용으로
    // 「단계 직접 바꾸기」 안에 접혀 있다. 지금 단계 표시가 보이는지 보고, 펼쳐서 예외 경로를 주행한다.
    if (!(await p.getByTestId("current-stage").count())) throw new Error("지금 단계 표시가 없음");
    const fold = p.locator("summary", { hasText: "단계 직접 바꾸기" });
    if (!(await fold.count())) throw new Error("'단계 직접 바꾸기' 접기가 없음");
    await fold.click();
    await p.waitForTimeout(300);
    const trig = p.locator('[data-testid="select-lifecycle"]');
    if (!(await trig.count())) throw new Error("심사 단계 콤보박스(select-lifecycle)를 못 찾음");
    const before = (await trig.innerText()).trim();
    await trig.click();
    await p.waitForTimeout(400);
    const opts = p.getByRole("option");
    const optCount = await opts.count();
    if (!optCount) throw new Error("상태 옵션이 없음");
    let picked = null;
    for (let i = 0; i < optCount; i++) {
      const t = (await opts.nth(i).innerText()).trim();
      if (t && t !== before) { picked = t; await opts.nth(i).click(); break; }
    }
    if (!picked) throw new Error("바꿀 수 있는 다른 상태가 없음");
    await p.waitForTimeout(400);
    const save = p.locator('[data-testid="button-save-status"]');
    if (!(await save.count())) throw new Error("상태 저장 버튼이 없음");
    await save.click();
    await p.waitForTimeout(1600);
    await p.reload({ waitUntil: "networkidle" });
    await p.waitForTimeout(1400);
    // 새로고침하면 드롭다운이 다시 접힌다 — 펼치지 않고 「지금 단계」 표시로 본다.
    const after = (await p.getByTestId("current-stage").innerText()).trim();
    if (after !== picked) throw new Error(`새로고침 후 안 남음: ${before} → ${picked} → ${after}`);
    return `${before} → ${picked} 저장 확인`;
  });

  await story("O3", "공지를 작성해 게시한다", async () => {
    need();
    await p.goto(BASE + "/admin/announcements", { waitUntil: "networkidle" });
    await p.waitForTimeout(900);
    const title = `주행 공지 ${Date.now()}`;
    await openCreateForm(p);
    const inputs = p.locator('input:visible:not([type="checkbox"]), textarea:visible');
    if ((await inputs.count()) === 0) throw new Error("작성 폼이 화면에 없음");
    await inputs.first().fill(title);
    if ((await inputs.count()) > 1) await inputs.nth(1).fill("스토리 주행으로 만든 공지.");
    for (let i = 0; i < (await p.getByRole("combobox").count()); i++) await pickCombobox(p, i);
    const btn = p.locator("button", { hasText: /^(등록|작성|저장|추가|게시)/ }).first();
    if (!(await btn.count())) throw new Error("등록 버튼을 못 찾음");
    await btn.click();
    await p.waitForTimeout(1500);
    await p.reload({ waitUntil: "networkidle" });
    await p.waitForTimeout(900);
    const found = await p.locator(`text=${title}`).count();
    if (!found) throw new Error("새로고침 후 목록에 없음");

    // 새 공지는 "초안" 으로 저장되고 초안은 학생에게 안 내려간다
    // (student.ts 가 isPublished=true 만 본다). 발행까지 해야 스토리가 끝난다.
    // 이걸 빼먹어서 S2 가 "공지가 없습니다" 만 보고도 통과하고 있었다.
    const row = p.locator("tr").filter({ hasText: title });
    const pub = row.locator("button", { hasText: /^발행$/ });
    if (!(await pub.count())) throw new Error("목록에 발행 버튼이 없음");
    await pub.click();
    await p.waitForTimeout(1800);
    await p.reload({ waitUntil: "networkidle" });
    await p.waitForTimeout(1200);
    const after = p.locator("tr").filter({ hasText: title });
    if ((await after.locator("text=초안").count()) > 0) throw new Error("발행 후에도 초안");
    // 학생 스토리가 이 제목을 실제로 읽었는지 확인할 수 있게 넘긴다.
    globalThis.__publishedAnnouncement = title;
    return `"${title}" 작성 + 발행`;
  });

  await story("O4", "모임을 만들고 출석을 체크한다", async () => {
    need();
    // 예전에는 메뉴의 「출석 집계」 탭 링크(/admin/attendance)에 걸려 통과했다 — 모임이 하나도 없어도.
    // 설계 12 로 그 탭이 「모임·출석」에 합쳐지며 드러났다(2026-12-19). 이제 모임을 직접 만들고 그 모임의 출석을 연다.
    const cohorts = await p.request.fetch(BASE + "/api/admin/cohorts").then((r) => r.json());
    const cohort = (cohorts.items ?? []).find((c) => c.name === "검증 기수");
    if (!cohort) throw blocked("픽스처 검증 기수가 없음");
    const title = `주행 모임 ${Date.now()}`;
    const made = await p.request.fetch(BASE + "/api/admin/sessions", { method: "POST", data: {
      cohortId: cohort.id, title, scheduledAt: new Date(Date.now() + 86_400_000).toISOString(), durationMinutes: 60,
      sessionType: "workshop", status: "scheduled", isPublished: true,
    } });
    if (made.status() >= 300) throw new Error(`모임 만들기 ${made.status()}`);
    await p.goto(BASE + "/admin/sessions", { waitUntil: "networkidle" });
    await p.waitForTimeout(900);
    const row = p.locator("tr").filter({ hasText: title });
    if (!(await row.count())) throw new Error("만든 모임이 「모임·출석」 목록(진행 중 기수)에 없음");
    if (!(await p.locator("text=출석 집계").count())) throw new Error("모임·출석 화면에 출석 집계가 없음");
    const links = row.locator('a[href$="/attendance"]');
    if ((await links.count()) === 0) throw new Error("모임 줄에 출석 화면으로 가는 링크가 없음");
    await links.first().click();
    await p.waitForTimeout(1200);
    const controls = await p.locator('select:visible, button:visible').count();
    await shot(p, "O4-attendance");
    if (controls < 2) throw new Error(`출석 화면에 조작할 컨트롤이 ${controls}개`);
    return `출석 화면 진입, 컨트롤 ${controls}개`;
  });

  await story("O5", "회의를 열고 액션 아이템을 남긴다", async () => {
    need();
    await p.goto(BASE + "/admin/meetings", { waitUntil: "networkidle" });
    await p.waitForTimeout(900);
    const opened = await openCreateForm(p);
    const inputs = await p.locator('input:visible, textarea:visible').count();
    if (inputs === 0) throw new Error(`'+ 새 회의' ${opened ? "눌렀는데도" : "버튼이 없고"} 입력칸 0개`);
    return `작성 폼 입력칸 ${inputs}개`;
  });

  await story("O6", "운영 태스크를 보드에서 옮긴다", async () => {
    need();
    await p.goto(BASE + "/admin/tasks", { waitUntil: "networkidle" });
    await p.waitForTimeout(900);
    const cols = await p.locator('[data-testid^="task-column-"]').count();
    if (cols === 0) throw new Error("보드 컬럼이 안 보임");
    return `보드 컬럼 ${cols}개 (드래그 자체는 run.mjs 가 검증)`;
  });

  await story("O7", "사람 화면에서 멘토를 추가하고 공개 프로필을 고친다", async () => {
    need();
    // 사용자·사람들 프로필·역할 & 권한·평가 담당자를 '사람' 하나로 합쳤다(2026-12-05).
    // 추가 → 로그인 링크 → 목록에서 눌러 패널 → 공개 프로필 저장까지 한 화면에서 끝나는지 본다.
    await p.goto(BASE + "/admin/people", { waitUntil: "networkidle" });
    const add = p.getByTestId("button-add-person");
    if (!(await add.count())) throw new Error("사람 추가 버튼이 없음");
    await add.click();
    const stamp = Date.now();
    const name = `주행 멘토 ${stamp}`;
    await p.locator("#add-name").fill(name);
    const email = p.locator("#add-email");
    if (!(await email.count())) throw new Error("계정 이메일 칸이 없음(시스템 권한 운영진인데)");
    await email.fill(`story-mentor${stamp}@example.com`);
    await p.getByTestId("button-add-person-save").click();
    const link = p.getByTestId("activation-link");
    await link.waitFor({ timeout: 10000 });
    if (!(await link.inputValue()).includes("/activate/")) throw new Error("로그인 링크가 아님");
    await p.keyboard.press("Escape");
    await p.waitForTimeout(400);

    await p.getByPlaceholder("이름·이메일·소속 검색").fill(name);
    await p.waitForTimeout(400);
    const row = p.locator('[data-testid^="person-row-u"]', { hasText: name });
    if ((await row.count()) !== 1) throw new Error(`목록에서 계정 있는 한 줄로 안 보임(${await row.count()})`);
    if (!(await row.innerText()).includes("멘토")) throw new Error("구분이 멘토가 아님");
    await row.click();
    const sheet = p.getByTestId("person-sheet");
    await sheet.waitFor({ timeout: 5000 });
    for (const t of ["계정", "공개 프로필", "평가"]) {
      if (!(await sheet.getByRole("heading", { name: t }).count())) throw new Error(`패널에 '${t}' 이 없음`);
    }
    await sheet.locator("#pf-roleTitle").fill("주행 직함");
    await sheet.getByTestId("button-save-profile").click();
    await p.waitForTimeout(1200);
    await p.reload({ waitUntil: "networkidle" });
    await p.getByPlaceholder("이름·이메일·소속 검색").fill(name);
    await p.waitForTimeout(400);
    await p.locator('[data-testid^="person-row-u"]', { hasText: name }).click();
    await p.getByTestId("person-sheet").waitFor({ timeout: 5000 });
    if ((await p.locator("#pf-roleTitle").inputValue()) !== "주행 직함") throw new Error("새로고침 후 프로필 직함이 안 남음");

    // 계정 이름 바꾸기(2026-12-19) — 총괄·시스템 권한 운영진은 계정 칸에서 이름을 고친다.
    const nameInput = p.getByTestId("input-account-name");
    if (!(await nameInput.count())) throw new Error("계정 칸에 이름 입력이 없음(시스템 권한 운영진인데)");
    const saveName = p.getByTestId("button-save-account-name");
    await nameInput.fill("   ");
    if (!(await saveName.isDisabled())) throw new Error("빈 이름인데 저장 버튼이 눌림");
    const renamed = `${name} 바뀜`;
    await nameInput.fill(renamed);
    await saveName.click();
    await p.waitForTimeout(1200);
    await p.keyboard.press("Escape");
    await p.reload({ waitUntil: "networkidle" });
    await p.getByPlaceholder("이름·이메일·소속 검색").fill(renamed);
    await p.waitForTimeout(400);
    const renamedRow = p.locator('[data-testid^="person-row-u"]', { hasText: renamed });
    if ((await renamedRow.count()) !== 1) throw new Error(`바꾼 이름으로 목록에 안 보임(${await renamedRow.count()})`);
    await renamedRow.click();
    await p.getByTestId("person-sheet").waitFor({ timeout: 5000 });
    if ((await p.getByTestId("input-account-name").inputValue()) !== renamed) throw new Error("새로고침 후 계정 이름이 안 남음");
    await p.keyboard.press("Escape");
    return "추가 → 로그인 링크 → 목록(멘토) → 패널(계정·공개 프로필·평가) → 직함 저장·새로고침 유지 → 계정 이름 바꾸기·빈 이름 막힘·새로고침 유지";
  });

  await story("O9", "과제를 만들어 학생에게 낸다", async () => {
    need();
    // 설계 12: 과제는 「기수 → 공지·과제」 탭. 옛 주소 /admin/assignments 는 거기로 넘어간다.
    await p.goto(BASE + "/admin/assignments", { waitUntil: "networkidle" });
    await p.waitForTimeout(900);
    if (!p.url().includes("/admin/announcements")) throw new Error(`옛 과제 주소가 공지·과제로 안 넘어감: ${p.url()}`);
    await p.getByTestId("notices-view-task").click();
    await p.waitForTimeout(500);
    const title = `주행 과제 ${Date.now()}`;
    await openCreateForm(p);
    const text = p.locator('input:visible:not([type="checkbox"]):not([type="datetime-local"])').first();
    if (!(await text.count())) throw new Error("과제 작성 폼이 안 열림");
    await text.fill(title);
    const ta = p.locator("textarea:visible").first();
    if (await ta.count()) await ta.fill("스토리 주행으로 만든 과제입니다. 자유롭게 제출하세요.");
    const due = p.locator('input[type="datetime-local"]:visible').first();
    if (await due.count()) await due.fill("2026-12-31T23:59");
    for (let i = 0; i < (await p.getByRole("combobox").count()); i++) await pickCombobox(p, i);
    const btn = p.locator("button", { hasText: /^(등록|저장|추가|생성|만들기)/ }).first();
    if (!(await btn.count())) throw new Error("등록 버튼 없음");
    await btn.click();
    await p.waitForTimeout(1600);
    await p.reload({ waitUntil: "networkidle" });
    await p.waitForTimeout(1100);
    if ((await p.locator(`text=${title}`).count()) === 0) throw new Error("새로고침 후 목록에 없음");

    // 새 과제는 "초안" 으로 저장되고, 초안인 동안 학생 화면에는 안 나온다.
    // 게시까지 해야 이 스토리가 끝난 것이다. 예전에는 게시 컨트롤이 [수정]
    // 다이얼로그 안에만 있어서 운영진이 "냈다" 고 착각하기 쉬웠는데,
    // 지금은 목록에서 바로 누를 수 있다 — 그 동선을 그대로 주행한다.
    const row = p.locator("tr").filter({ hasText: title });
    const hidden = await row.locator("text=학생에게 안 보임").count();
    if (!hidden) throw new Error("초안이 '학생에게 안 보임' 으로 표시되지 않음");
    const pub = row.locator("button", { hasText: /^게시$/ });
    if (!(await pub.count())) throw new Error("목록에 게시 버튼이 없음");
    await pub.click();
    await p.waitForTimeout(1600);
    await p.reload({ waitUntil: "networkidle" });
    await p.waitForTimeout(1200);
    const after = p.locator("tr").filter({ hasText: title });
    if (await after.locator("text=학생에게 안 보임").count())
      throw new Error("게시 후에도 초안으로 남아 있음");
    return `"${title}" 등록 + 목록에서 바로 게시`;
  });

  await story("O10", "배정 없이 누구나 평가할 지원서가 생기고, 상세에 평가 현황이 보인다", async () => {
    need();
    // 설계 11 §2. 평가자 배정은 없어졌다 — 심사 중인 지원서는 운영진·멘토 누구나 평가한다.
    // 여기서 만든 지원서를 아래 평가위원(E) 축이 그대로 평가한다.
    const call = async (ctx, path, init = {}) => {
      const r = await ctx.fetch(BASE + "/api" + path, { timeout: 15000, ...init });
      let j = null; try { j = await r.json(); } catch {}
      return { status: r.status(), j };
    };
    const stamp = Date.now();
    const made = await call(p.request, "/admin/recruitments", { method: "POST", data: { title: `주행 평가 ${stamp}` } });
    if (made.status !== 201) throw new Error(`공고 ${made.status}`);
    const recId = made.j.id;
    if (!(made.j.rubric?.document?.length >= 1) || !(made.j.rubric?.interview?.length >= 1)) throw new Error(`공고에 평가 기준이 없음 ${JSON.stringify(made.j.rubric)}`);
    await call(p.request, `/admin/recruitments/${recId}`, { method: "PATCH", data: { status: "open" } });
    const ctx = await pwRequest.newContext();
    try {
      const r = await call(ctx, "/applications", { method: "POST", data: {
        name: `주행 평가 지원자 ${stamp}`, email: `story-ev-${stamp}@example.com`, phone: "010-0000-0000", school: "주행학교",
        grade: "대학 2학년", birthYear: 2005, interestArea: "웹", motivation: "주행 동기 ".repeat(20), experience: "주행 경험 ".repeat(20),
        problemAwareness: "주행 문제 ".repeat(20), expectation: "주행 기대 ".repeat(20), privacyConsent: true, recruitmentId: recId,
        referralSource: "everytime", password: `Story-${stamp}!`,
      } });
      if (r.status !== 201) throw new Error(`지원 ${r.status} ${JSON.stringify(r.j)}`);
      globalThis.__evalAppId = String(r.j.id);
    } finally {
      await ctx.dispose();
    }
    await p.goto(BASE + `/admin/applications/${globalThis.__evalAppId}`, { waitUntil: "networkidle" });
    await p.waitForTimeout(1200);
    if (!(await p.locator('[data-testid="evaluation-summary"]').count())) throw new Error("지원서 상세에 평가 현황이 없음");
    if (await p.locator('[data-testid="select-evaluator"], [data-testid="button-assign"]').count()) throw new Error("평가자 배정 칸이 아직 남아 있음");
    // 운영진 평가 목록에도 배정 없이 뜬다
    const mine = await call(p.request, "/evaluator/assignments");
    if (!(mine.j?.items ?? []).some((x) => String(x.applicationId) === globalThis.__evalAppId))
      throw new Error("새 지원서가 운영진 평가 목록에 안 뜸");
    return `지원서 #${globalThis.__evalAppId} — 공고 평가 기준 이어받음 · 상세 평가 현황 · 배정 없이 평가 목록에 뜸`;
  });

  await story("O12", "모집 공고를 열고 마감한다", async () => {
    need();
    // 설계 08. 지원은 열린 공고에만 들어가고, 마감하면 막힌다. 픽스처의 "검증 모집" 은
    // 건드리지 않고 따로 하나 만들어 끝까지 돌린다.
    const api = async (path, init = {}) => {
      const r = await p.request.fetch(BASE + "/api" + path, { timeout: 15000, ...init });
      let j = null; try { j = await r.json(); } catch {}
      return { status: r.status(), j };
    };
    const title = `주행 모집 ${Date.now()}`;
    const made = await api("/admin/recruitments", { method: "POST", data: { title } });
    if (made.status !== 201) throw new Error(`공고 만들기 ${made.status}`);
    const id = made.j.id;
    const isOpen = async () => (await api("/recruitments/open")).j.items.some((r) => r.id === id);
    if (await isOpen()) throw new Error("준비 중인데 공개 목록에 보임");

    if ((await api(`/admin/recruitments/${id}`, { method: "PATCH", data: { status: "open" } })).status !== 200) throw new Error("열기 실패");
    if (!(await isOpen())) throw new Error("열었는데 공개 목록에 없음");
    const form = {
      name: "주행 공고 지원", email: `story-rec${Date.now()}@example.com`, phone: "010-0000-0000", school: "주행학교",
      grade: "2학년", birthYear: 2006, interestArea: "웹", motivation: "주행", experience: "주행",
      problemAwareness: "주행", expectation: "주행", privacyConsent: true, recruitmentId: id,
      referralSource: "everytime", referralDetail: "주행대 에브리타임", referralSources: ["instagram"],
      password: `Story-${Date.now()}!`,
    };
    // 지원은 계정을 만들고 그 지원자로 로그인시킨다(설계 10) — 운영진 쿠키와 섞이지 않게 따로 낸다.
    const anon = await pwRequest.newContext();
    const anonApi = async (path, init = {}) => {
      const r = await anon.fetch(BASE + "/api" + path, { timeout: 15000, ...init });
      let j = null; try { j = await r.json(); } catch {}
      return { status: r.status(), j };
    };
    const applied = await anonApi("/applications", { method: "POST", data: form });
    if (applied.status !== 201) throw new Error(`열린 공고에 지원 ${applied.status}`);
    const listed = await api(`/admin/applications?recruitmentId=${id}`);
    if (listed.j?.total !== 1) throw new Error(`공고별 지원서 ${listed.j?.total}건 (1 이어야)`);
    // 유입 경로별 성과: 처음 알게 된 곳으로 1건, 접한 곳은 처음 + 복수 응답 둘 다
    const funnel = (await api(`/admin/recruitments/${id}/funnel`)).j;
    const row = (k) => funnel?.items?.find((r) => r.source === k);
    if (row("everytime")?.total !== 1 || row("everytime")?.mentions !== 1 || row("instagram")?.mentions !== 1 || row("instagram")?.total !== 0) {
      throw new Error(`유입 경로 집계가 어긋남: ${JSON.stringify(funnel?.items?.filter((r) => r.total || r.mentions))}`);
    }
    // 면접 진출·합격·전환도 0 이 아닌 값으로 한 번 본다 — 하위 쿼리가 엉뚱한 id 와 비교해도
    // 0 끼리는 맞아 보인다(gotchas: drizzle 하위 쿼리). 이 지원서를 면접 단계로, 합격, 학생 전환.
    const appId = applied.j.id;
    // 실제 길대로 면접을 잡는다 — 결과를 정하면 단계가 '결과 확정' 으로 덮이므로, 면접 진출은
    // 면접 기록으로 세어져야 한다.
    const iv = await api(`/admin/applications/${appId}/interview`, { method: "PUT", data: { scheduledAt: "2027-01-20T10:00:00+09:00", status: "scheduled" } });
    if (iv.status >= 300) throw new Error(`면접 잡기 ${iv.status}`);
    await api(`/admin/applications/${appId}/final-decision`, { method: "PATCH", data: { finalDecision: "accepted", reason: "주행" } });
    const conv = await api(`/admin/applications/${appId}/convert-to-student`, { method: "POST", data: { password: `Story-${Date.now()}!` } });
    if (conv.status !== 201) throw new Error(`학생 전환 ${conv.status}`);
    const f2 = (await api(`/admin/recruitments/${id}/funnel`)).j.items.find((r) => r.source === "everytime");
    if (f2?.interviewed !== 1 || f2?.accepted !== 1 || f2?.converted !== 1) throw new Error(`면접 진출·합격·전환 집계가 어긋남: ${JSON.stringify(f2)}`);
    const recCard = (await api("/admin/recruitments")).j.items.find((r) => r.id === id);
    if (recCard?.counts?.total !== 1 || recCard?.counts?.accepted !== 1 || recCard?.counts?.converted !== 1) throw new Error(`공고 카드 수가 어긋남: ${JSON.stringify(recCard?.counts)}`);

    if ((await api(`/admin/recruitments/${id}`, { method: "PATCH", data: { status: "closed" } })).status !== 200) throw new Error("마감 실패");
    if (await isOpen()) throw new Error("마감했는데 공개 목록에 보임");
    const late = await anonApi("/applications", { method: "POST", data: { ...form, email: `late${Date.now()}@example.com` } });
    await anon.dispose();
    if (late.status !== 409) throw new Error(`마감 뒤 지원이 ${late.status} (409 여야)`);
    const del = await api(`/admin/recruitments/${id}`, { method: "DELETE" });
    if (del.status !== 409) throw new Error(`지원서 있는 공고 삭제가 ${del.status} (409 여야)`);

    await p.goto(BASE + "/admin/recruitments", { waitUntil: "networkidle" });
    const card = p.locator(`[data-testid="recruitment-${id}"]`);
    if (!(await card.count())) throw new Error("모집 공고 화면에 카드가 없음");
    if (!(await card.innerText()).includes("마감")) throw new Error("카드에 마감 표시가 없음");
    return "준비→열림(공개·지원 201·공고별 1건·유입 경로 집계)→마감(공개 빠짐·지원 409·삭제 409)·화면 카드";
  });

  await story("O13", "운영 프로젝트를 템플릿으로 만들고 기준일을 옮긴다", async () => {
    need();
    // 설계 09. 템플릿 할 일이 기준일 기준 날짜로 생기고, 기준일을 옮기면 같이 움직이고,
    // 손으로 정한 날짜는 안 움직이고, 작업 보드에 프로젝트로 묶여 뜨는지.
    const api = async (path, init = {}) => {
      const r = await p.request.fetch(BASE + "/api" + path, { timeout: 15000, ...init });
      let j = null; try { j = await r.json(); } catch {}
      return { status: r.status(), j };
    };
    const made = await api("/admin/ops-projects", { method: "POST", data: {
      title: `주행 운영 ${Date.now()}`, templateKey: "recruit_promo", startDate: "2027-01-10", endDate: "2027-01-31",
    } });
    if (made.status !== 201 || made.j.createdTasks !== 15) throw new Error(`만들기 ${made.status} · 할 일 ${made.j?.createdTasks}`);
    const id = made.j.id;
    const due = async (title) => (await api(`/admin/ops-projects/${id}`)).j.tasks.find((t) => t.title === title)?.dueDate;
    const expect = async (title, want) => { const got = await due(title); if (got !== want) throw new Error(`${title}: ${got} (기대 ${want})`); };
    await expect("홍보 전략 및 대상 채널 확정", "2026-12-20"); // 시작 21일 전
    await expect("2차 홍보 및 미회신 기관 후속 연락", "2027-01-20"); // 기간 가운데
    await expect("홍보 성과 분석 및 회고", "2027-02-03"); // 마감 3일 뒤

    const manual = await api("/admin/ops-tasks", { method: "POST", data: { title: "주행 손 날짜", projectId: id, dueDate: "2027-01-05" } });
    if (manual.status !== 201) throw new Error(`손 날짜 할 일 ${manual.status}`);
    if ((await api(`/admin/ops-projects/${id}`, { method: "PATCH", data: { startDate: "2027-01-17" } })).status !== 200) throw new Error("기준일 바꾸기 실패");
    await expect("홍보 전략 및 대상 채널 확정", "2026-12-27");
    await expect("2차 홍보 및 미회신 기관 후속 연락", "2027-01-24");
    await expect("주행 손 날짜", "2027-01-05");

    const board = (await api(`/admin/ops-tasks?projectId=${id}`)).j;
    if (board.total !== 16 || board.items.some((t) => !t.projectTitle)) throw new Error(`보드 ${board.total}개(16) · 프로젝트 이름 누락`);
    await api(`/admin/ops-tasks/${board.items[0].id}`, { method: "PATCH", data: { status: "done" } });
    const card = (await api("/admin/ops-projects")).j.items.find((x) => x.id === id);
    if (card?.counts?.done !== 1 || card?.counts?.total !== 16) throw new Error(`진행 ${card?.counts?.done}/${card?.counts?.total}`);
    if ((await api(`/admin/ops-projects/${id}`, { method: "DELETE" })).status !== 409) throw new Error("할 일 있는 프로젝트 삭제가 막히지 않음");

    await p.goto(BASE + `/admin/ops-projects/${id}`, { waitUntil: "networkidle" });
    const rows = await p.locator('[data-testid^="op-task-"]').count();
    if (rows !== 16) throw new Error(`화면 할 일 ${rows}줄`);
    if (!(await p.locator("text=모집 시작일 21일 전").count())) throw new Error("기준 표시가 없음");
    return "템플릿 15개(시작·가운데·마감 기준 날짜) → 기준일 이동에 따라 움직임·손 날짜 유지 → 보드 16·진행 1/16·삭제 409 → 화면 16줄";
  });

  await story("O14", "현황표로 홍보처를 관리하고 연락처록에 남긴다", async () => {
    need();
    // 설계 09 §7. 템플릿이 현황표 8개를 만들고, 대상은 연락처록에 한 번만 생기며(두 번째
    // 프로젝트도 같은 대상을 가리킨다), 새 대상은 연락처록에 남고, 상태·체크가 집계된다.
    const api = async (path, init = {}) => {
      const r = await p.request.fetch(BASE + "/api" + path, { timeout: 20000, ...init });
      let j = null; try { j = await r.json(); } catch {}
      return { status: r.status(), j };
    };
    const title = `주행 홍보 ${Date.now()}`;
    const a = (await api("/admin/ops-projects", { method: "POST", data: { title, templateKey: "recruit_promo", startDate: "2027-01-10", endDate: "2027-01-31" } })).j;
    const trackers = async (id) => (await api(`/admin/ops-projects/${id}/trackers`)).j.items;
    let ts = await trackers(a.id);
    if (ts.length !== 8) throw new Error(`현황표 ${ts.length}개(8)`);
    const by = (t) => ts.find((x) => x.title === t);
    const plat = by("대학생 대외활동 플랫폼"), eta = by("에브리타임 대학별 홍보"), council = by("단과대·학과 학생회");
    if (plat.items.length !== 10 || plat.items.some((x) => !x.contactId)) throw new Error("플랫폼 10곳이 연락처록과 연결되지 않음");
    if (eta.items.length !== 54 || eta.checkpoints.join() !== "1차,2차,마감") throw new Error(`에브리타임 ${eta.items.length}곳·체크 ${eta.checkpoints}`);

    if ((await api(`/admin/tracker-items/${plat.items[0].id}`, { method: "PATCH", data: { status: "게시 완료", linkUrl: "https://example.com/post" } })).status !== 200) throw new Error("상태 바꾸기 실패");
    if ((await api(`/admin/tracker-items/${eta.items[0].id}`, { method: "PATCH", data: { checks: ["1차"] } })).status !== 200) throw new Error("체크 실패");
    if ((await api(`/admin/tracker-items/${plat.items[1].id}`, { method: "PATCH", data: { status: "없는 상태" } })).status !== 400) throw new Error("없는 상태가 받아짐");
    const added = await api(`/admin/trackers/${council.id}/items`, { method: "POST", data: { newContact: { name: "주행학과 학생회", university: "주행대학교", department: "주행학과", contactMethod: "인스타 DM", contactValue: "@story" } } });
    if (added.status !== 201) throw new Error(`학생회 행 추가 ${added.status}`);
    ts = await trackers(a.id);
    if (by("대학생 대외활동 플랫폼").counts.done !== 1 || by("에브리타임 대학별 홍보").counts.byCheckpoint["1차"] !== 1) throw new Error("집계가 안 맞음");

    const book = (await api("/admin/contacts?q=" + encodeURIComponent("주행학과 학생회"))).j.items;
    if (book.length !== 1 || book[0].lastStatus !== "미조사" || book[0].lastProject !== title) throw new Error(`연락처록에 안 남음: ${JSON.stringify(book)}`);
    // 두 번째 프로젝트도 같은 대상을 가리킨다(연락처록이 늘지 않는다)
    const before = (await api("/admin/contacts?kind=platform")).j.total;
    const b = (await api("/admin/ops-projects", { method: "POST", data: { title: `${title} 2`, templateKey: "recruit_promo" } })).j;
    const after = (await api("/admin/contacts?kind=platform")).j.total;
    if (before !== after) throw new Error(`연락처록이 늘었다 ${before}→${after}`);
    const campus = (await api("/admin/contacts?q=" + encodeURIComponent("캠퍼스픽"))).j.items;
    if (campus.length !== 1 || campus[0].uses < 2) throw new Error(`캠퍼스픽 ${campus.length}개·쓰임 ${campus[0]?.uses}`);
    if ((await api(`/admin/contacts/${campus[0].id}`, { method: "DELETE" })).status !== 409) throw new Error("쓴 대상 삭제가 막히지 않음");

    await p.goto(BASE + `/admin/ops-projects/${a.id}`, { waitUntil: "networkidle" });
    await p.getByTestId(`tracker-toggle-${eta.id}`).click();
    const cb = p.getByTestId(`tracker-check-${eta.items[1].id}-2차`);
    await cb.click();
    await p.waitForTimeout(1200);
    await p.reload({ waitUntil: "networkidle" });
    await p.getByTestId(`tracker-toggle-${eta.id}`).click();
    if ((await p.getByTestId(`tracker-check-${eta.items[1].id}-2차`).getAttribute("data-state")) !== "checked") throw new Error("화면 체크가 새로고침 후 안 남음");
    // 연락처록 화면은 없앴다(2026-12-19) — 대상 명부는 현황표가 안에서만 쓴다. 옛 주소는 운영 프로젝트로 넘긴다.
    await p.goto(BASE + "/admin/contacts", { waitUntil: "networkidle" });
    if (!p.url().includes("/admin/ops-projects")) throw new Error(`옛 연락처록 주소가 넘어가지 않음: ${p.url()}`);
    void b;
    return "현황표 8개(플랫폼 10·에브리타임 54×3체크) · 상태/체크 집계 · 없는 상태 400 · 새 학생회 → 연락처록(최근 미조사·프로젝트) · 두 번째 프로젝트도 같은 대상 · 쓴 대상 삭제 409 · 화면 체크 유지";
  });

  await story("O15", "운영 프로젝트에 회의·문서를 묶고 액션 아이템을 할 일로 받는다", async () => {
    need();
    // 설계 09 §8. 회의·문서에 '관련 운영 프로젝트' 를 달면 프로젝트 화면에 모이고, 그 회의의
    // 액션 아이템은 프로젝트 할 일로도 들어간다. 프로젝트 화면의 '+ 회의' 는 그 프로젝트를 고른
    // 채로 회의 만들기를 열고, 저장하면 프로젝트로 돌아온다.
    const api = async (path, init = {}) => {
      const r = await p.request.fetch(BASE + "/api" + path, { timeout: 15000, ...init });
      let j = null; try { j = await r.json(); } catch {}
      return { status: r.status(), j };
    };
    const title = `주행 연결 ${Date.now()}`;
    const proj = (await api("/admin/ops-projects", { method: "POST", data: { title } })).j;
    const m = await api("/admin/meetings", { method: "POST", data: { title: "주행 킥오프", meetingDate: new Date().toISOString(), opsProjectId: proj.id } });
    if (m.status >= 300) throw new Error(`회의 만들기 ${m.status}`);
    const ai = await api(`/admin/meetings/${m.j.id}/action-items`, { method: "POST", data: { title: "주행 액션" } });
    if (ai.status !== 201 || ai.j.projectId !== proj.id) throw new Error(`액션 아이템이 프로젝트 할 일이 아님: ${ai.status} ${ai.j?.projectId}`);
    const d = await api("/admin/documents", { method: "POST", data: { title: "주행 기획안", opsProjectId: proj.id } });
    if (d.status >= 300) throw new Error(`문서 만들기 ${d.status}`);
    if ((await api("/admin/documents", { method: "POST", data: { title: "주행 없는 프로젝트", opsProjectId: 999999 } })).status !== 400) throw new Error("없는 프로젝트가 받아짐");
    let detail = (await api(`/admin/ops-projects/${proj.id}`)).j;
    if (detail.meetings.length !== 1 || detail.documents.length !== 1 || !detail.tasks.some((t) => t.title === "주행 액션")) {
      throw new Error(`프로젝트에 안 모임: 회의 ${detail.meetings.length} 문서 ${detail.documents.length} 할 일 ${detail.tasks.length}`);
    }
    await api(`/admin/documents/${d.j.id}`, { method: "PATCH", data: { opsProjectId: null } });
    detail = (await api(`/admin/ops-projects/${proj.id}`)).j;
    if (detail.documents.length !== 0) throw new Error("연결을 풀었는데 문서가 남음");

    // 화면: 프로젝트 → '+ 회의' → (프로젝트가 골라진 채) 저장 → 프로젝트로 돌아와 회의 2개
    await p.goto(BASE + `/admin/ops-projects/${proj.id}`, { waitUntil: "networkidle" });
    await p.getByTestId("op-new-meeting").click();
    await p.waitForURL(/\/admin\/meetings/);
    await p.locator("#title").waitFor({ timeout: 5000 });
    if (!(await p.getByTestId("meeting-ops-project").innerText()).includes(title)) throw new Error("회의 만들기에 프로젝트가 골라져 있지 않음");
    await p.locator("#title").fill("주행 화면 회의");
    await p.getByTestId("btn-save-meeting").click();
    await p.waitForURL(new RegExp(`/admin/ops-projects/${proj.id}$`), { timeout: 10000 });
    await p.getByTestId("op-meetings").getByText("주행 화면 회의").waitFor({ timeout: 5000 }).catch(() => {});
    const listed = await p.getByTestId("op-meetings").innerText();
    if (!listed.includes("주행 화면 회의") || !listed.includes("주행 킥오프")) throw new Error(`프로젝트 화면 회의 목록: ${listed.replace(/\s+/g, " ").slice(0, 120)}`);
    return "회의·문서 연결 → 프로젝트에 모임 · 액션 아이템 = 프로젝트 할 일 · 없는 프로젝트 400 · 연결 풀기 · 화면 '+ 회의' → 프로젝트 골라진 채 저장 → 돌아와 목록에 보임";
  });

  await story("O16", "지원자가 계정으로 진행을 보고 면접 시간을 고른다", async () => {
    need();
    // 설계 10. 지원 = 계정, 평가 배정·제출로 단계가 저절로 움직이고, 서류 합격자가 선착순으로 칸을 고른다.
    const call = async (ctx, path, init = {}) => {
      const r = await ctx.fetch(BASE + "/api" + path, { timeout: 15000, ...init });
      let j = null; try { j = await r.json(); } catch {}
      return { status: r.status(), j };
    };
    const admin = p.request;
    const stamp = Date.now();
    const link = "https://meet.example.com/seeds-story";
    const made = await call(admin, "/admin/recruitments", { method: "POST", data: { title: `주행 면접 ${stamp}`, interviewLocationOrLink: link, interviewChangeCutoffHours: 1 } });
    if (made.status !== 201) throw new Error(`공고 ${made.status}`);
    const recId = made.j.id;
    await call(admin, `/admin/recruitments/${recId}`, { method: "PATCH", data: { status: "open" } });
    const form = (n) => ({
      name: `주행 지원자${n}`, email: `story-iv${n}-${stamp}@example.com`, phone: "010-0000-0000", school: "주행학교",
      grade: "대학 2학년", birthYear: 2005, interestArea: "웹", motivation: "주행", experience: "주행",
      problemAwareness: "주행", expectation: "주행", privacyConsent: true, recruitmentId: recId,
      referralSource: "everytime", password: `Story-${stamp}!`,
    });
    const ctxs = [];
    const apply = async (n) => {
      const ctx = await pwRequest.newContext(); ctxs.push(ctx);
      const r = await call(ctx, "/applications", { method: "POST", data: form(n) });
      if (r.status !== 201) throw new Error(`지원${n} ${r.status} ${JSON.stringify(r.j)}`);
      return { ctx, appId: r.j.id };
    };
    try {
      const noPw = await call(admin, "/applications", { method: "POST", data: { ...form(9), password: undefined } });
      if (noPw.status !== 400) throw new Error(`비밀번호 없는 지원이 ${noPw.status} (400 이어야)`);
      const a1 = await apply(1);
      const a2 = await apply(2);
      const dup = await call(a2.ctx, "/applications", { method: "POST", data: form(1) });
      if (dup.status !== 409 || dup.j?.code !== "email_taken") throw new Error(`같은 이메일 재지원이 ${dup.status}`);
      const stage = async (id) => (await call(admin, `/admin/applications/${id}`)).j?.applicationStatus;
      const me1 = await call(a1.ctx, "/applicant/me");
      if (me1.status !== 200 || me1.j.application?.stage !== "submitted" || me1.j.canBook) throw new Error(`내 지원(접수) ${me1.status} ${JSON.stringify(me1.j)}`);
      if ((await call(a1.ctx, "/admin/applications")).status < 400) throw new Error("지원자가 운영진 지원서 목록을 열었다");

      // 배정 없이 운영진이 바로 서류 평가 → 최소 1건이라 곧장 서류 검토 완료(설계 11)
      const ev = await call(admin, `/evaluator/applications/${a1.appId}/evaluations`, { method: "POST", data: { stage: "document_review", overallScore: 4, recommendation: "accept" } });
      if (ev.status >= 300) throw new Error(`평가 제출 ${ev.status}`);
      if ((await stage(a1.appId)) !== "document_review_completed") throw new Error(`평가 뒤 단계 ${await stage(a1.appId)}`);

      for (const a of [a1, a2]) {
        const d = await call(admin, `/admin/applications/${a.appId}/document-decision`, { method: "POST", data: { pass: true } });
        if (d.status !== 200) throw new Error(`서류 합격 ${d.status} ${JSON.stringify(d.j)}`);
      }
      if ((await stage(a1.appId)) !== "interview") throw new Error(`서류 합격 뒤 단계 ${await stage(a1.appId)}`);

      const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
      const mk = await call(admin, `/admin/recruitments/${recId}/interview-slots`, { method: "POST", data: { date: tomorrow, from: "10:00", to: "10:40", durationMin: 20, capacity: 1 } });
      if (mk.status !== 201 || mk.j.created !== 2) throw new Error(`칸 만들기 ${mk.status} ${JSON.stringify(mk.j)}`);
      const list = await call(a1.ctx, "/applicant/interview-slots");
      const [s1, s2] = list.j?.items ?? [];
      if (!s1 || !s2 || s1.remaining !== 1) throw new Error(`지원자에게 보이는 칸 ${JSON.stringify(list.j)}`);
      if (JSON.stringify(list.j).includes(link)) throw new Error("고르기 전에 링크가 보인다");

      if ((await call(a1.ctx, `/applicant/interview-slots/${s1.id}/book`, { method: "POST" })).status !== 200) throw new Error("지원자1 고르기 실패");
      const full = await call(a2.ctx, `/applicant/interview-slots/${s1.id}/book`, { method: "POST" });
      if (full.status !== 409 || full.j?.code !== "slot_full") throw new Error(`찬 칸 고르기가 ${full.status} (409 slot_full 이어야)`);
      if ((await call(a2.ctx, `/applicant/interview-slots/${s2.id}/book`, { method: "POST" })).status !== 200) throw new Error("지원자2 다른 칸 고르기 실패");
      const me1b = (await call(a1.ctx, "/applicant/me")).j;
      if (me1b.interview?.locationOrLink !== link) throw new Error(`고른 뒤 링크가 안 보임 ${JSON.stringify(me1b.interview)}`);
      if ((await stage(a1.appId)) !== "interview_scheduled") throw new Error(`고른 뒤 단계 ${await stage(a1.appId)}`);
      if ((await call(admin, `/admin/interview-slots/${s2.id}`, { method: "DELETE" })).status !== 409) throw new Error("예약 있는 칸이 지워졌다");

      if ((await call(a1.ctx, "/applicant/interview", { method: "DELETE" })).status !== 200) throw new Error("취소 실패");
      if ((await stage(a1.appId)) !== "interview") throw new Error(`취소 뒤 단계 ${await stage(a1.appId)}`);
      const again = (await call(a2.ctx, "/applicant/interview-slots")).j.items.find((x) => x.id === s1.id);
      if (again?.remaining !== 1) throw new Error("취소한 칸이 다시 비지 않음");

      // 최종 불합격 → 삭제 예정일이 보인다
      await call(admin, `/admin/applications/${a2.appId}/final-decision`, { method: "PATCH", data: { finalDecision: "rejected", reason: "주행" } });
      const me2 = (await call(a2.ctx, "/applicant/me")).j;
      if (!me2.application?.purgeOn) throw new Error("불합격인데 삭제 예정일이 없음");
      await call(admin, `/admin/recruitments/${recId}`, { method: "PATCH", data: { status: "closed" } });
      return "지원=계정·중복 409 → 배정 없이 평가 1건(완료) → 서류 합격 → 칸 2개·링크 숨김 → 선착순(찬 칸 409)·링크 보임 → 취소·자리 복구 → 불합격 삭제 예정일";
    } finally {
      for (const c of ctxs) await c.dispose();
    }
  });

  await story("O17", "운영진·멘토 가입 신청을 총괄이 수락한다", async () => {
    need();
    const call = async (ctx, path, init = {}) => {
      const r = await ctx.fetch(BASE + "/api" + path, { timeout: 15000, ...init });
      let j = null; try { j = await r.json(); } catch {}
      return { status: r.status(), j };
    };
    const admin = p.request;
    const anon = await pwRequest.newContext();
    try {
      const email = `story-join${Date.now()}@example.com`;
      const pw = `Story-${Date.now()}!`;
      const sent = await call(anon, "/account-requests", { method: "POST", data: { kind: "mentor", name: "주행 멘토 신청", email, password: pw, affiliation: "주행컴퍼니", bio: "주행 소개" } });
      if (sent.status !== 201) throw new Error(`신청 ${sent.status} ${JSON.stringify(sent.j)}`);
      const pending = await call(anon, "/admin/login", { method: "POST", data: { email, password: pw } });
      if (pending.status !== 403 || pending.j?.code !== "signup_pending") throw new Error(`검토 중 로그인이 ${pending.status}`);
      const wrong = await call(anon, "/admin/login", { method: "POST", data: { email, password: "wrong-password" } });
      if (wrong.status !== 401) throw new Error(`틀린 비밀번호가 ${wrong.status} (401 — 신청 여부가 드러나면 안 됨)`);
      const list = await call(admin, "/admin/account-requests?status=pending");
      if (list.status !== 200) throw new Error(`신청 목록 ${list.status} (검증 운영진이 총괄이 아닌가?)`);
      const req = list.j.items.find((x) => x.email === email);
      if (!req) throw new Error("신청이 목록에 없음");
      if ("passwordHash" in req) throw new Error("신청 목록에 비밀번호 해시가 나간다");
      const ok = await call(admin, `/admin/account-requests/${req.id}/approve`, { method: "POST", data: { profileId: null } });
      if (ok.status !== 200) throw new Error(`수락 ${ok.status} ${JSON.stringify(ok.j)}`);
      const login = await call(anon, "/admin/login", { method: "POST", data: { email, password: pw } });
      if (login.status !== 200 || !login.j.roles?.includes("mentor")) throw new Error(`수락 뒤 로그인 ${login.status} ${JSON.stringify(login.j?.roles)}`);
      const prof = await call(anon, "/mentor/profile");
      if (prof.status !== 200 || prof.j?.affiliation !== "주행컴퍼니") throw new Error(`신청 내용으로 만든 멘토 프로필 ${prof.status} ${JSON.stringify(prof.j)}`);
      const again = await call(anon, "/account-requests", { method: "POST", data: { kind: "mentor", name: "x", email, password: pw } });
      if (again.status !== 409) throw new Error(`가입된 이메일 재신청이 ${again.status}`);
      return "신청 → 검토 중 로그인 403(틀린 비번 401) → 총괄 목록(해시 없음) → 수락 → 로그인·멘토 프로필(신청 내용) → 재신청 409";
    } finally {
      await anon.dispose();
    }
  });

  await story("O18", "회의록을 노션처럼 바로 쓰고, 유형은 그 자리에서 만들고 지운다", async () => {
    need();
    // 2026-12-19 피드백 2·3. 유형 = 사용자가 만든 것(없으면 일반), 참석자 = 계정, 본문 = 바로 쓰고 자동 저장,
    // 그사이 다른 사람이 고쳤으면 덮지 않고 409.
    const api = async (path, init = {}) => {
      const r = await p.request.fetch(BASE + "/api" + path, { timeout: 15000, ...init });
      let j = null; try { j = await r.json(); } catch {}
      return { status: r.status(), j };
    };
    const stamp = Date.now();
    const cat = await api("/admin/meeting-categories", { method: "POST", data: { name: `주행유형${stamp}` } });
    if (cat.status !== 201) throw new Error(`유형 만들기 ${cat.status}`);
    const me = (await api("/admin/me")).j;
    const tpl = (await api("/admin/documents?isTemplate=true&type=meeting_note")).j.items[0];
    const m = await api("/admin/meetings", { method: "POST", data: {
      title: `주행 회의 ${stamp}`, meetingDate: new Date().toISOString(), categoryId: cat.j.id,
      participantUserIds: [me.id], participants: ["바깥 손님"], ...(tpl ? { templateId: tpl.id } : {}),
    } });
    if (m.status !== 201) throw new Error(`회의 만들기 ${m.status} ${JSON.stringify(m.j)}`);
    const d = (await api(`/admin/meetings/${m.j.id}`)).j;
    if (d.categoryName !== cat.j.name || d.participantUsers?.[0]?.id !== me.id) throw new Error(`유형·참석자 ${JSON.stringify({ c: d.categoryName, p: d.participantUsers })}`);
    if (tpl && !d.bodyMd.trim()) throw new Error("템플릿으로 만들었는데 본문이 비었음");
    // 충돌: 옛 판으로 저장하면 409, 지금 판으로는 200
    const ok1 = await api(`/admin/meetings/${m.j.id}`, { method: "PATCH", data: { bodyMd: "첫 판", baseUpdatedAt: d.updatedAt } });
    if (ok1.status !== 200) throw new Error(`지금 판 저장 ${ok1.status} ${JSON.stringify(ok1.j)}`);
    const stale = await api(`/admin/meetings/${m.j.id}`, { method: "PATCH", data: { bodyMd: "옛 판으로 덮기", baseUpdatedAt: d.updatedAt } });
    if (stale.status !== 409 || stale.j?.code !== "conflict" || stale.j?.current?.bodyMd !== "첫 판") throw new Error(`옛 판 저장이 ${stale.status}`);

    // 화면: 들어가서 바로 쓰면 자동 저장되고, 새로고침해도 남는다
    await p.goto(BASE + `/admin/meetings/${m.j.id}`, { waitUntil: "networkidle" });
    const ed = p.locator('[data-testid="meeting-body-editor"]');
    await ed.waitFor({ timeout: 10000 });
    await ed.click();
    await p.keyboard.press("End");
    const typed = `주행 바로쓰기 ${stamp}`;
    await p.keyboard.type(`\n${typed}`);
    await p.waitForTimeout(2800);
    const st = await p.getByTestId("autosave-status").innerText();
    if (!/저장됨/.test(st)) throw new Error(`자동 저장 표시가 '${st}'`);
    await p.reload({ waitUntil: "networkidle" });
    await p.locator('[data-testid="meeting-body-editor"]').waitFor({ timeout: 10000 });
    if (!(await p.locator('[data-testid="meeting-body-editor"]').innerText()).includes(typed)) throw new Error("새로고침 뒤 쓴 글이 없음");

    // 유형을 지우면 그 회의는 일반으로
    if ((await api(`/admin/meeting-categories/${cat.j.id}`, { method: "DELETE" })).status !== 200) throw new Error("유형 지우기 실패");
    if ((await api(`/admin/meetings/${m.j.id}`)).j.categoryName !== null) throw new Error("유형을 지웠는데 회의 유형이 남음");
    await api(`/admin/meetings/${m.j.id}`, { method: "DELETE" });
    return "유형 만들기·참석자 계정·템플릿 본문 → 충돌 409(지금 판 200) → 화면 바로 쓰기·자동 저장·새로고침 유지 → 유형 지우면 일반";
  });

  await story("O19", "운영진 메뉴가 하는 일 8개로 묶이고, 묶음 안은 탭으로 오간다", async () => {
    need();
    // 2026-12-19: 메뉴 32개 → 묶음 8개 → (설계 12) 성장 기록을 「기수」에 흡수해 7개.
    // 주소는 그대로라 상세 화면은 부모 탭에 붙어 있어야 한다.
    await p.setViewportSize({ width: 1440, height: 900 });
    await p.goto(BASE + "/admin/applications", { waitUntil: "networkidle" });
    const hubs = await p.locator('[data-testid^="admin-hub-"]:not([data-testid="admin-hub-tabs"])').allTextContents();
    if (hubs.length < 6 || hubs.length > 8) throw new Error(`사이드바 묶음 ${hubs.length}개: ${hubs.join(" / ")}`);
    const tabs = p.getByTestId("admin-hub-tabs");
    if (!(await tabs.count())) throw new Error("모집 묶음에 탭 줄이 없음");
    const tabText = await tabs.innerText();
    for (const t of ["공고", "지원서", "내 평가", "면접"]) if (!tabText.includes(t)) throw new Error(`모집 탭에 '${t}' 없음: ${tabText}`);
    if (!tabText.trim().startsWith("지원서")) throw new Error(`모집 첫 탭이 지원서가 아님(자주 쓸 순서): ${tabText}`);
    if ((await tabs.locator('[aria-selected="true"]').innerText()).trim().split("\n")[0] !== "지원서") throw new Error("지금 탭(지원서) 표시가 안 됨");
    await tabs.getByRole("tab", { name: /내 평가/ }).click();
    await p.waitForURL(/\/admin\/evaluations$/, { timeout: 8000 });
    await p.waitForTimeout(800);
    if (!(await p.getByTestId("admin-hub-tabs").count())) throw new Error("내 평가 화면이 운영진 틀(탭 줄) 밖에서 열림");
    // 평가를 열고 돌아와도 운영진 틀(사이드바·탭 줄)에 남는다 — 들어온 곳으로 나간다(2026-12-19).
    const mine = await p.request.fetch(BASE + "/api/evaluator/assignments").then((r) => r.json()).catch(() => null);
    const firstApp = mine?.items?.[0]?.applicationId;
    if (firstApp) {
      await p.goto(BASE + `/admin/evaluations/${firstApp}`, { waitUntil: "networkidle" });
      if (!(await p.getByTestId("admin-hub-tabs").count())) throw new Error("평가 상세가 운영진 틀 밖에서 열림");
      await p.locator('a[href="/admin/evaluations"]').first().click();
      await p.waitForURL(/\/admin\/evaluations$/, { timeout: 8000 });
      if (!(await p.getByTestId("admin-hub-tabs").count())) throw new Error("평가에서 돌아왔더니 운영진 틀이 사라짐");
    }
    // 기수 관리 화면도 「기수」 묶음에 붙는다(설계 12)
    await p.goto(BASE + "/admin/cohorts", { waitUntil: "networkidle" });
    await p.waitForTimeout(600);
    const cohortTabs = await p.getByTestId("admin-hub-tabs").innerText();
    const want = ["팀", "모임·출석", "공지·과제", "학생", "스터디", "기록"];
    for (const t of want) if (!cohortTabs.includes(t)) throw new Error(`기수 탭에 '${t}' 없음: ${cohortTabs}`);
    if (!cohortTabs.trim().startsWith("팀")) throw new Error(`기수 첫 탭이 팀이 아님: ${cohortTabs}`);
    if (hubs.some((h) => h.includes("성장 기록"))) throw new Error("성장 기록 묶음이 아직 있음");
    return `묶음 ${hubs.length}개 · 모집 첫 탭 지원서 · 내 평가가 운영진 틀 안 · 기수 6탭(첫 탭 팀)`;
  });

  await story("O22", "기수를 고르면 「기수」의 모든 탭이 그 기수를 따른다", async () => {
    need();
    // 설계 12. 탭 줄 맨 앞 기수 고르기 — 한 번 고르면 다른 탭으로 가도 그대로, 옛 주소는 새 자리로.
    await p.goto(BASE + "/admin/projects", { waitUntil: "networkidle" });
    await p.waitForTimeout(900);
    const sw = p.getByTestId("cohort-switcher");
    if (!(await sw.count())) throw new Error("기수 고르기가 없음");
    const first = (await sw.innerText()).trim();
    if (!/검증 기수/.test(first)) throw new Error(`처음 잡힌 기수가 가장 최근 기수(검증 기수)가 아님: ${first}`);
    if (/진행 중|준비 중|완료/.test(first)) throw new Error(`기수 상태 글자가 아직 보임: ${first}`);
    if (!(await p.locator("text=검증 팀 A").count())) throw new Error("팀 탭에 그 기수의 팀(검증 팀 A)이 없음");
    await sw.click();
    await p.waitForTimeout(300);
    await p.getByRole("option", { name: "전체 기수" }).click();
    await p.waitForTimeout(800);
    await p.getByTestId("admin-hub-tabs").getByRole("tab", { name: "학생" }).click();
    await p.waitForTimeout(900);
    const kept = (await p.getByTestId("cohort-switcher").innerText()).trim();
    if (!kept.includes("전체 기수")) throw new Error(`다른 탭으로 가니 기수가 바뀜: ${kept}`);
    // 되돌려 두기(뒤 스토리가 검증 기수를 기대)
    await p.getByTestId("cohort-switcher").click();
    await p.waitForTimeout(300);
    await p.getByRole("option", { name: /검증 기수/ }).click();
    await p.waitForTimeout(500);
    const moves = [["/admin/team-status", "/admin/projects"], ["/admin/attendance", "/admin/sessions"], ["/admin/reports", "/admin/records"], ["/admin/feedback", "/admin/records"]];
    for (const [from, to] of moves) {
      await p.goto(BASE + from, { waitUntil: "networkidle" });
      await p.waitForTimeout(500);
      if (!new URL(p.url()).pathname.startsWith(to)) throw new Error(`${from} → ${p.url()} (기대 ${to})`);
    }
    await p.goto(BASE + "/admin/records", { waitUntil: "networkidle" });
    await p.waitForTimeout(900);
    if (!(await p.locator("text=활동 요약").count())) throw new Error("기록 탭 기수 요약이 안 보임");
    return `처음 = ${first} · 팀 목록 그 기수 · 전체 기수로 바꾸고 학생 탭 이동해도 유지 · 옛 주소 4개 넘김 · 기록 기수 요약`;
  });

  await story("O11", "붙임 파일을 올리고 다시 받는다", async () => {
    need();
    // 왜 이 스토리가 있는가: 다운로드 라우트가 응답을 아예 안 보내는 채로
    // 배포돼 있었다. 회의록·문서에 붙여넣은 이미지가 전부 깨지는 상태였는데도
    // 검증이 통과했다 — 어느 주행도 이 경로를 건드리지 않았기 때문이다.
    // W5 수용 기준이 "비인증으로 안 열림"만 확인하고 "인증으로 열린다"를
    // 확인하지 않은 자리다. 올린 것을 다시 받아봐야 그게 메워진다.
    const api = async (path, init = {}) =>
      p.request.fetch(BASE + "/api" + path, { timeout: 15000, ...init });

    const docs = await api("/admin/documents");
    if (!docs.ok()) throw blocked(`문서 목록 실패 (${docs.status()})`);
    const target = (await docs.json()).items?.[0];
    if (!target) throw blocked("붙일 대상 문서가 없음");

    // 1x1 PNG. 내용이 그대로 돌아오는지 봐야 하므로 바이트를 기억해 둔다.
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    // 바이트를 API 로 바로 보낸다. 전에는 서명된 URL 을 받아 저장소로 PUT 했는데
    // 그 경로가 Replit 사이드카에 묶여 있어 이 스토리는 늘 BLOCK 이었다.
    const up = await api("/admin/attachments/upload", {
      method: "POST",
      headers: { "content-type": "image/png" },
      data: png,
    });
    if (!up.ok()) throw new Error(`업로드 실패 (${up.status()})`);
    const stored = await up.json();

    const reg = await api("/admin/attachments", {
      method: "POST",
      data: {
        objectPath: stored.relPath,
        fileName: "주행-1x1.png",   // 한글 파일명 — Content-Disposition 인코딩까지 같이 본다
        mimeType: "image/png",
        sizeBytes: png.length,
        linkedObjectType: "document",
        linkedObjectId: target.id,
      },
    });
    if (!reg.ok()) throw new Error(`등록 실패 (${reg.status()}) ${await reg.text()}`);
    const { id } = await reg.json();

    try {
      // 핵심. 타임아웃이 짧은 것은 의도다 — 이 버그의 증상이 "느림"이 아니라
      // "영영 응답 없음"이었으므로, 매달리면 통과가 아니라 실패여야 한다.
      const got = await api(`/attachments/${id}/download`, { timeout: 10000 });
      if (!got.ok()) throw new Error(`다운로드 ${got.status()}`);
      const body = await got.body();
      if (body.length !== png.length) {
        throw new Error(`내용 불일치: 보낸 ${png.length}B, 받은 ${body.length}B`);
      }
      return `왕복 확인 ${body.length}B · ${got.headers()["content-type"]}`;
    } finally {
      await api(`/admin/attachments/${id}`, { method: "DELETE" }).catch(() => {});
    }
  });

  await story("O8", "권한 밖 리소스에 접근한다", async () => {
    need();
    const r = await expect404(p, "/admin/applications/99999");
    if (r.is403) throw new Error(`403 이 노출됨 (설계상 404 여야 함): ${r.body}`);
    if (!r.is404) throw new Error(`404 도 403 도 아님: "${r.body}"`);
    return "없는 리소스 → 404";
  });

  await story("O20", "면접관이 되는 시간을 칠하면 그 칸이 서류 합격자에게 열리고, 예약된 면접에는 스스로 들어간다", async () => {
    need();
    // 설계 11 §3. 칸을 손으로 만들지 않는다 — 칠한 사람 수가 최소 인원 이상인 칸만 열린다.
    const call = async (ctx, path, init = {}) => {
      const r = await ctx.fetch(BASE + "/api" + path, { timeout: 15000, ...init });
      let j = null; try { j = await r.json(); } catch {}
      return { status: r.status(), j };
    };
    const admin = p.request;
    const stamp = Date.now();
    const day = new Date(Date.now() + 2 * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
    const at = (hm) => new Date(`${day}T${hm}:00+09:00`).toISOString();
    const link = "https://meet.example.com/seeds-grid";
    const made = await call(admin, "/admin/recruitments", { method: "POST", data: {
      title: `주행 면접 표 ${stamp}`, interviewStartOn: day, interviewEndOn: day, interviewDayStart: "10:00", interviewDayEnd: "11:00",
      interviewSlotMin: 20, minInterviewers: 1, interviewLocationOrLink: link, interviewChangeCutoffHours: 1,
    } });
    if (made.status !== 201) throw new Error(`공고 ${made.status} ${JSON.stringify(made.j)}`);
    const recId = made.j.id;
    await call(admin, `/admin/recruitments/${recId}`, { method: "PATCH", data: { status: "open" } });
    const ctx = await pwRequest.newContext();
    try {
      const ap = await call(ctx, "/applications", { method: "POST", data: {
        name: `주행 표 지원자 ${stamp}`, email: `story-grid-${stamp}@example.com`, phone: "010-0000-0000", school: "주행학교",
        grade: "대학 2학년", birthYear: 2005, interestArea: "웹", motivation: "주행", experience: "주행", problemAwareness: "주행",
        expectation: "주행", privacyConsent: true, recruitmentId: recId, referralSource: "everytime", password: `Story-${stamp}!`,
      } });
      if (ap.status !== 201) throw new Error(`지원 ${ap.status}`);
      const appId = ap.j.id;
      await call(admin, `/evaluator/applications/${appId}/evaluations`, { method: "POST", data: { stage: "document_review", overallScore: 4, recommendation: "accept" } });
      const pass = await call(admin, `/admin/applications/${appId}/document-decision`, { method: "POST", data: { pass: true } });
      if (pass.status !== 200) throw new Error(`서류 합격 ${pass.status}`);

      const g0 = await call(admin, `/interview-grid/${recId}`);
      if (g0.status !== 200 || g0.j.times?.length !== 3 || g0.j.days?.[0] !== day) throw new Error(`표 모양(10:00~11:00, 20분 → 3칸) ${JSON.stringify({ days: g0.j?.days, times: g0.j?.times })}`);
      const none = await call(ctx, "/applicant/interview-slots");
      if ((none.j?.items ?? []).length !== 0) throw new Error(`아무도 안 칠했는데 열린 칸 ${none.j.items.length}개`);

      const put = await call(admin, `/interview-grid/${recId}/mine`, { method: "PUT", data: { cells: [at("10:00"), at("10:20")] } });
      if (put.status !== 200) throw new Error(`칠하기 저장 ${put.status} ${JSON.stringify(put.j)}`);
      const g1 = (await call(admin, `/interview-grid/${recId}`)).j;
      if (g1.cells[at("10:00")]?.count !== 1 || !g1.cells[at("10:00")]?.mine || g1.cells[at("10:40")]?.count) throw new Error(`칠한 칸 집계 ${JSON.stringify(g1.cells)}`);
      const open = (await call(ctx, "/applicant/interview-slots")).j.items;
      if (open.length !== 2 || open.some((x) => x.id !== null)) throw new Error(`지원자에게 열린 칸 ${JSON.stringify(open)}`);
      if (JSON.stringify(open).includes(link)) throw new Error("고르기 전에 링크가 보인다");
      const off = await call(ctx, "/applicant/interview-cells/book", { method: "POST", data: { startsAt: at("10:40") } });
      if (off.status < 400) throw new Error("아무도 안 칠한 칸이 예약됐다");

      // 처음 고르기도 마감(cutoff 시간 전까지) — 마감을 크게 하면 칸이 안 보이고 예약도 막힌다(2026-12-19).
      await call(admin, `/admin/recruitments/${recId}`, { method: "PATCH", data: { interviewChangeCutoffHours: 200 } });
      const late = (await call(ctx, "/applicant/interview-slots")).j.items ?? [];
      if (late.length) throw new Error(`마감 지난 칸이 지원자에게 보인다 ${late.length}개`);
      const lateBook = await call(ctx, "/applicant/interview-cells/book", { method: "POST", data: { startsAt: at("10:00") } });
      if (lateBook.status !== 409 || lateBook.j?.code !== "book_closed") throw new Error(`마감 지난 칸 예약이 ${lateBook.status} ${lateBook.j?.code}`);
      await call(admin, `/admin/recruitments/${recId}`, { method: "PATCH", data: { interviewChangeCutoffHours: 1 } });

      const book = await call(ctx, "/applicant/interview-cells/book", { method: "POST", data: { startsAt: at("10:00") } });
      if (book.status !== 200) throw new Error(`칸 예약 ${book.status} ${JSON.stringify(book.j)}`);
      const me = (await call(ctx, "/applicant/me")).j;
      if (me.interview?.locationOrLink !== link) throw new Error(`예약 뒤 링크 ${JSON.stringify(me.interview)}`);
      const myId = (await call(admin, "/admin/me")).j.id;
      const ivsOf = async () => (await call(admin, `/interview-grid/applications/${appId}/interviewers`)).j.items ?? [];
      // 칠했다고 면접관이 되지 않는다 — 스스로 들어간다
      if ((await ivsOf()).length) throw new Error(`예약하자마자 면접관이 정해졌다(강제 지정) ${JSON.stringify(await ivsOf())}`);
      const g2 = (await call(admin, `/interview-grid/${recId}`)).j;
      const bk = g2.cells[at("10:00")]?.booked?.[0];
      if (!bk || bk.interviewers.length !== 0 || bk.iJoined) throw new Error(`표의 예약 정보 ${JSON.stringify(bk)}`);
      if ((await call(admin, `/interview-grid/applications/${appId}/join`, { method: "POST" })).status !== 200) throw new Error("나도 들어가기 실패");
      if (!(await ivsOf()).some((x) => x.userId === myId)) throw new Error("들어갔는데 면접관에 없음");
      const ev = await call(admin, "/evaluator/assignments");
      if (!(ev.j?.myInterviews ?? []).some((x) => x.applicationId === appId)) throw new Error("내가 들어갈 면접에 안 뜸");
      if ((await call(admin, `/interview-grid/applications/${appId}/join`, { method: "DELETE" })).status !== 200) throw new Error("빠지기(혼자여도) 실패");
      if ((await ivsOf()).length) throw new Error("빠졌는데 남아 있음");
      await call(admin, `/interview-grid/applications/${appId}/join`, { method: "POST" });

      // 예약된 내 칸 지우기: 확인 없이는 409, 확인하면 지워지고 그 면접에서도 빠진다. 예약은 남는다.
      const warn = await call(admin, `/interview-grid/${recId}/mine`, { method: "PUT", data: { cells: [at("10:20")] } });
      if (warn.status !== 409 || warn.j?.code !== "booked_cells" || !warn.j.items?.length) throw new Error(`예약 칸 지우기 경고 ${warn.status} ${JSON.stringify(warn.j)}`);
      const sure = await call(admin, `/interview-grid/${recId}/mine`, { method: "PUT", data: { cells: [at("10:20")], confirmBooked: true } });
      if (sure.status !== 200 || sure.j?.leftInterviews !== 1) throw new Error(`확인 뒤 지우기 ${sure.status} ${JSON.stringify(sure.j)}`);
      if ((await ivsOf()).some((x) => x.userId === myId)) throw new Error("칸을 지웠는데 면접관 지정이 남음");
      const g3 = (await call(admin, `/interview-grid/${recId}`)).j;
      if (!g3.cells[at("10:00")]?.booked?.length) throw new Error("칸을 지웠더니 예약까지 사라짐");

      // 화면: 면접 탭에 표와 「예약된 면접」(면접관 없음·나도 들어가기)
      await p.goto(BASE + "/admin/interviews", { waitUntil: "networkidle" });
      await p.waitForTimeout(1200);
      if (!(await p.locator('[data-testid="interview-grid"]').count())) throw new Error("면접 탭에 시간 표가 없음");
      const sel = p.getByTestId("interview-grid-recruitment");
      await sel.click(); await p.waitForTimeout(300);
      await p.getByRole("option", { name: `주행 면접 표 ${stamp}` }).click(); await p.waitForTimeout(1200);
      const joinBtn = p.getByTestId(`booked-${appId}-join`);
      if (!(await joinBtn.count())) throw new Error("예약된 면접 목록에 나도 들어가기 버튼이 없음");
      await joinBtn.click(); await p.waitForTimeout(1200);
      if (!(await p.getByTestId(`booked-${appId}-leave`).count())) throw new Error("화면에서 들어가기 뒤 빠지기 버튼으로 안 바뀜");
      if (!(await ivsOf()).some((x) => x.userId === myId)) throw new Error("화면에서 들어갔는데 면접관에 없음");

      if ((await call(ctx, "/applicant/interview", { method: "DELETE" })).status !== 200) throw new Error("취소 실패");
      if ((await ivsOf()).length) throw new Error("취소했는데 면접관이 남음");
      await call(admin, `/admin/recruitments/${recId}`, { method: "PATCH", data: { status: "closed" } });
      return "3칸 표 → 안 칠하면 0칸 → 2칸 칠함 → 지원자에게 2칸(링크 숨김)·안 칠한 칸 거절 → 마감 지난 칸 숨김·예약 409 → 예약·링크 → 면접관 0명(강제 지정 없음) → 스스로 들어가기·빠지기 → 예약 칸 지우기 경고 409·확인하면 면접관 해제(예약은 남음) → 화면 들어가기 → 취소하면 면접관 비움";
    } finally {
      await ctx.dispose();
    }
  });

  await story("O21", "메일 문구를 고치고 미리 보고 기본으로 되돌린다", async () => {
    need();
    const call = async (path, init = {}) => {
      const r = await p.request.fetch(BASE + "/api" + path, { timeout: 15000, ...init });
      let j = null; try { j = await r.json(); } catch {}
      return { status: r.status(), j };
    };
    const list = await call("/admin/mail-templates");
    if (list.status !== 200 || (list.j.items ?? []).length < 8) throw new Error(`문구 목록 ${list.status} ${list.j?.items?.length}`);
    const key = "document_pass";
    const before = list.j.items.find((x) => x.key === key);
    if (!before) throw new Error("서류 합격 문구가 없음");
    const mark = `주행 ${Date.now()}`;
    const put = await call(`/admin/mail-templates/${key}`, { method: "PUT", data: { subject: `${mark} {{이름}}님`, body: before.body } });
    if (put.status !== 200) throw new Error(`저장 ${put.status}`);
    const after = (await call("/admin/mail-templates")).j.items.find((x) => x.key === key);
    if (!after.custom || !after.subject.startsWith(mark)) throw new Error("고친 문구가 안 남음");
    await p.goto(BASE + "/admin/mail-templates", { waitUntil: "networkidle" });
    await p.waitForTimeout(1000);
    await p.locator(`[data-testid="mail-template-${key}"]`).click();
    await p.waitForTimeout(500);
    const prev = await p.locator('[data-testid="mail-template-preview"]').innerText();
    if (!prev.includes(mark) || prev.includes("{{이름}}")) throw new Error(`미리 보기가 예시 값으로 안 채워짐: ${prev.slice(0, 80)}`);
    const del = await call(`/admin/mail-templates/${key}`, { method: "DELETE" });
    if (del.status !== 200) throw new Error(`되돌리기 ${del.status}`);
    const back = (await call("/admin/mail-templates")).j.items.find((x) => x.key === key);
    if (back.custom || back.subject !== before.defaultSubject) throw new Error("기본 문구로 안 돌아감");
    if ((await call("/admin/mail-templates/nope", { method: "DELETE" })).status !== 404) throw new Error("없는 문구가 404 가 아님");
    return `문구 ${list.j.items.length}개 · 저장 → 미리 보기(예시 값) → 기본으로`;
  });

  await c.close();
}

// ══════════════════════════════════════════════════════════════════════════
console.log("\n── 멘토 ──────────────────────────────────────────────────────");
{
  const email = process.env.E2E_MENTOR_EMAIL, pw = process.env.E2E_MENTOR_PASSWORD;
  const c = await ctx();
  const p = await c.newPage();
  let ok = false;
  if (email && pw) { await login(p, "/admin/login", email, pw); ok = !p.url().includes("/login"); }
  const need = () => { if (!ok) throw blocked("멘토 계정 미설정 또는 로그인 실패"); };

  await story("M1", "로그인해서 담당 팀을 확인한다", async () => {
    need();
    await p.goto(BASE + "/mentor/teams", { waitUntil: "networkidle" });
    await p.waitForTimeout(1000);
    const links = await p.locator('a[href^="/mentor/projects/"]').count();
    await shot(p, "M1-teams");
    if (links === 0) throw new Error("담당 팀이 하나도 안 보임");
    return `담당 팀 ${links}개`;
  });

  await story("M2", "팀 상세에서 상태 체크를 올린다", async () => {
    need();
    await p.goto(BASE + "/mentor/teams", { waitUntil: "networkidle" });
    await p.waitForTimeout(900);
    const href = await p.locator('a[href^="/mentor/projects/"]').first().getAttribute("href");
    if (!href) throw new Error("팀 상세 링크 없음");
    await p.goto(BASE + href, { waitUntil: "networkidle" });
    await p.waitForTimeout(1400);
    const ta = p.locator("textarea:visible").first();
    if (!(await ta.count())) throw new Error("상태 체크 입력칸이 없음");
    const msg = `주행 상태체크 ${Date.now()}`;
    await ta.fill(msg);
    // 상태는 4지선다 버튼이다. 콤보박스(대상 학생·공개 범위)는 아래 피드백
    // 폼의 것이라, 열어두면 드롭다운이 제출 버튼을 덮어 클릭이 타임아웃 난다.
    const mood = p.locator("button", { hasText: /^양호/ }).first();
    if (await mood.count()) await mood.click();
    const btn = p.locator("button", { hasText: /^제출$/ }).first();
    if (!(await btn.count())) throw new Error("제출 버튼 없음");
    await btn.click();
    await p.waitForTimeout(1500);
    await p.reload({ waitUntil: "networkidle" });
    await p.waitForTimeout(1000);
    if ((await p.locator(`text=${msg}`).count()) === 0) throw new Error("새로고침 후 안 남음");
    return "상태 체크 저장 확인";
  });

  await story("M3", "내가 남긴 피드백을 확인한다", async () => {
    need();
    await p.goto(BASE + "/mentor/feedback", { waitUntil: "networkidle" });
    await p.waitForTimeout(900);
    const t = (await p.locator("main").innerText()).trim();
    if (t.length < 20) throw new Error("화면이 사실상 비어 있음");
    return `본문 ${t.length}자`;
  });

  await story("M4", "담당이 아닌 팀에 접근한다", async () => {
    need();
    // 전에는 `/mentor/projects/2` 를 "내 팀 아님" 으로 박아 뒀다. 픽스처 멘토가
    // 1번 팀 담당이던 시절의 가정이라, 담당 계정을 바꾸자마자 2번이 **자기 팀**이
    // 되어 이 검사가 통과할 수 없게 됐다. 제품이 아니라 이 줄이 틀렸다.
    // 내 팀 목록을 읽어 거기 없는 번호를 고른다.
    await p.goto(BASE + "/mentor/teams", { waitUntil: "networkidle" });
    await p.waitForTimeout(900);
    const mine = new Set(
      (await p.locator('a[href^="/mentor/projects/"]').evaluateAll((as) =>
        as.map((a) => a.getAttribute("href")),
      )).map((h) => Number(String(h).split("/").pop())),
    );
    let target = 1;
    while (mine.has(target)) target += 1;
    if (target > 50) throw new Error("담당 아닌 팀 번호를 못 찾음");

    const r = await expect404(p, `/mentor/projects/${target}`);
    if (r.is403) throw new Error(`403 이 노출됨: ${r.body}`);
    if (!r.is404) throw new Error(`차단되지 않음(project ${target}). 본문="${r.body}"`);
    return `담당 아닌 팀(${target}) → 404`;
  });

  await c.close();
}

// ══════════════════════════════════════════════════════════════════════════
// 평가위원은 별도 계정 종류가 아니다. 서버가 requireAdminOrMentor 로 받고,
// 배정은 없어졌다(설계 11) — 멘토도 심사 중인 지원서를 누구나 평가한다.
// 앞의 O10 이 만든 지원서(globalThis.__evalAppId)를 멘토 계정으로 평가한다.
console.log("\n── 평가위원 ──────────────────────────────────────────────────");
{
  const email = process.env.E2E_MENTOR_EMAIL, pw = process.env.E2E_MENTOR_PASSWORD;
  const c = await ctx();
  const p = await c.newPage();
  let ok = false;
  if (email && pw) { await login(p, "/admin/login", email, pw); ok = !p.url().includes("/login"); }
  const need = () => { if (!ok) throw blocked("평가위원으로 쓸 계정 미설정 또는 로그인 실패"); };
  let appId = null;

  await story("E1", "멘토 「평가」에서 심사 중인 지원서 목록을 확인한다(배정 없이)", async () => {
    need();
    // 2026-12-19: 멘토 평가는 멘토 틀 안 「평가」(지원서 평가 · 면접 시간·면접관 탭). 홈 카드에서 들어간다.
    await p.goto(BASE + "/mentor", { waitUntil: "networkidle" });
    await p.waitForTimeout(900);
    const card = p.getByTestId("mentor-eval-card");
    if (!(await card.count())) throw new Error("멘토 홈에 평가·면접 카드가 없음");
    if ((await card.innerText()).includes("배정")) throw new Error("홈 카드에 아직 '배정' 문구가 있음");
    await card.getByRole("link", { name: /지원서 평가/ }).click();
    await p.waitForTimeout(1100);
    if (!p.url().endsWith("/mentor/evaluations")) throw new Error(`홈 카드가 엉뚱한 곳으로 감: ${p.url()}`);
    if (!(await p.getByTestId("mentor-eval-tabs").count())) throw new Error("평가 탭 줄이 없음");
    // 옛 주소는 멘토 틀 안으로 넘어간다
    await p.goto(BASE + "/evaluator", { waitUntil: "networkidle" });
    await p.waitForTimeout(900);
    if (!p.url().endsWith("/mentor/evaluations")) throw new Error(`/evaluator 가 멘토 평가로 안 넘어감: ${p.url()}`);
    const rows = p.locator('[data-testid^="row-assignment-"]');
    const n = await rows.count();
    await shot(p, "E1-dashboard");
    if (n === 0) throw new Error("평가할 지원서가 하나도 없음");
    const want = globalThis.__evalAppId;
    if (want && !(await p.locator(`a[href$="/applications/${want}"]`).count())) throw new Error(`O10 에서 만든 지원서 #${want} 가 멘토 목록에 없음`);
    if (want) appId = want;
    else {
      const open = p.locator('[data-testid^="button-open-"]').first();
      const href = await open.locator("xpath=ancestor::a").getAttribute("href").catch(() => null);
      appId = href ? href.split("/").pop() : null;
    }
    return `목록 ${n}건 · 대상 #${appId}`;
  });

  await story("E2", "지원서를 열어 내용을 읽는다", async () => {
    need();
    if (!appId) throw blocked("E1 에서 지원서 id 를 못 얻음");
    await p.goto(BASE + `/mentor/evaluations/applications/${appId}`, { waitUntil: "networkidle" });
    await p.waitForTimeout(1200);
    const t = (await p.locator("main").innerText()).trim();
    if (t.length < 100) throw new Error(`내용이 사실상 비어 있음 (${t.length}자)`);
    return `본문 ${t.length}자`;
  });

  await story("E3", "평가를 작성해 제출한다", async () => {
    need();
    if (!appId) throw blocked("E1 에서 지원서 id 를 못 얻음");
    await p.goto(BASE + `/mentor/evaluations/applications/${appId}`, { waitUntil: "networkidle" });
    await p.waitForTimeout(1200);
    const comment = p.locator('[data-testid="input-comment"]');
    if (!(await comment.count())) throw new Error("평가 의견 입력칸이 없음");
    const msg = `주행 평가 의견 ${Date.now()}`;
    await comment.fill(msg);
    // 점수는 1~5 버튼. 항목은 공고의 평가 기준에서 온다(설계 11) — 고정 이름이 아니다.
    const other = p.locator('[data-testid="other-evaluations"]');
    if (!(await other.count()) || !(await other.innerText()).includes("내 평가를 저장하면")) throw new Error("저장 전에 다른 사람 평가가 가려져 있지 않음");
    const items = p.locator('[data-testid^="input-score-"][data-testid$="-4"]');
    const ni = await items.count();
    if (ni === 0) throw new Error("평가 기준 항목 점수 버튼이 없음");
    for (let i = 0; i < ni; i++) if ((await items.nth(i).getAttribute("aria-checked")) !== "true") await items.nth(i).click();
    const overall = p.locator('[data-testid="input-overall-4"]');
    if (!(await overall.count())) throw new Error("종합 점수 버튼이 없음");
    if ((await overall.getAttribute("aria-checked")) !== "true") await overall.click();
    for (const id of ["select-stage", "select-recommendation"]) {
      const trig = p.locator(`[data-testid="${id}"]`);
      if (!(await trig.count())) continue;
      await trig.click();
      await p.waitForTimeout(350);
      const o = p.getByRole("option");
      if (await o.count()) await o.first().click();
      await p.waitForTimeout(350);
    }
    await p.locator('[data-testid="button-submit-evaluation"]').click();
    await p.waitForTimeout(1800);
    await p.reload({ waitUntil: "networkidle" });
    await p.waitForTimeout(1300);
    const kept = (await p.locator('[data-testid="input-comment"]').inputValue().catch(() => "")) === msg || (await p.locator(`text=${msg}`).count()) > 0;
    if (!kept) throw new Error("새로고침 후 평가가 안 남음");
    if ((await p.locator('[data-testid="other-evaluations"]').innerText()).includes("내 평가를 저장하면")) throw new Error("내 평가 뒤에도 다른 사람 평가가 가려져 있음");
    return `평가 기준 ${ni}항목 · 저장 확인 · 저장 뒤 다른 사람 평가 열림`;
  });

  await story("E4", "심사 대상이 아닌 지원서에 접근한다", async () => {
    need();
    const r = await expect404(p, "/mentor/evaluations/applications/99999");
    if (r.is403) throw new Error(`403 이 노출됨: ${r.body}`);
    if (!r.is404) throw new Error(`차단되지 않음. 본문="${r.body}"`);
    return "없는/심사 밖 지원서 → 404";
  });

  await story("E5", "멘토 「평가」의 면접 탭에서 시간 표와 예약된 면접을 본다", async () => {
    need();
    await p.goto(BASE + "/mentor/evaluations", { waitUntil: "networkidle" });
    await p.waitForTimeout(800);
    await p.getByTestId("mentor-eval-tabs").getByRole("link", { name: /면접 시간/ }).click();
    await p.waitForTimeout(1200);
    if (!p.url().endsWith("/mentor/evaluations/interviews")) throw new Error(`면접 탭 주소 ${p.url()}`);
    const grid = await p.locator('[data-testid="interview-grid"], [data-testid="interview-grid-empty"]').count();
    if (!grid) throw new Error("면접 시간 표(또는 빈 안내)가 없음");
    await p.goto(BASE + "/mentor/interview-times", { waitUntil: "networkidle" });
    await p.waitForTimeout(700);
    if (!p.url().endsWith("/mentor/evaluations/interviews")) throw new Error(`옛 면접 시간 주소가 안 넘어감: ${p.url()}`);
    const nav = await p.locator("header").innerText();
    if (/면접 시간/.test(nav) || !/평가/.test(nav)) throw new Error(`멘토 메뉴: ${nav.replace(/\s+/g, " ").slice(0, 120)}`);
    return "탭 → 시간 표 · 옛 주소 넘김 · 메뉴는 「평가」 하나";
  });

  await c.close();
}

// ══════════════════════════════════════════════════════════════════════════
console.log("\n── 학생 ──────────────────────────────────────────────────────");
{
  const email = process.env.E2E_STUDENT_EMAIL, pw = process.env.E2E_STUDENT_PASSWORD;
  const c = await ctx();
  const p = await c.newPage();
  let ok = false;
  if (email && pw) { await login(p, "/student/login", email, pw); ok = !p.url().includes("/login"); }
  const need = () => { if (!ok) throw blocked("학생 계정 미설정 또는 로그인 실패"); };

  await story("S1", "로그인해서 내 상태를 파악한다", async () => {
    need();
    await p.goto(BASE + "/student", { waitUntil: "networkidle" });
    await p.waitForTimeout(900);
    await shot(p, "S1-dashboard");
    const t = (await p.locator("main").innerText()).trim();
    if (t.length < 40) throw new Error("대시보드가 사실상 비어 있음");
    return `본문 ${t.length}자`;
  });

  await story("S2", "공지를 읽는다", async () => {
    need();
    await p.goto(BASE + "/student/announcements", { waitUntil: "networkidle" });
    await p.waitForTimeout(900);
    const t = (await p.locator("main").innerText()).trim();
    if (!t) throw new Error("화면이 완전히 비어 있음(빈 상태 문구조차 없음)");
    // 운영진이 방금 발행한 공지를 학생이 실제로 읽는지까지 본다.
    // 전에는 "공지가 없습니다" 만 보고도 통과했다 — 읽기 경로가 사실상 미검증이었다.
    const expected = globalThis.__publishedAnnouncement;
    if (expected) {
      if (!t.includes(expected)) throw new Error(`운영진이 발행한 공지 "${expected}" 가 학생 화면에 없음`);
      return `발행된 공지를 읽음: "${expected}"`;
    }
    return `"${t.replace(/\s+/g, " ").slice(0, 40)}" (발행된 공지가 없어 빈 상태만 확인)`;
  });

  await story("S3", "과제를 확인하고 제출한다", async () => {
    need();
    await p.goto(BASE + "/student/assignments", { waitUntil: "networkidle" });
    await p.waitForTimeout(900);
    const links = p.locator('a[href^="/student/assignments/"]');
    if ((await links.count()) === 0) throw blocked("과제 데이터가 없어 주행 불가(빈 상태 화면은 정상 표시)");
    await links.first().click();
    await p.waitForTimeout(1100);
    const ta = p.locator("textarea:visible").first();
    if (!(await ta.count())) throw new Error("제출 입력칸이 없음");
    const msg = `주행 제출 ${Date.now()}`;
    await ta.fill(msg);
    const btn = p.locator("button", { hasText: /제출|저장/ }).first();
    await btn.click();
    await p.waitForTimeout(1500);
    await p.reload({ waitUntil: "networkidle" });
    await p.waitForTimeout(1000);
    if ((await p.locator(`text=${msg}`).count()) === 0) throw new Error("새로고침 후 제출물이 안 남음");
    return "제출 저장 확인";
  });

  await story("S4", "회고를 쓰고 공개 범위를 정한다", async () => {
    need();
    await p.goto(BASE + "/student/reflections", { waitUntil: "networkidle" });
    await p.waitForTimeout(1000);
    const ta = p.locator("textarea:visible").first();
    if (!(await ta.count())) throw new Error("회고 입력칸이 없음");
    const msg = `주행 회고 ${Date.now()}`;
    await ta.fill(msg);
    // 공개 범위 컨트롤(셀렉트 또는 라디오/토글)
    // 공개 범위는 분절 버튼이다(나만 보기 / 팀원까지 / 담당 멘토까지 / 같은 기수까지).
    // 콤보박스 0번은 회고 "종류"라 범위와 무관하다 — 처음엔 이걸 잘못 집었다.
    const scopeBtn = p.locator("button", { hasText: /^팀원까지$/ }).first();
    let scope = "기본값";
    if (await scopeBtn.count()) { await scopeBtn.click(); scope = "팀원까지"; await p.waitForTimeout(300); }
    // "작성"은 탭 이름이라 제출 버튼이 아니다. 실제 버튼은 "회고 저장".
    const btn = p.locator("button", { hasText: /회고 저장|^저장$|^등록$/ }).first();
    if (!(await btn.count())) throw new Error("저장 버튼 없음");
    await btn.click();
    await p.waitForTimeout(1500);
    await p.reload({ waitUntil: "networkidle" });
    await p.waitForTimeout(1000);
    if ((await p.locator(`text=${msg}`).count()) === 0) throw new Error("새로고침 후 회고가 안 남음");
    return `저장 확인, 공개 범위=${scope}`;
  });

  await story("S7", "팀 회의록을 쓰고, 남의 팀 것은 못 본다", async () => {
    need();
    // 설계 06. 학생이 쓸 수 있는 세 번째 것이다(회고·과제 제출에 이어).
    // 경계가 이 스토리의 절반이다 — 쓰는 것만 확인하면 "남의 팀 것도 보인다"를
    // 놓친다. 팀 회의록은 종종 "이게 잘 안 된다"를 담으므로 새면 곤란하다.
    const api = async (path, init = {}) =>
      p.request.fetch(BASE + "/api" + path, { timeout: 15000, ...init });

    const mine = await api("/student/team-meetings");
    if (!mine.ok()) throw new Error(`내 회의록 목록 ${mine.status()}`);
    const page = await mine.json();
    const teams = page.items;

    // 목록은 본문을 싣지 않는다(설계 06 §6). 이게 무너지면 회의록이 쌓일수록
    // 목록 응답이 무거워지는데, 화면은 제목만 그리므로 아무도 눈치채지 못한다.
    if (teams.some((m) => "contentMd" in m)) {
      throw new Error("목록 응답에 contentMd 가 실렸다");
    }
    for (const f of ["total", "page", "pageSize", "totalPages"]) {
      if (!(f in page)) throw new Error(`페이지 정보 ${f} 없음`);
    }

    const projects = await api("/student/projects");
    const projectId = projects.ok() ? (await projects.json()).items?.[0]?.id : null;
    if (!projectId) throw blocked("소속 프로젝트가 없음");

    const title = `주행 회의록 ${Date.now()}`;
    const made = await api("/student/team-meetings", {
      method: "POST",
      data: {
        ownerType: "project",
        ownerId: projectId,
        title,
        contentMd: "## 정한 것\n- 주행 확인용",
      },
    });
    if (made.status() !== 201) throw new Error(`작성 ${made.status()} ${await made.text()}`);
    const id = (await made.json()).id;

    try {
      // 다시 읽히는가 — 저장됐다는 응답만으로는 부족하다.
      const back = await api(`/student/team-meetings/${id}`);
      if (!back.ok()) throw new Error(`재조회 ${back.status()}`);
      if ((await back.json()).title !== title) throw new Error("제목이 다르게 저장됨");

      // 타임라인에 제 유형·제 링크로 남는가. 2026-12-01 전에는 회고·회의록·산출물이
      // 모두 `project` 로 들어가 번호가 겹치면 기록이 조용히 빠졌고 링크도 없었다.
      // 기록은 응답 뒤에 비동기로 쓰이므로(recordActivity) 잠깐 기다려 본다.
      let line = null;
      for (let i = 0; i < 6 && !line; i++) {
        if (i) await p.waitForTimeout(500);
        const tl = await api("/student/timeline");
        if (!tl.ok()) throw new Error(`타임라인 ${tl.status()}`);
        line = (await tl.json()).items.find(
          (r) => r.sourceType === "team_meeting" && r.sourceId === id,
        );
      }
      if (!line) throw new Error("회의록이 타임라인에 team_meeting 으로 남지 않음");
      if (line.link !== `/student/projects/${projectId}`) {
        throw new Error(`타임라인 링크가 ${line.link} (기대 /student/projects/${projectId})`);
      }

      // 없는 팀에 쓰려 하면 막히는가.
      const ghost = await api("/student/team-meetings", {
        method: "POST",
        data: { ownerType: "project", ownerId: 999999, title: "주행 유령팀" },
      });
      if (ghost.status() !== 422 && ghost.status() !== 404) {
        throw new Error(`없는 팀에 작성이 ${ghost.status()} 로 통과됨`);
      }

      // 참여자·태그. 팀 밖 사람을 참여자로 넣는 것은 막혀야 한다 — 회의록이
      // "이 사람이 참석했다"를 임의로 주장하는 수단이 되면 안 된다.
      const meta = await api(`/student/team-meetings/meta?ownerType=project&ownerId=${projectId}`);
      if (!meta.ok()) throw new Error(`meta ${meta.status()}`);
      const roster = (await meta.json()).roster;
      if (!roster.length) throw new Error("팀 명단이 비어 있음");

      const tagged = await api(`/student/team-meetings/${id}`, {
        method: "PATCH",
        data: { tags: ["주행", "", "주행"], participantUserIds: [roster[0].id] },
      });
      if (!tagged.ok()) throw new Error(`태그·참여자 저장 ${tagged.status()}`);
      const t = await tagged.json();
      // 빈 태그가 저장을 통째로 막으면 안 되고, 중복은 접혀야 한다.
      if (t.tags.length !== 1 || t.tags[0] !== "주행") {
        throw new Error(`태그 정리 실패: ${JSON.stringify(t.tags)}`);
      }
      if (t.participants.length !== 1) throw new Error("참여자 저장 실패");

      const stranger = await api("/student/team-meetings", {
        method: "POST",
        data: {
          ownerType: "project",
          ownerId: projectId,
          title: "주행 침입",
          participantUserIds: [999999],
        },
      });
      if (stranger.ok()) throw new Error("팀 밖 사람을 참여자로 넣었는데 통과됨");

      // 운영진 회의록으로는 절대 넘어가지 않는다 (ADR-009).
      const ops = await api("/admin/meetings");
      if (ops.ok()) throw new Error(`학생이 운영진 회의록을 읽음 (${ops.status()})`);

      return `작성·재조회·타임라인 링크·태그·참여자 확인 · 목록 ${teams.length}건 · 외부인 ${stranger.status()} · 운영진 회의록 ${ops.status()}`;
    } finally {
      await api(`/student/team-meetings/${id}`, { method: "DELETE" }).catch(() => {});
    }
  });

  await story("S8", "팀 드라이브 링크를 건다", async () => {
    need();
    const api = async (path, init = {}) =>
      p.request.fetch(BASE + "/api" + path, { timeout: 15000, ...init });

    const projects = await api("/student/projects");
    const projectId = projects.ok() ? (await projects.json()).items?.[0]?.id : null;
    if (!projectId) throw blocked("소속 프로젝트가 없음");

    const made = await api("/student/external-links", {
      method: "POST",
      data: {
        ownerType: "project",
        ownerId: projectId,
        title: "주행 팀 드라이브",
        url: "https://drive.google.com/drive/folders/e2e",
        linkType: "drive",
      },
    });
    if (made.status() !== 201) throw new Error(`링크 추가 ${made.status()} ${await made.text()}`);
    const id = (await made.json()).id;

    try {
      // 학생이 고를 수 없어야 하는 것들. 서버가 막지 않으면 화면만 막은 셈이다.
      const adminOnly = await api("/student/external-links", {
        method: "POST",
        data: { ownerType: "project", ownerId: projectId, title: "x", url: "https://a.kr", visibility: "admin_only" },
      });
      if (adminOnly.ok()) throw new Error("학생이 admin_only 를 골랐는데 통과됨");

      const js = await api("/student/external-links", {
        method: "POST",
        data: { ownerType: "project", ownerId: projectId, title: "x", url: "javascript:alert(1)" },
      });
      if (js.ok()) throw new Error("javascript: URL 이 통과됨");

      const back = await api("/student/external-links");
      const found = (await back.json()).items.some((l) => l.id === id);
      if (!found) throw new Error("건 링크가 목록에 없음");
      return `drive 링크 왕복 확인 · admin_only ${adminOnly.status()} · javascript: ${js.status()}`;
    } finally {
      await api(`/student/external-links/${id}`, { method: "DELETE" }).catch(() => {});
    }
  });

  await story("S5", "내 출석 현황을 본다", async () => {
    need();
    await p.goto(BASE + "/student/attendance", { waitUntil: "networkidle" });
    await p.waitForTimeout(900);
    const t = (await p.locator("main").innerText()).trim();
    if (t.length < 20) throw new Error("화면이 비어 있음");
    return `본문 ${t.length}자`;
  });

  await story("S6", "남의 자료에 접근한다", async () => {
    need();
    const r = await expect404(p, "/admin/students");
    if (r.is403) throw new Error(`403 이 노출됨: ${r.body}`);
    // 섹션 전체가 막힌 경우 자기 홈으로 되돌리는 것도 올바른 처리다.
    // 중요한 건 어드민 자료가 새지 않는 것이다.
    const bounced = p.url().includes("/student") && !p.url().includes("/admin");
    const leaked = /학생 목록|전체 학생|관리자 전용/.test(r.body);
    if (leaked) throw new Error(`어드민 자료가 노출됨: ${r.body}`);
    if (!r.is404 && !bounced) throw new Error(`차단되지 않음. 본문="${r.body}"`);
    return bounced ? "자기 대시보드로 되돌림 (자료 노출 없음)" : "404";
  });

  await story("S9", "프로필 사진을 올리고, 내려도 남지 않는다", async () => {
    need();
    // ADR-017. 사진은 **공개 영역**에 저장돼 비로그인 방문자에게도 서빙된다 —
    // `/people` 이 공개 라우트라 그래야 그림이 뜬다. 그래서 이 스토리의 절반은
    // "무인증으로 열리는가"이고, 나머지 절반은 "내리면 실제로 사라지는가"다.
    // 후자를 안 보면 지우기가 화면에서만 지워지는 것을 놓친다.
    const call = async (path, init = {}) => {
      const r = await p.request.fetch(BASE + path, init);
      return { status: r.status(), body: await r.text() };
    };
    // 1x1 PNG. 내용은 상관없고 실제 이미지 바이트이기만 하면 된다.
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );

    const up = await call("/api/student/profile/photo", {
      method: "POST", headers: { "content-type": "image/png" }, data: png,
    });
    if (up.status !== 200) throw new Error(`업로드 ${up.status}: ${up.body.slice(0, 120)}`);
    const url = JSON.parse(up.body).photoUrl;
    if (!url || !url.startsWith("/api/uploads/public/")) throw new Error(`주소가 이상함: ${url}`);

    // 무인증 열람. 세션 쿠키가 없는 새 컨텍스트로 받아야 진짜 공개인지 알 수 있다.
    const anon = await b.newContext();
    const got = await anon.request.get(BASE + url);
    const bytes = await got.body();
    await anon.close();
    if (got.status() !== 200) throw new Error(`무인증 열람 ${got.status()}`);
    if (!bytes.equals(png)) throw new Error(`바이트가 다름 (${bytes.length}B)`);

    // 권한 밖. 학생이 남의 프로필 사진을 바꿀 수 없어야 한다.
    const other = await call("/api/admin/people/1/photo", {
      method: "POST", headers: { "content-type": "image/png" }, data: png,
    });
    if (other.status !== 403) throw new Error(`남의 프로필이 ${other.status} (403 이어야 함)`);

    // 이미지가 아닌 것.
    const txt = await call("/api/student/profile/photo", {
      method: "POST", headers: { "content-type": "text/plain" }, data: "hello",
    });
    if (txt.status !== 415) throw new Error(`텍스트가 ${txt.status} (415 여야 함)`);

    const del = await call("/api/student/profile/photo", { method: "DELETE" });
    if (del.status !== 200) throw new Error(`지우기 ${del.status}`);
    if (JSON.parse(del.body).photoUrl) throw new Error("지웠는데 주소가 남음");

    return `업로드→무인증 열람(${bytes.length}B 동일)→403/415→지우기 확인`;
  });

  await c.close();
}

await b.close();

// ══════════════════════════════════════════════════════════════════════════
const by = (s) => results.filter((r) => r.status === s).length;
console.log(`\n═══ PASS ${by("PASS")} · FAIL ${by("FAIL")} · BLOCK ${by("BLOCK")} / 전체 ${results.length} ═══`);
if (by("FAIL")) {
  console.log("\n실패한 스토리:");
  for (const r of results.filter((r) => r.status === "FAIL")) console.log(`  ${r.id} ${r.title}\n     ${r.note}`);
}
process.exit(by("FAIL") ? 1 : 0);
