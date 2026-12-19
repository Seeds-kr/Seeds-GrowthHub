# 설계 10 — 지원자 계정 · 자동 심사 단계 · 면접 시간 고르기 · 가입 신청 · 메일

> 2026-12-19 사용자 결정. 관련: [08 모집 공고](08-recruitment.md) · [01 역할·권한](01-role-permissions.md) · ADR-007(알림)
>
> 회장 검토가 남은 값(면접 칸 길이·변경 마감·삭제 기한·문구)은 **설정값**으로 두고 코드에 박지 않는다.

## 1. 왜

- 지원자는 계정이 없어서 자기 진행 상황을 볼 수 없었고, 면접 일정은 운영진이 한 명씩 연락해 맞췄다.
- 심사 단계(접수·서류 검토 중·서류 검토 완료·면접 단계)를 운영진이 드롭다운으로 일일이 바꿨다. 평가 배정·평가 제출이라는 **사실**이 이미 있는데 같은 것을 두 번 적었다.
- 운영진·멘토 계정은 시스템 권한자가 대신 만들어 링크를 전달해야 했다.
- 사이트가 메일을 못 보내 결과 안내를 전부 손으로 했다.

## 2. 지원자 계정

- **역할 `applicant` 를 `USER_ROLES` 에 더한다.** 지원서를 낼 때 비밀번호(8자 이상)를 같이 받아 `users` 에 `role=applicant` 로 만든다. `applications.user_id` 로 잇는다.
- 지원자는 `/my-application` 만 쓴다. `requireAuth`(운영진·멘토·학생)에는 넣지 않는다 — 지원자가 학생 화면에 들어가면 안 된다.
- 이미 계정이 있는 이메일이면 409 `email_taken` — "이미 가입된 이메일입니다. 로그인해서 확인해 주세요." (운영진·멘토가 같은 이메일로 지원하는 경우는 드물고, 생기면 운영진이 처리한다.)
- 제출하면 바로 로그인된 상태가 되어 `/my-application` 으로 간다.
- **합격 → 학생 전환은 같은 계정**: `role` 을 `student` 로 바꾸고 `students` 행을 만든다. 활성화 링크가 필요 없다. 옛 지원서(계정 없음)는 지금처럼 링크로 전환한다.
- **불합격·철회 계정 삭제**: 최종 결정(불합격·철회) 시각 `applications.decided_at` 에서 `SEEDS_APPLICANT_PURGE_DAYS`(기본 7)일 뒤, 매일 정기 작업이
  - 지원자 계정(`users`, role=applicant)을 지우고
  - 지원서의 개인정보(이름·이메일·연락처·학교·서술형 답변)를 지운다. **단계·결과·유입 경로·공고는 남긴다** — 공고별 채널 성과(#67) 숫자가 사라지지 않게.
  - 남길 것과 지울 것의 경계는 회장 검토(개인정보 동의 문구)에 따라 바꿀 수 있다.

## 3. 심사 단계 자동 전이

`applications.application_status` 를 **사실이 생길 때 서버가** 바꾼다. 운영진 화면의 단계 드롭다운은 없앤다(예외용 「단계 직접 바꾸기」만 접어 둔다).

| 사실 | 단계 | 누가 |
|---|---|---|
| 지원서 제출 | `submitted` 접수 | 지원자 |
| 서류 평가자 배정(첫 1명) | `document_review` 서류 검토 중 | 운영진 |
| 배정된 서류 평가가 **모두** 제출됨 | `document_review_completed` 서류 검토 완료 | 평가자 |
| 「서류 합격」 | `interview` 면접 시간 고르는 중 | 운영진 |
| 「서류 불합격」 | 최종 결정 = 불합격, `final_decision_made` | 운영진 |
| 지원자가 면접 칸을 고름 | `interview_scheduled` 면접 예정 | 지원자 |
| 지원자가 고른 칸을 취소 | `interview` 로 되돌림 | 지원자 |
| 면접 기록 완료 | `interview_completed` 면접 완료 | 운영진 |
| 최종 결정 | `final_decision_made` | 운영진 |

- 평가자를 빼거나 더하면 다시 계산한다(`recomputeReviewStage`). 이미 서류 결정 이후 단계면 건드리지 않는다.
- 서류 합격/불합격은 `POST /admin/applications/:id/document-decision { pass, reason? }`. 불합격은 기존 최종 결정과 같은 결정 기록(decision_logs)을 남긴다.

## 4. 면접 시간 고르기 (when2meet 처럼, 선착순)

**표 `interview_slots`**: `recruitment_id` · `starts_at` · `duration_min`(기본 20) · `capacity`(기본 1) · `location_or_link`(비우면 공고 기본값) · `note`.
**`recruitments`** 에 `interview_location_or_link`(기본 장소·링크) · `interview_change_cutoff_hours`(기본 24 — 면접 시작 몇 시간 전까지 바꾸기·취소 가능).
**`interviews.slot_id`** — 고른 칸. 기존 `scheduled_at`·`location_or_link` 은 고를 때 칸에서 복사한다(면접 목록·평가 화면이 그대로 읽는다).

- 운영진: 면접 화면에서 공고를 고르고 **날짜 + 시작~끝 + 칸 길이 + 칸당 인원**으로 칸을 한 번에 만든다. 칸마다 링크·장소를 바꿀 수 있다. 예약이 있는 칸은 지우지 못한다(409).
- 지원자: 단계가 `interview`·`interview_scheduled` 이고 결과가 미정일 때만 칸 목록을 본다. **남은 자리 수만 보이고 링크는 안 보인다.** 고르면 그 칸의 링크·장소가 내 화면에 보인다.
- 선착순: 고르기는 트랜잭션에서 칸 행을 `FOR UPDATE` 로 잠그고 예약 수 < 정원일 때만 넣는다. 꽉 찼으면 409 `slot_full`.
- 바꾸기·취소는 지금 칸의 시작 `cutoff` 시간 전까지만(409 `change_closed`).
- **링크가 보이는 사람**: 그 칸을 고른 지원자 본인, 모집 담당 운영진, 그 지원서의 평가자(평가 화면에 시간·링크 표시).

## 5. 운영진·멘토 가입 신청

**표 `account_requests`**: `kind`(admin|mentor) · `name` · `email` · `password_hash` · `phone` · `affiliation` · `role_title` · `bio` · `status`(pending|approved|rejected) · `reviewed_by` · `reviewed_at` · `reject_reason`.

- 공개 화면 `/join`. 소개는 "지금 써도 되고, 수락된 뒤 '내 프로필'에서 언제든 고칠 수 있습니다" 안내. IP 기준 속도 제한.
- 신청은 `users` 가 아니다 — 수락 전에는 로그인되지 않는다. 그 이메일로 로그인하면 비밀번호가 맞을 때만 "가입 신청을 검토 중입니다"(403 `signup_pending`).
- **총괄(program_lead)만** 사람 화면의 「가입 신청」에서 수락·거절한다(`requireOpsRole('program_lead')` — 총괄만 통과한다).
  - 운영진 수락: 운영진 권한을 골라 `users`(role=admin) 를 만든다. 비밀번호는 신청 때 정한 것.
  - 멘토 수락: **기존 멘토 프로필에 잇거나**(계정 없는 프로필 목록) **새 프로필을 만든다**(신청 때 쓴 소속·직함·소개로, 공개는 꺼 둔 채).
  - 거절: 사유(선택)와 함께 `rejected`, 비밀번호 해시는 지운다.
- 알림: Discord 채널에는 올리지 않는다(알림 범위 확대는 제품 결정 — 따로 묻는다). 총괄의 사람 메뉴에 대기 건수 배지.

## 6. 메일 (ADR-007 갱신)

- ADR-007 은 "메일 없음" 이었다. 2026-12-19 사용자 결정으로 **지원자·가입 신청자 본인에게 보내는 결과 안내 메일**만 연다. 운영 알림(Discord)은 그대로.
- 보내는 곳: `seedsgrow.org@gmail.com` (Gmail SMTP, 앱 비밀번호). 송도 `~/.secrets/seeds-preview.env` 의 `SEEDS_SMTP_USER`·`SEEDS_SMTP_PASS`. 없으면 메일만 조용히 꺼진다(화면 기능은 그대로).
- 보내는 때: 지원 접수 · 서류 결과 · 면접 확정(시간·링크) · 최종 결과 · 가입 신청 수락/거절. 모두 `communication_logs`(channel=email)에 남아 「발송 이력」에서 보인다.
- 보내기는 응답을 막지 않는다(실패해도 요청은 성공, 이력에 failed).

## 7. 화면

| 누구 | 화면 |
|---|---|
| 지원자 | `/apply` 에 비밀번호·확인 + 계정 안내 · `/my-application` 진행 단계 · 면접 칸 고르기·바꾸기·취소 · 내 면접 시간·링크 |
| 운영진(모집) | 지원서 상세: 단계 드롭다운 대신 단계 표시 + 「서류 합격/불합격」 · 면접 화면: 공고별 칸 만들기·예약 현황 · 공고 수정: 기본 면접 장소·링크, 변경 마감 |
| 평가자 | 평가 화면에 면접 시간·링크 |
| 신청자 | `/join` |
| 총괄 | 사람 → 「가입 신청」 탭(수락·거절) + 배지 |

## 8. 마이그레이션 (0011)

- `applications.user_id`(→ users, set null)·`decided_at`
- `recruitments.interview_location_or_link`·`interview_change_cutoff_hours`
- `interview_slots` 새 표, `interviews.slot_id`(→ interview_slots, restrict)
- `account_requests` 새 표
- `users.role` 은 text 라 DDL 없음(`applicant` 값만 늘어남)

모두 더하기만 한다. 운영 DB 는 지원서 0건이라 옮길 데이터가 없다. 배포 전 백업 `~/backups-adhoc/growthhub-pre0011-*.sql.gz`.
