#!/usr/bin/env bash
# 배포 — 커밋된 코드(HEAD) → 백엔드(EC2 rsync(삭제 없음) + docker compose build + alembic upgrade + 재시작)
#        → 프런트(main 푸시 → Amplify 반영 확인) + 슬랙 알림(시작 · 끝 · 멈춤).
#
# 사용법:
#   bash deploy/redeploy.sh
#   프런트만 바뀌어도 이걸로 한다 — 백엔드 이미지는 캐시라 금방 끝나고, 슬랙 알림이 같이 나간다.
#   Amplify 반영까지 기다리느라 몇 분 걸린다. Claude 세션에서는 백그라운드로 돌린다
#   (Bash 시간 제한에 걸려 끊기면 슬랙에 "멈췄어요"가 잘못 나간다).
#
# 환경변수 (기본값 = 신 계정 787418837344 운영):
#   EC2_HOST    ubuntu@43.201.172.34         (Elastic IP, admix-backend)
#   SSH_KEY     ~/.ssh/admix-key.pem
#   REPO_DIR    /home/ubuntu/ooh-recommend
#   ASSUME_YES  1 이면 바뀌는 파일 확인을 묻지 않는다
#   FRONT_URL   https://www.admix.co.kr      (프런트 반영을 확인할 주소)
#   FRONT_WAIT  900                          (Amplify 반영을 기다리는 최대 초)
#   SLACK_WEBHOOK_URL  슬랙 Incoming Webhook 주소. 없으면 ~/.config/admix/slack-webhook 파일을 읽는다.
#                      둘 다 없으면 알림 없이 배포만 한다.
#
# 동작 (단계마다 걸린 시간을 찍고, 끝에 모아서 보여 준다):
#   1) main 인지 · 원격 main 이 앞서 있지 않은지 확인하고, HEAD 를 임시 폴더로 꺼낸다(git archive)
#   2) rsync -c dry-run 으로 바뀌는 파일과 배포할 커밋 목록을 보여 주고 확인
#      → 슬랙 "배포 시작합니다" + 커밋 목록 + 새 마이그레이션
#   3) rsync -ac (삭제 없음)
#   4) docker compose build backend   — 이미지만 새로 만든다(운영 컨테이너는 그대로 돈다)
#   5) alembic upgrade head           — 새 이미지로 일회용 컨테이너를 띄워 먼저 돌린다(새 코드가 없는 칸을 찾지 않게)
#   6) docker compose up -d backend   — 새 이미지로 교체
#   7) /health 확인 → EC2 $REPO_DIR/.deployed-commit 에 배포한 커밋을 적는다
#   8) main 푸시 → FRONT_URL 의 Next 빌드 번호가 바뀔 때까지 기다린다(Amplify 반영)
#      → 슬랙 "배포를 마쳤습니다"
#   중간에 멈추면(오류 · Ctrl-C) 슬랙에 "배포가 멈췄어요"와 멈춘 단계를 보낸다.
#
# 커밋 목록 = (EC2 의 .deployed-commit 과 origin/main 중 오래된 쪽) .. HEAD.
#
# 주의:
#  - --delete 를 쓰지 않는다. EC2 에는 로컬에 없는 서버 전용 파일(docs, 자료, backend/secrets/,
#    backend/.env.bak*, seed/, backups/ 등)이 있어서 지우면 안 된다.
#  - 꺼낸 파일은 시각이 서버와 달라서 rsync 는 -c(내용 비교)로 바뀐 파일만 보낸다.
#  - 데모 시드 스크립트·로컬 개발용 파일은 보내지 않는다(RSYNC_EXCLUDES).
#  - 항상 **monorepo 루트** 를 rsync 한다. backend/ 단독으로 보내면 디렉토리가 평탄화돼서
#    docker-compose 의 `build.context: ./backend` 가 깨진다 (과거 사고 이력 있음).
#  - EC2 의 backend/.env 는 git 에 없어 보내지 않는다. 새 시크릿이 필요하면 EC2 에서 직접 수정.
#  - 신 계정은 DB 가 RDS 이고 postgres 컨테이너를 안 띄운다. 그래서 compose 에 반드시
#    `-f docker-compose.newacct.yml` 를 포함해야 한다(DATABASE_URL→RDS, postgres 컨테이너 미기동).
#    이게 빠지면 backend 가 로컬 postgres(빈 DB)로 붙어 위험하다.
#  - AI 추천(recommend_react·ai_index)이 바뀌면 Lambda `admix-ai-agent` 는 따로 갱신해야 한다(deploy/README.md).

