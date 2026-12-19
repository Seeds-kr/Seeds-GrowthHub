#!/usr/bin/env bash
# 전 검증을 한 번에 돌린다. systemd 타이머(seeds-verify.timer)가 매일 돌리고,
# 손으로도 같은 명령으로 돌릴 수 있다.
#
#   run.mjs      화면이 뜨는가 (반응형·내비·드래그)
#   stories.mjs  역할이 일을 끝낼 수 있는가 (쓰고 저장되고 다시 읽히는가)
#   routes.mjs   전 라우트가 여전히 렌더되는가
#   공개 주소    바깥(Cloudflare·터널)에서 첫 화면과 번들이 받아지는가
#
# 세 브라우저 검증은 같은 기계의 라우터(localhost:8088)를 직접 본다. 공개 주소로
# 돌리면 Cloudflare 가 이 서버를 LAX 가장자리로 보내, 첫 화면이 회마다 4~11초, 번들
# 하나가 6~20초로 흔들려 networkidle 30초 제한에 걸린다(2026-11-11 실측, 메인 서버·
# 송도서버 둘 다 LAX). 앱 고장이 아니다. 바깥 경로는 마지막 「공개 주소」 단계가 본다.
#
# **운영 DB 에 쓰지 않는다(2026-12-05~).** 매번 운영 DB 를 덤프해 사본(growthhub_verify)을
# 만들고, 그 사본을 쓰는 임시 API(127.0.0.1:18187)·라우터(18188)를 띄워 거기에 돌린다.
# 픽스처 계정·팀은 e2e/fixtures.mjs 가 사본에 만든다. 끝나면(실패해도) 전부 지운다.
# 전에는 운영에 직접 돌아 "스토리 주행…" 지원서·공지·과제가 매일 운영 화면에 쌓였다.
#
# 브랜치 시험에도 쓴다: REPO=<작업 트리> 로 부르면 그 트리의 빌드·마이그레이션으로 돈다
# (트리에서 api-server·seeds 를 먼저 빌드해 둘 것). 사본에는 REPO 의 마이그레이션을 먼저
# 적용하므로, 스키마가 바뀌는 브랜치도 운영을 건드리지 않고 시험할 수 있다.
#
# 실패하면 종료 코드가 0이 아니다. 타이머가 그걸 보고 journal 에 남긴다.
set -uo pipefail

DEFAULT_REPO=/home/harvester/Seeds-GrowthHub
REPO="${REPO:-$DEFAULT_REPO}"
# 브랜치 시험(REPO 가 운영 트리가 아님)은 새벽 점검과 기록·알림을 나누지 않는다.
# 2026-12-19 브랜치 시험이 verify.log·verify.last 를 덮고 '새벽 점검 실패' 알림을 두 번 보냈다.
if [ "$REPO" = "$DEFAULT_REPO" ]; then
  BRANCH_RUN=0; LOG=/home/harvester/seeds-preview/verify.log
else
  BRANCH_RUN=1; LOG=/home/harvester/seeds-preview/verify-branch.log
fi
export PATH="$HOME/.nvm/versions/node/v22.23.1/bin:$PATH"
set -a; . "$HOME/.secrets/seeds-preview.env"; set +a

# 127.0.0.1 이 아니라 localhost 여야 한다. 운영 API 의 세션 쿠키는 Secure 인데,
# 스토리의 p.request.fetch(Playwright 자체 네트워크)는 https: 아니면 호스트 이름이
# localhost 일 때만 그 쿠키를 싣는다. 127.0.0.1 이면 O11·S7·S8·S9 가 401 로 떨어진다
# (2026-11-11 실측). docs/gotchas.md 참고.
VERIFY_DB=growthhub_verify
API_PORT=18187
ROUTER_PORT=18188
export E2E_BASE_URL="http://localhost:$ROUTER_PORT"
PUBLIC_URL="${SEEDS_PUBLIC_URL:-https://seedsgrow.org}"
export E2E_ADMIN_EMAIL="$ADMIN_EMAIL"
export E2E_ADMIN_PASSWORD="$ADMIN_PASSWORD"

