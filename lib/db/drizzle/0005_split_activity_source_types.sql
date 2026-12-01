-- 회고·팀 회의록·산출물 기록을 `project` 에서 각자의 유형으로 옮긴다. 표 구조는 그대로다
-- (source_type 은 text). 왜 나눴는지는 lib/db/src/schema/activity-records.ts 주석.
--
-- 자동 기록(recordActivity)이 쓴 줄만 옮긴다. 그 줄은 created_by 가 비어 있고 source_id 가
-- 있으며 제목이 코드가 만든 모양 그대로다. 운영진이 손으로 "프로젝트" 유형을 골라 넣은 줄은
-- created_by 가 채워져 있어서 건드리지 않는다(2026-12-01 운영 DB 에 1줄).
--
-- 2026-12-01 운영 DB 기준 예상: reflection 91 · team_meeting 123 · artifact 0, 남는 project 1.
-- 여러 번 돌려도 같다 — 두 번째부터는 조건에 맞는 줄이 없다.
UPDATE "activity_records" SET "source_type" = 'reflection', "updated_at" = now()
WHERE "source_type" = 'project' AND "created_by" IS NULL AND "source_id" IS NOT NULL
  AND "title" = '회고 작성';
--> statement-breakpoint
UPDATE "activity_records" SET "source_type" = 'team_meeting', "updated_at" = now()
WHERE "source_type" = 'project' AND "created_by" IS NULL AND "source_id" IS NOT NULL
  AND "title" LIKE '팀 회의록 — %';
--> statement-breakpoint
UPDATE "activity_records" SET "source_type" = 'artifact', "updated_at" = now()
WHERE "source_type" = 'project' AND "created_by" IS NULL AND "source_id" IS NOT NULL
  AND "title" LIKE '산출물 등록 — %';