set -euo pipefail

EC2_HOST="${EC2_HOST:-ubuntu@43.201.172.34}"
SSH_KEY="${SSH_KEY:-$HOME/.ssh/admix-key.pem}"
REPO_DIR="${REPO_DIR:-/home/ubuntu/ooh-recommend}"
COMPOSE="docker compose --env-file backend/.env -f docker-compose.yml -f docker-compose.prod.yml -f docker-compose.newacct.yml"
FRONT_URL="${FRONT_URL:-https://www.admix.co.kr}"
FRONT_WAIT="${FRONT_WAIT:-900}"

SLACK_WEBHOOK_URL="${SLACK_WEBHOOK_URL:-}"
SLACK_WEBHOOK_FILE="$HOME/.config/admix/slack-webhook"
if [ -z "$SLACK_WEBHOOK_URL" ] && [ -f "$SLACK_WEBHOOK_FILE" ]; then
  SLACK_WEBHOOK_URL="$(tr -d '[:space:]' < "$SLACK_WEBHOOK_FILE")"
fi

# 스크립트 위치 기준 monorepo 루트 — 어디서 실행해도 같은 동작.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [ ! -f "$SSH_KEY" ]; then
  echo "ERROR: SSH key not found at $SSH_KEY" >&2
  echo "  사용:  SSH_KEY=/path/to/key.pem bash deploy/redeploy.sh" >&2
  exit 1
fi

SSH_OPTS=(-i "$SSH_KEY" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10)

RSYNC_EXCLUDES=(
  --exclude='.DS_Store'
  --exclude='._*'
  # 로컬 데모 데이터·개발용 — 운영에 보내지 않는다.
  --exclude='backend/scripts/seed_demo_media.py'
  --exclude='backend/scripts/seed_demo_moving_media.py'
  --exclude='backend/scripts/seed_demo_plans.py'
  --exclude='backend/scripts/seed_demo_collabs.py'
  --exclude='scripts/dev-up.sh'
  --exclude='frontend/next-env.d.ts'
)

# 단계별 걸린 시간 — 끝에 모아서 보여 준다.
TIMINGS=()
STEP_NAME=""
LAST_STEP=""
STEP_START=0
step() {
  finish_step
  STEP_NAME="$1"
  LAST_STEP="$1"
  STEP_START=$SECONDS
  echo
  echo "==> $1"
}
finish_step() {
  if [ -n "$STEP_NAME" ]; then
    TIMINGS+=("$(printf '%4ds  %s' $((SECONDS - STEP_START)) "$STEP_NAME")")
  fi
  STEP_NAME=""
}
remote() {
  ssh "${SSH_OPTS[@]}" "$EC2_HOST" "set -euo pipefail; cd $REPO_DIR; $1"
}
elapsed() {
  if [ "$SECONDS" -ge 60 ]; then
    echo "$((SECONDS / 60))분 $((SECONDS % 60))초"
  else
    echo "${SECONDS}초"
  fi
}

# 슬랙에 글 하나. 알림이 실패해도 배포는 멈추지 않는다.
slack() {
  [ -n "$SLACK_WEBHOOK_URL" ] || return 0
  printf '%s' "$1" | python3 -c '
import json, sys
t = sys.stdin.buffer.read().decode("utf-8")
t = t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
sys.stdout.write(json.dumps({"text": t}))' \
    | curl -fsS -m 10 -o /dev/null -H 'Content-Type: application/json' --data-binary @- "$SLACK_WEBHOOK_URL" \
    || echo "(슬랙 알림을 보내지 못했어요 — 배포는 계속합니다)" >&2
}

# 운영 프런트의 Next 빌드 번호(RSC 데이터의 "b"). Amplify 가 새로 배포하면 바뀐다. 못 읽으면 빈 값.
front_build_id() {
  { curl -s -m 10 "$FRONT_URL/" || true; } | grep -o '\\"b\\":\\"[^\\]*' | head -1 | sed 's/.*\\"//' || true
}

SRC=""
NOTIFIED_START=0
FINISHED=0
on_exit() {
  if [ -n "$SRC" ]; then rm -rf "$SRC"; fi
  if [ "$NOTIFIED_START" = 1 ] && [ "$FINISHED" != 1 ]; then
    slack "❌ 배포가 멈췄어요 — ${LAST_STEP}
터미널 로그를 확인해 주세요."
  fi
}
trap on_exit EXIT

if [ -z "$SLACK_WEBHOOK_URL" ]; then
  echo "(슬랙 알림 꺼짐 — $SLACK_WEBHOOK_FILE 가 없습니다)"
