# 함정 (Seeds GrowthHub)

이 레포에서 일하기 전에 읽는다. **한 번 당한 것만** 적는다 — 일반론이 아니라
실제로 시간을 잃은 지점이다.

## `seeds-preview/` 의 스크립트는 레포 사본이 아닐 수 있다

`seeds-backup.service` 는 레포의 `ops/backup.sh` 가 아니라
`/home/harvester/seeds-preview/backup.sh` 를 돌린다. 이게 **복사본**이라
한쪽만 고치면 갈라진다.

2026-08-19 실제로 갈라져 있었다. 배포본에는 8-15 에 추가된 업로드 파일 백업이
있었고 **레포본에는 없었다.** 레포만 보고 "백업이 DB 만 뜬다"고 판단하면 틀린다
— 방향이 반대였다.

**적용.**

- `ops/*.sh` 를 고쳤으면 `seeds-preview/` 쪽이 사본인지 링크인지 먼저 본다.
- 반대로 라이브 동작을 판단할 때 레포 사본만 읽지 않는다. 도는 것은 배포본이다.
- `backup.sh` 는 2026-08-19 에, `router.mjs` 는 2026-11-11 에 레포를 가리키는
  심볼릭 링크로 바꿔 단일 출처로 만들었다. 아무 데서도 부르지 않던 `preview.sh` 는
  2026-12-01 에 `preview.sh.retired-20261201` 로 이름을 바꿔 은퇴시켰다(실행 권한도 뺐다).
- `ops/systemd/` 도 사본이다. 설치된 것은 `/etc/systemd/system/` 에 있다.
  2026-11-11 에 `seeds-api`·`seeds-router` 사본이 설치본보다 낡아 있었다
  (`User=harvester`·DB 의존이 빠짐). 유닛을 고치면 양쪽을 같이 고친다.

## `node e2e/stories.mjs` 를 직접 돌리면 결과가 거짓말을 한다

진입점은 **`ops/verify.sh`** 다. 그게 두 가지를 세팅한다.

```
E2E_BASE_URL=http://localhost:8088           # 스크립트 기본값은 http://127.0.0.1:8088
E2E_ADMIN_EMAIL / _PASSWORD                  # ADMIN_EMAIL 에서 매핑. env 파일엔 없다
```

`~/.secrets/seeds-preview.env` 에는 `E2E_MENTOR_*`·`E2E_STUDENT_*` 만 있고
**`E2E_ADMIN_*` 은 없다.** 그래서 직접 돌리면 운영진 스토리 11개가 통째로
BLOCK 되고, 평문 `127.0.0.1` 로는 세션 쿠키가 안 실려 일부 학생 스토리가
401 로 떨어진다. **제품은 멀쩡한데 회귀처럼 보인다.**

**`localhost` 와 `127.0.0.1` 은 같은 곳이 아니다 — 쿠키에겐.** 운영 API 는 세션
쿠키에 `Secure` 를 붙인다. 화면(Chromium)은 둘 다 안전한 출처로 보고 쿠키를
싣지만, 스토리가 API 를 직접 부르는 `p.request.fetch` 는 Playwright 자체 네트워크
스택이라 `https:` 이거나 호스트 이름이 `localhost`·`*.localhost` 일 때만 `Secure`
쿠키를 보낸다(playwright-core 1.62.1 `isLocalHostname`). 그래서 `127.0.0.1` 로
돌리면 화면 스토리는 통과하고 O11 같은 API 스토리만 401 BLOCK 이 된다.
`ops/verify.sh` 가 `localhost` 를 쓰는 이유다(2026-11-11 확인).

2026-08-19 에 이걸로 세 번 헛짚었다. BLOCK 문구가 "계정 미설정 **또는** 로그인
실패" 라 로그인 실패 쪽으로만 읽었고, 그 앞에 속도 제한에 걸린 적이 있어서
그쪽이라고 지레짐작했다.

**적용.**

- 스토리를 돌릴 땐 `bash ops/verify.sh`. 직접 실행한 결과로 회귀를 판정하지 않는다.
- 로그인 제한은 **IP|이메일당 5분 10회**다. 손으로 검증 로그인을 섞은 직후에
  돌리면 진짜로 걸린다 — 둘을 구분하려면 창을 비우고 한 번만 돌린다.