# 멘토·학생 축 자격증명은 여기 적지 않는다.
#
# 전에는 `${E2E_MENTOR_PASSWORD:-<픽스처 비밀번호>}` 처럼 기본값을 박아뒀다. 이 리포는
# 공개다 — 즉 라이브 호스트 주소(위 PUBLIC_URL)와 거기서 통하는 비밀번호를 나란히
# 게시한 셈이었다. 게다가 이 스크립트는 systemd 타이머가 매일 돌리므로, 검증이
# 통과한다는 것 자체가 "그 계정이 지금 살아 있다"는 뜻이었다.
#
# 그 값이 무엇이었는지는 여기 옮겨 적지 않는다 — 주석도 똑같이 공개된다.
# 지운 이력은 git 에 남아 있으므로, 실제 해결은 비밀번호 교체다(아래 참고).
#
# 이제 ~/.secrets/seeds-preview.env 에서만 온다(맨 위 `set -a; . …` 에서 이미 읽었다).
# 없으면 검증을 건너뛰지 말고 즉시 멈춘다 — 조용히 SKIP 으로 떨어지면
# 멘토·학생 축이 몇 달간 검증되지 않고 있어도 아무도 모른다.
for v in E2E_MENTOR_EMAIL E2E_MENTOR_PASSWORD E2E_STUDENT_EMAIL E2E_STUDENT_PASSWORD; do
  if [ -z "${!v:-}" ]; then
    echo "설정 오류: $v 가 비어 있습니다. ~/.secrets/seeds-preview.env 에 넣어 주세요." >&2
    echo "(ops/reset-test-data.sh 로 픽스처 계정을 지웠다면 실제 계정으로 바꿔야 합니다.)" >&2
    exit 78   # EX_CONFIG
  fi
done

# 공개 주소로 / 를 받고, 그 HTML 이 가리키는 JS 번들까지 받는다. 둘 다 받아져야 통과.
# 송도서버 1분 점검(~/apps/_ops/checks.d/seeds.conf)은 로컬 포트만 보므로,
# 공개 주소가 끊긴 걸 잡는 곳은 여기뿐이다.
check_public() {
  local html bundle code
  html=$(curl -fsS --compressed --max-time 60 "$PUBLIC_URL/" 2>&1) || { echo "/ 실패: $html"; return 1; }
  bundle=$(grep -oE '/assets/index-[A-Za-z0-9_-]+\.js' <<<"$html" | head -n1)
  [ -n "$bundle" ] || { echo "/ 응답에 번들 경로가 없다"; return 1; }
  code=$(curl -sS --compressed --max-time 60 -o /dev/null -w '%{http_code}' "$PUBLIC_URL$bundle" 2>&1)
  [ "$code" = 200 ] || { echo "$bundle → $code"; return 1; }
  echo "/ 와 $bundle 둘 다 받음"
}

# ── 사본 환경 ──────────────────────────────────────────────────────────────
PSQL=(docker exec -i seeds_growthhub_pg psql -U growthhub -v ON_ERROR_STOP=1)
UPLOADS="$(mktemp -d /tmp/seeds-verify-uploads.XXXX)"
port_pid() { ss -ltnp | grep ":$1 " | grep -oP 'pid=\K[0-9]+' | head -1; }
teardown() {
  for port in "$API_PORT" "$ROUTER_PORT"; do
    pid="$(port_pid "$port" || true)"; [ -n "$pid" ] && kill "$pid" 2>/dev/null
  done
  "${PSQL[@]}" -d postgres -qc "DROP DATABASE IF EXISTS $VERIFY_DB" >/dev/null 2>&1
  rm -rf "$UPLOADS" /tmp/seeds-verify-router.mjs
}
trap teardown EXIT
teardown_ports_only() { for port in "$API_PORT" "$ROUTER_PORT"; do pid="$(port_pid "$port" || true)"; [ -n "$pid" ] && kill "$pid" 2>/dev/null; done; sleep 1; }

setup_copy() {
  teardown_ports_only
  "${PSQL[@]}" -d postgres -qc "DROP DATABASE IF EXISTS $VERIFY_DB" -c "CREATE DATABASE $VERIFY_DB" || return 1
  docker exec seeds_growthhub_pg pg_dump -U growthhub growthhub | "${PSQL[@]}" -q -d "$VERIFY_DB" >/dev/null || return 1
  local url="${DATABASE_URL%/*}/$VERIFY_DB"
  (cd "$REPO/lib/db" && DATABASE_URL="$url" pnpm run migrate 2>&1 | tail -1) || return 1
  # 알림·메일은 끈다 — 사본에서 생긴 일이 운영 Discord 나 실제 메일함(설계 10 메일)으로 가면 안 된다.
  ( unset SEEDS_DISCORD_WEBHOOK_URL SEEDS_SMTP_USER SEEDS_SMTP_PASS
    DATABASE_URL="$url" PORT="$API_PORT" HOST=127.0.0.1 UPLOAD_DIR="$UPLOADS" \
      nohup node --enable-source-maps "$REPO/artifacts/api-server/dist/index.mjs" >"$UPLOADS/api.log" 2>&1 & )
  sed -e "s|^const ROOT = .*|const ROOT = \"$REPO/artifacts/seeds/dist/public\";|" \
      -e "s|port: 8087|port: $API_PORT|" "$REPO/ops/router.mjs" > /tmp/seeds-verify-router.mjs
  ( ROUTER_PORT="$ROUTER_PORT" nohup node /tmp/seeds-verify-router.mjs >"$UPLOADS/router.log" 2>&1 & )
  for _ in $(seq 1 30); do
    curl -fs -o /dev/null "http://localhost:$ROUTER_PORT/api/healthz" && return 0
    sleep 1
  done
  echo "임시 API 가 30초 안에 안 떴다:"; tail -5 "$UPLOADS/api.log"; return 1
}