fi

step "1/8 확인 · HEAD 꺼내기 ($(git -C "$ROOT" rev-parse --short HEAD))"
BRANCH="$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)"
if [ "$BRANCH" != "main" ]; then
  echo "ERROR: main 브랜치에서만 배포합니다(지금: $BRANCH)." >&2
  exit 1
fi
git -C "$ROOT" fetch -q origin main
HEAD_SHA="$(git -C "$ROOT" rev-parse HEAD)"
ORIGIN_SHA="$(git -C "$ROOT" rev-parse origin/main)"
if ! git -C "$ROOT" merge-base --is-ancestor "$ORIGIN_SHA" "$HEAD_SHA"; then
  echo "ERROR: 원격 main 에 로컬에 없는 커밋이 있습니다. 먼저 받아서 합친 뒤 배포하세요." >&2
  git -C "$ROOT" log --oneline "$HEAD_SHA..$ORIGIN_SHA" >&2
  exit 1
fi
if [ -n "$(git -C "$ROOT" status --porcelain)" ]; then
  echo "커밋 안 된 변경은 배포하지 않습니다(커밋된 HEAD 만 보냄)."
fi
SRC="$(mktemp -d)"
# checkout-index 는 HEAD 가 아니라 인덱스(스테이징)를 꺼내므로 archive 를 쓴다.
git -C "$ROOT" archive HEAD | tar -x -C "$SRC"

# 지난 배포 이후 커밋 — 백엔드 기록(.deployed-commit)과 프런트(origin/main) 중 오래된 쪽부터.
PREV_SHA="$(ssh "${SSH_OPTS[@]}" "$EC2_HOST" "cat $REPO_DIR/.deployed-commit 2>/dev/null || true" | tr -d '[:space:]')"
BASE_SHA="$ORIGIN_SHA"
if [ -n "$PREV_SHA" ] && git -C "$ROOT" merge-base --is-ancestor "$PREV_SHA" "$ORIGIN_SHA" 2>/dev/null; then
  BASE_SHA="$PREV_SHA"
fi
COMMITS="$(git -C "$ROOT" log --no-merges --format='%s' "$BASE_SHA..$HEAD_SHA")"
MIGRATIONS="$(git -C "$ROOT" diff --name-only --diff-filter=A "$BASE_SHA" "$HEAD_SHA" -- backend/alembic/versions/ \
  | sed 's#.*/##; s/\.py$//' | paste -sd, - | sed 's/,/, /g')"

step "2/8 바뀌는 파일 · 커밋 확인 (rsync -c dry-run)"
CHANGES="$(rsync -acn --itemize-changes "${RSYNC_EXCLUDES[@]}" \
  -e "ssh ${SSH_OPTS[*]}" "$SRC/" "$EC2_HOST:$REPO_DIR/" | grep '^[<>c]f' || true)"
BACKEND=1
if [ -z "$CHANGES" ]; then
  if [ "$HEAD_SHA" = "$ORIGIN_SHA" ]; then
    echo "바뀌는 파일도, 푸시할 커밋도 없음 — 배포할 것이 없습니다."
    exit 0
  fi
  BACKEND=0
  echo "서버 파일은 이미 HEAD 와 같음 — 백엔드는 건너뛰고 프런트(main 푸시)만 합니다."
else
  echo "$CHANGES"
  echo "($(echo "$CHANGES" | wc -l | tr -d ' ')개)"
fi
echo
echo "배포할 커밋 (${BASE_SHA:0:7}..${HEAD_SHA:0:7}):"
if [ -n "$COMMITS" ]; then
  echo "$COMMITS" | sed 's/^/  - /'
else
  echo "  (새 커밋 없음)"
fi
if [ -n "$MIGRATIONS" ]; then
  echo "새 마이그레이션: $MIGRATIONS"
fi
if [ "${ASSUME_YES:-0}" != "1" ]; then
  read -r -p "이대로 배포할까요? [y/N] " answer
  case "$answer" in
    [yY]) ;;
    *) echo "중단했습니다."; exit 1 ;;
  esac
fi

# 슬랙 목록은 짧게 — 커밋 제목 앞 "feat(partners): " 같은 머리를 떼고, " + " 로 이은 내용을 한 줄씩 나눈다.
ITEMS="$(printf '%s\n' "$COMMITS" | sed -E 's/^[a-z]+(\([^)]*\))?!?: *//' \
  | awk '{ n = split($0, a, / \+ /); for (i = 1; i <= n; i++) if (a[i] != "") print a[i] }')"