## drizzle `sql` 하위 쿼리 안의 `${table.id}` 는 다른 표의 id 가 될 수 있다

조인이 없는 `db.select({...}).from(contactsTable)` 에서 drizzle 은 `${contactsTable.id}` 를 표 이름 없이
`"id"` 로 내보낸다. 그걸 `(select … from tracker_items i where i.contact_id = ${contactsTable.id})` 같은
**하위 쿼리 안**에 넣으면 PostgreSQL 은 가장 가까운 `"id"` — 하위 쿼리 쪽 `i.id` — 로 읽는다.
오류 없이 틀린 숫자가 나오거나(유입 경로 성과의 면접 진출·전환 수, #67), 운 좋으면 모호함 오류로 500 이 난다(연락처록, 2026-12-06).

하위 쿼리에서 바깥 표를 가리킬 땐 **`"contacts"."id"` 처럼 표 이름까지 직접 쓴다.** 조인이 있는 쿼리는
drizzle 이 표 이름을 붙여 우연히 맞지만, 같은 방식으로 맞춰 둔다. 숫자가 0 인 시험 데이터로는 안 드러나므로
스토리에서 0 이 아닌 값을 한 번은 확인한다(O12 가 면접 진출·전환 1 을 본다).

## 검증 사본에는 진짜 운영 데이터가 같이 있다 — 픽스처만 있다고 가정하지 않는다

검증은 운영 DB 를 그대로 떠서 돈다(#64). 그래서 운영진이 진짜로 만든 것 — 열린 모집 공고, 기수,
운영 프로젝트 할 일 — 이 픽스처 옆에 같이 있다. 2026-12-19 운영에서 모집 공고 하나를 열자
열린 공고가 둘이 되어 ① 픽스처 지원이 409 `recruitment_required` 로 막혀 검증 전체가 건너뛰어졌고
② 지원 화면에 「지원할 모집」 선택이 생겨 A2 가 실패했다. 기수도 둘이라 O9 가 첫 항목(진짜 기수)에
과제를 내서 S3 가 오래 BLOCK 이었다.

**적용.**

- 픽스처·스토리는 대상을 **이름으로 골라** 쓴다(`검증 기수`·`검증 모집` …). "첫 항목" 이나 "하나뿐" 에
  기대지 않는다. `pickCombobox` 는 `검증` 이 들어간 항목을 먼저 고른다.
- 브랜치 시험(`REPO=<트리> bash ops/verify.sh`)은 `verify-branch.log` 에 쓰고 `verify.last`·실패 알림을
  건드리지 않는다. 전에는 브랜치 시험 실패가 '새벽 점검 실패' 알림으로 나갔다.

## 송도 pnpm 은 12 다 — 그냥 `pnpm install` 은 ERR_PNPM_IGNORED_BUILDS 로 멈춘다

로컬(10.x)과 달리 송도서버의 pnpm 은 12.25 이고, 빌드 스크립트 승인을 엄격히 따진다(`strictDepBuilds`).
`@google/genai`·`esbuild`·`protobufjs` 의 빌드 스크립트가 승인 목록에 없어서 `pnpm install --frozen-lockfile`
이 **에러로 끝난다**(2026-12-19, 노션식 편집기 `@tiptap/*` 를 처음 넣을 때). 그 셋은 빌드 스크립트 없이도 동작한다.

**적용.**

- 의존성이 바뀐 배포에서는 `pnpm install --frozen-lockfile --config.strict-dep-builds=false` 로 설치한다.
- api-server 는 의존성을 번들한다 — 서버 쪽 새 패키지도 송도 설치를 거친다. 꼭 필요하지 않으면 Node 기본 모듈로
  해결한다(결과 메일은 그래서 `node:tls` 로 직접 SMTP 를 말한다, `lib/mail.ts`).
- 지원서 제출 응답은 **지원자로 로그인시킨다**(Set-Cookie). 운영진 쿠키로 API 를 부르는 스크립트·스토리에서
  지원서를 내면 운영진 세션이 지원자로 바뀐다 — 따로 연 요청 컨텍스트로 낸다(fixtures·O12·O16).