cd "$REPO/e2e"
fail=0
{
  echo "════════════════════════════════════════════════════════"
  echo "검증 시작  $(date '+%Y-%m-%d %H:%M:%S')"

  echo "── 사본 환경 (운영 DB 덤프 → $VERIFY_DB, API :$API_PORT, 라우터 :$ROUTER_PORT) ──"
  if ! setup_copy; then
    echo "[setup] ← 실패. 브라우저 검증을 건너뛴다"
    exit 1
  fi
  if ! node fixtures.mjs 2>&1; then
    echo "[fixtures] ← 실패. 브라우저 검증을 건너뛴다"
    exit 1
  fi

  for s in run stories routes; do
    echo
    echo "── $s.mjs ──"
    if timeout 900 node "$s.mjs" 2>&1; then
      echo "[$s] 종료 0"
    else
      code=$?
      echo "[$s] 종료 $code  ← 실패"
      fail=1
    fi
  done

  echo
  echo "── 공개 주소 $PUBLIC_URL ──"
  if check_public; then
    echo "[public] 통과"
  else
    echo "[public] ← 실패"
    fail=1
  fi

  echo
  if [ "$fail" = 0 ]; then echo "결과: 전부 통과"; else echo "결과: 실패 있음"; fi
  # 블록 자신의 종료코드로 결과를 밖에 넘긴다. 아래 설명 참고.
  exit "$fail"
} | tee -a "$LOG"

# `{ … } | tee` 의 왼쪽은 **서브셸**이다. 그 안에서 `fail=1` 을 해도 바깥의
# `fail` 은 끝까지 0 이라, 전에는 `exit "$fail"` 이 언제나 0 을 돌려줬다.
# 머리주석은 "실패하면 종료 코드가 0 이 아니다" 라고 약속했지만 처음부터 지켜진
# 적이 없다. 2026-11-04 송도서버로 옮긴 뒤 브라우저가 없어 검증이 7일 연속
# 실패했는데, systemd 는 매번 성공으로 기록해 아무도 몰랐다.
#
# 그래서 블록이 스스로 `exit` 하고, 그 값을 PIPESTATUS 로 받는다. `tee` 쪽
# 종료코드(PIPESTATUS[1])는 보지 않는다 — 로그를 못 써도 검증 결과는 검증 결과다.
fail="${PIPESTATUS[0]}"

# ── 실패 알림 (2026-12-06 사용자 결정: 실패할 때만) ───────────────────────────
# SEEDS_VERIFY_WEBHOOK_URL(Discord 웹후크)이 있을 때만 보낸다 — 없으면 조용하다.
# 앱의 SEEDS_DISCORD_WEBHOOK_URL(동아리 운영 알림)과 일부러 따로 둔다: 기술 점검 실패가
# 동아리 채널에 뜨면 안 된다. 실패한 날마다 한 번, 그리고 실패 뒤 처음 통과한 날 "다시 통과" 한 번.
notify_verify() {
  local url="${SEEDS_VERIFY_WEBHOOK_URL:-}" state="$HOME/seeds-preview/verify.last" prev run msg
  [ "$BRANCH_RUN" = 1 ] && return 0  # 브랜치 시험은 새벽 점검 상태·알림을 건드리지 않는다
  prev="$(cat "$state" 2>/dev/null || echo pass)"
  if [ "$fail" = 0 ]; then echo pass > "$state"; else echo fail > "$state"; fi
  [ -n "$url" ] || return 0
  if [ "$fail" = 0 ]; then
    [ "$prev" = fail ] || return 0
    msg="✅ Seeds 새벽 점검 다시 통과 ($(date '+%m-%d %H:%M'))"
  else
    # 이번 회차 로그만(마지막 '검증 시작' 부터)에서 실패 줄을 뽑는다.
    run="$(awk '/검증 시작/{buf=""} {buf=buf $0 "\n"} END{printf "%s", buf}' "$LOG")"
    msg="❌ Seeds 새벽 점검 실패 ($(date '+%m-%d %H:%M'))
$(printf '%b' "$run" | grep -E '^FAIL|← 실패|\[setup\]|\[fixtures\] ←|BLOCK  ' | head -12)
로그: 송도서버 ~/seeds-preview/verify.log"
  fi
  # 메시지를 JSON 으로 감싸는 데 node 를 쓴다(이미 검증에 쓰는 것) — 따옴표·줄바꿈을 안전하게.
  MSG="$msg" node -e 'process.stdout.write(JSON.stringify({content: process.env.MSG.slice(0, 1900)}))' |
    curl -fsS -m 15 -H 'content-type: application/json' --data-binary @- "$url" >/dev/null 2>&1 || true
}
notify_verify

# 로그가 무한정 자라지 않게 최근 2000줄만 남긴다.
tail -n 2000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
exit "$fail"