START_MSG="🚀 배포 시작합니다 (${HEAD_SHA:0:7})"
if [ -n "$COMMITS" ]; then
  ITEM_COUNT="$(echo "$ITEMS" | wc -l | tr -d ' ')"
  START_MSG+=$'\n'"$(echo "$ITEMS" | head -30 | sed 's/^/• /')"
  if [ "$ITEM_COUNT" -gt 30 ]; then
    START_MSG+=$'\n'"…외 $((ITEM_COUNT - 30))개"
  fi
else
  START_MSG+=$'\n'"• 새 커밋 없음 (서버 파일만 맞춰요)"
fi
if [ -n "$MIGRATIONS" ]; then
  START_MSG+=$'\n'"마이그레이션: $MIGRATIONS"
fi
if [ "$BACKEND" = 0 ]; then
  START_MSG+=$'\n'"프런트만 배포해요."
fi
slack "$START_MSG"
NOTIFIED_START=1

if [ "$BACKEND" = 1 ]; then
  step "3/8 rsync (삭제 없음)"
  rsync -ac "${RSYNC_EXCLUDES[@]}" -e "ssh ${SSH_OPTS[*]}" "$SRC/" "$EC2_HOST:$REPO_DIR/"

  step "4/8 이미지 빌드 (운영은 그대로 도는 중)"
  remote "$COMPOSE build backend 2>&1 | tail -15"

  step "5/8 alembic upgrade head (새 코드보다 먼저)"
  remote "$COMPOSE run --rm --no-deps backend alembic upgrade head 2>&1 | tail -15"

  step "6/8 새 이미지로 교체"
  remote "$COMPOSE up -d backend 2>&1 | tail -5"

  step "7/8 /health 확인"
  ok=0
  for _ in $(seq 1 30); do
    if ssh "${SSH_OPTS[@]}" "$EC2_HOST" "curl -sf -m 5 http://127.0.0.1:8000/health" >/dev/null 2>&1; then
      ok=1
      break
    fi
    sleep 2
  done
  finish_step
  if [ "$ok" != "1" ]; then
    echo "❌ /health 실패. 로그 확인:" >&2
    echo "   ssh -i $SSH_KEY $EC2_HOST 'docker logs ooh-backend --tail 50'" >&2
    exit 1
  fi
fi
# 서버 파일은 이제 HEAD 와 같다 — 다음 배포의 커밋 목록 기준.
remote "echo $HEAD_SHA > .deployed-commit"

step "8/8 프런트 — main 푸시 → Amplify 반영 기다리기"
FRONT_NOTE=""
if [ "$HEAD_SHA" = "$ORIGIN_SHA" ]; then
  echo "원격 main 이 이미 HEAD — 푸시할 것 없음."
else
  OLD_BUILD="$(front_build_id)"
  git -C "$ROOT" push origin main
  if [ -z "$OLD_BUILD" ]; then
    FRONT_NOTE="프런트 빌드 번호를 읽지 못해 반영은 확인하지 못했어요."
    echo "⚠️  $FRONT_NOTE"
  else
    echo "Amplify 반영 기다리는 중 (지금 빌드 $OLD_BUILD, 최대 ${FRONT_WAIT}초)…"
    waited=0
    front_ok=0
    NEW_BUILD=""
    while [ "$waited" -lt "$FRONT_WAIT" ]; do
      sleep 15
      waited=$((waited + 15))
      NEW_BUILD="$(front_build_id)"
      if [ -n "$NEW_BUILD" ] && [ "$NEW_BUILD" != "$OLD_BUILD" ]; then
        front_ok=1
        break
      fi
    done
    if [ "$front_ok" = 1 ]; then
      echo "프런트 반영 확인 (빌드 $NEW_BUILD, 푸시 뒤 ${waited}초)"
    else
      FRONT_NOTE="프런트는 $((FRONT_WAIT / 60))분 안에 반영을 확인하지 못했어요. Amplify 콘솔을 확인해 주세요."
      echo "⚠️  $FRONT_NOTE"
    fi
  fi
fi
finish_step

FINISHED=1
END_MSG="✅ 배포를 마쳤습니다 (${HEAD_SHA:0:7} · $(elapsed))"
if [ -n "$FRONT_NOTE" ]; then
  END_MSG+=$'\n'"$FRONT_NOTE"
fi
slack "$END_MSG"

echo
echo "--- 단계별 걸린 시간 ---"
printf '%s\n' "${TIMINGS[@]}"
printf '%4ds  합계\n' "$SECONDS"
echo
echo "✅ 배포 완료."
