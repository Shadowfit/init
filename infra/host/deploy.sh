#!/bin/bash
# 호스트에서 도는 배포 스크립트. GitHub Actions 가 SSM Run Command 로 부른다.
#
#   deploy.sh <번들 S3 키> [backend 태그] [ai 태그] [admin-web 태그]
#   RESTORE_DUMP=<dump.sql.gz> deploy.sh ...   호스트를 새로 만든 뒤: MySQL 만 먼저 띄워 덤프를 붓고 앱을 띄운다
#
# admin-web(문서 38 G1)은 선택이다. 태그가 한 번도 주어지지 않은 호스트에서는 띄우지 않고(compose 프로파일 admin 을 안 켠다),
# 한 번 배포되면 backend·ai 처럼 state.env 에 남아 다음 배포가 그대로 유지한다.
#
# 태그를 생략한 쪽은 지금 떠 있는 태그를 그대로 둔다. backend·ai 이미지는 각자 경로 필터로
# 빌드되므로(cd-backend.yml, cd-ai-server.yml) 같은 커밋에 두 이미지가 다 있다는 보장이 없다 —
# 그래서 compose 의 단일 IMAGE_TAG 를 쓰지 않고 서비스별로 태그를 덮어쓴다.
#
# 실패하면 직전 태그로 되돌린다. ⚠️ 되돌리는 것은 이미지뿐이다. Flyway 가 이미 적용한
# 마이그레이션은 되돌지 않는다 — 스키마 변경은 "확장 → 이전 → 수축" 순으로 나눠 낸다
# (infra/README.md "롤백이 못 하는 것").
set -euo pipefail

BUNDLE_KEY="${1:?번들 S3 키가 필요하다}"
NEW_BACKEND_TAG="${2:-}"
NEW_AI_TAG="${3:-}"
NEW_ADMIN_TAG="${4:-}"

ROOT=/opt/shadowfit
PROJECT=shadowfit
IMAGE_REPO="${IMAGE_REPO:-ghcr.io/shadowfit/init}"
STATE="$ROOT/state.env"

# 동시에 두 배포가 돌면 한쪽이 다른 쪽의 compose 를 덮는다.
exec 9>"$ROOT/deploy.lock"
flock -n 9 || { echo "다른 배포가 진행 중이다"; exit 1; }

# shellcheck disable=SC1091
source "$ROOT/host.env"
export AWS_DEFAULT_REGION="$AWS_REGION"

log() { echo "[deploy $(date +%H:%M:%S)] $*"; }

# ── 상태 ────────────────────────────────────────────────────────────────────
CUR_BACKEND_TAG=""; CUR_AI_TAG=""; CUR_ADMIN_TAG=""
[ -f "$STATE" ] && source "$STATE"   # CUR_BACKEND_TAG, CUR_AI_TAG, CUR_ADMIN_TAG
BACKEND_TAG="${NEW_BACKEND_TAG:-$CUR_BACKEND_TAG}"
AI_TAG="${NEW_AI_TAG:-$CUR_AI_TAG}"
ADMIN_TAG="${NEW_ADMIN_TAG:-$CUR_ADMIN_TAG}"   # 비어 있으면 관리자 웹을 띄우지 않는다
if [ -z "$BACKEND_TAG" ] || [ -z "$AI_TAG" ]; then
  echo "첫 배포에는 backend·ai 태그를 둘 다 줘야 한다 (backend='$BACKEND_TAG' ai='$AI_TAG')"
  exit 1
fi

# ── 번들 ────────────────────────────────────────────────────────────────────
REL="$ROOT/releases/$(basename "$BUNDLE_KEY" .tgz)"
mkdir -p "$REL"
log "번들 내려받기: s3://$DEPLOY_BUCKET/$BUNDLE_KEY"
aws s3 cp "s3://$DEPLOY_BUCKET/$BUNDLE_KEY" /tmp/bundle.tgz --only-show-errors
tar -xzf /tmp/bundle.tgz -C "$REL"
rm -f /tmp/bundle.tgz

# ── 시크릿 → .env ───────────────────────────────────────────────────────────
# compose 는 .env 값의 `$` 를 치환하므로 `$$` 로 이스케이프한다.
# GHCR_* 는 앱 설정이 아니라 레지스트리 로그인용이라 .env 에 넣지 않는다.
log "SSM 에서 설정 읽기: $SSM_PREFIX"
PARAMS="$(aws ssm get-parameters-by-path --path "$SSM_PREFIX" --recursive --with-decryption \
  --query 'Parameters[].[Name,Value]' --output json)"

umask 077
ENV_FILE="$ROOT/.env"
{
  cat "$ROOT/host.env"
  echo "$PARAMS" | jq -r '.[] | select((.[0]|split("/")|last) | startswith("GHCR_") | not)
                            | "\((.[0]|split("/")|last))=\(.[1])"' | sed 's/\$/$$/g'
} > "$ENV_FILE.new"
mv "$ENV_FILE.new" "$ENV_FILE"

GHCR_USER="$(echo "$PARAMS" | jq -r '.[] | select(.[0]|endswith("/GHCR_USER")) | .[1]')"
GHCR_TOKEN="$(echo "$PARAMS" | jq -r '.[] | select(.[0]|endswith("/GHCR_TOKEN")) | .[1]')"
if [ -n "$GHCR_USER" ] && [ -n "$GHCR_TOKEN" ]; then
  echo "$GHCR_TOKEN" | docker login ghcr.io -u "$GHCR_USER" --password-stdin >/dev/null
  log "GHCR 로그인 완료"
else
  log "GHCR 자격증명이 없다 — 패키지가 공개라고 가정하고 진행"
fi

# ── compose 덮어쓰기 파일 ───────────────────────────────────────────────────
# 1) 서비스별 이미지 태그  2) MySQL 데이터를 별도 EBS 에 두기 (named volume → bind mount)
# 3) admin-web 태그가 있으면 그 이미지 (없으면 서비스가 프로파일 밖이라 아예 안 뜬다)
write_override() {
  cat > "$ROOT/override.yml" <<EOF
services:
  shadowfit-backend:
    image: $IMAGE_REPO/backend:$1
  shadowfit-ai:
    image: $IMAGE_REPO/ai-server:$2
  mysql:
    volumes:
      - /mnt/shadowfit/mysql:/var/lib/mysql
      - $REL/mysql/my.cnf:/etc/mysql/conf.d/charset.cnf:ro
  edge:
    volumes:
      - $REL/infra/edge/Caddyfile:/etc/caddy/Caddyfile:ro
      - /mnt/shadowfit/caddy:/data
EOF
  if [ -n "${3:-}" ]; then
    cat >> "$ROOT/override.yml" <<EOF
  admin-web:
    image: $IMAGE_REPO/admin-web:$3
EOF
  fi
}

# 인증서는 데이터 EBS 에 둔다 — 인스턴스를 바꿔도 Let's Encrypt 에서 다시 받지 않는다(infra/edge/Caddyfile).
mkdir -p /mnt/shadowfit/caddy

# rollout 이 정한다 — 이번에 띄울 태그에 admin-web 이 있는가.
ADMIN_ENABLED=""

dc() {
  local profile=()
  [ -n "$ADMIN_ENABLED" ] && profile=(--profile admin)
  docker compose -p "$PROJECT" --project-directory "$REL" \
    --env-file "$ENV_FILE" "${profile[@]}" \
    -f "$REL/docker-compose.prod.yml" -f "$ROOT/override.yml" "$@"
}

wait_healthy() {
  local deadline=$((SECONDS + 300))
  local containers=(shadowfit-mysql shadowfit-backend shadowfit-ai)
  [ -n "$ADMIN_ENABLED" ] && containers+=(shadowfit-admin-web)
  while [ $SECONDS -lt $deadline ]; do
    local ok=1
    for c in "${containers[@]}"; do
      [ "$(docker inspect -f '{{.State.Health.Status}}' "$c" 2>/dev/null || echo none)" = "healthy" ] || ok=0
    done
    if [ $ok = 1 ]; then return 0; fi
    sleep 5
  done
  return 1
}

smoke() {
  # 컨테이너 healthy 만으로는 "AI 프록시 경로가 산다"를 보장하지 못한다 — 호스트 포트로 직접 친다.
  curl -fsS --max-time 5 http://localhost:8000/health >/dev/null || return 1
  # 관리자 웹: 화면(index.html)이 나오는가. /api 경로는 로그인이 필요해 여기서 치지 않는다.
  if [ -n "$ADMIN_ENABLED" ]; then
    curl -fsS --max-time 5 http://127.0.0.1:8090/ >/dev/null || return 1
  fi
}

# 🔴 이 함수는 `if rollout ...` 안에서 불리므로 set -e 가 꺼진다. 각 단계를 && 로 이어야
#    `pull` 이 실패했을 때 "옛 컨테이너가 아직 healthy" 라는 이유로 성공으로 판정되지 않는다.
rollout() {
  ADMIN_ENABLED="${3:-}"
  write_override "$1" "$2" "${3:-}" \
    && dc pull \
    && dc up -d --remove-orphans \
    && wait_healthy \
    && smoke
}

# ── 백업 스크립트·타이머 설치 ──────────────────────────────────────────────
# 앱 배포의 성패와 무관하게 멱등으로 갱신한다. 실패해도 배포를 막지 않는다 — 대신 크게 알린다.
install_backup() {
  mkdir -p "$ROOT/backup" /var/backups/shadowfit
  install -m 0755 "$REL/scripts/backup/mysql-backup.sh"  "$ROOT/backup/mysql-backup.sh"
  install -m 0755 "$REL/scripts/backup/mysql-restore.sh" "$ROOT/backup/mysql-restore.sh"
  install -m 0644 "$REL/infra/host/systemd/shadowfit-backup.service" /etc/systemd/system/
  install -m 0644 "$REL/infra/host/systemd/shadowfit-backup.timer"   /etc/systemd/system/
  systemctl daemon-reload
  systemctl enable --now shadowfit-backup.timer
}
if install_backup; then
  log "백업 타이머 설치 완료: $(systemctl list-timers shadowfit-backup.timer --no-legend | head -1)"
else
  log "⚠️ 백업 타이머 설치 실패 — 앱 배포는 계속하지만 백업이 안 돌고 있을 수 있다"
fi

# ── outbox FAILED 지표 발행 타이머 설치 (알람은 infra/terraform/alarm.tf) ─────────
# 백업과 같은 방침: 멱등, 실패해도 배포를 막지 않되 크게 알린다.
install_outbox_metric() {
  mkdir -p "$ROOT/alarm" /var/lib/shadowfit
  install -m 0755 "$REL/infra/host/alarm/publish-outbox-failed.sh" "$ROOT/alarm/publish-outbox-failed.sh"
  install -m 0644 "$REL/infra/host/systemd/shadowfit-outbox-metric.service" /etc/systemd/system/
  install -m 0644 "$REL/infra/host/systemd/shadowfit-outbox-metric.timer"   /etc/systemd/system/
  systemctl daemon-reload
  systemctl enable --now shadowfit-outbox-metric.timer
  # 디스크 사용률(5분) — 같은 묶음으로 설치한다. 알람은 infra/terraform/alarm_host.tf.
  install -m 0755 "$REL/infra/host/alarm/publish-host-metrics.sh" "$ROOT/alarm/publish-host-metrics.sh"
  install -m 0644 "$REL/infra/host/systemd/shadowfit-host-metric.service" /etc/systemd/system/
  install -m 0644 "$REL/infra/host/systemd/shadowfit-host-metric.timer"   /etc/systemd/system/
  systemctl daemon-reload
  systemctl enable --now shadowfit-host-metric.timer
}
if install_outbox_metric; then
  log "outbox 지표 타이머 설치 완료: $(systemctl list-timers shadowfit-outbox-metric.timer --no-legend | head -1)"
  log "디스크 지표 타이머 설치 완료: $(systemctl list-timers shadowfit-host-metric.timer --no-legend | head -1)"
else
  log "⚠️ 지표 타이머 설치 실패 — 앱 배포는 계속하지만 outbox·디스크 알람이 «데이터 없음» 으로 울릴 것이다"
fi

# ── 복구 모드: MySQL 만 먼저 띄워 덤프를 붓고 나서 앱을 띄운다 ──────────────────
# 호스트를 잃고 새로 만든 뒤(docs/21 «실제 복구»)에 쓴다. 보통 배포처럼 백엔드부터 뜨면 Flyway 가 빈 DB 에
# 스키마·시드를 먼저 만들어, 덤프를 부으려면 백엔드를 멈추고 --force 로 덮어써야 했다(2026-12-05 복구 훈련).
# 여기서는 백엔드가 뜨기 전에 붓기 때문에 --force 가 필요 없다. 덤프보다 새 마이그레이션은 이어지는 rollout 에서
# Flyway 가 적용한다.
#   RESTORE_DUMP=<호스트의 .sql.gz 경로>   붓는 덤프. 비어 있으면 보통 배포
#   RESTORE_FORCE=1                        DB 에 이미 테이블이 있어도 덮어쓴다(백엔드를 먼저 멈춘다)
# `if ! restore_first` 안에서 불리므로 set -e 가 꺼진다 — 단계마다 실패를 직접 돌려준다.
restore_first() {
  local db
  db="$(sed -n 's/^MYSQL_DATABASE=//p' "$ENV_FILE" | tail -1)"
  db="${db:-shadowfit}"
  ADMIN_ENABLED="$ADMIN_TAG"
  write_override "$BACKEND_TAG" "$AI_TAG" "$ADMIN_TAG" || return 1
  log "복구 모드: MySQL 만 띄운다"
  { dc pull mysql && dc up -d mysql; } || return 1
  local deadline=$((SECONDS + 300))
  until [ "$(docker inspect -f '{{.State.Health.Status}}' shadowfit-mysql 2>/dev/null)" = "healthy" ]; do
    [ $SECONDS -lt $deadline ] || { log "MySQL 이 5분 안에 healthy 가 되지 않았다"; return 1; }
    sleep 5
  done
  local force=()
  if [ "${RESTORE_FORCE:-}" = "1" ]; then
    force=(--force)
    # 붓는 동안 쓰기가 섞이지 않게 한다. 백엔드가 없으면 그냥 넘어간다.
    docker stop shadowfit-backend >/dev/null 2>&1 && log "백엔드를 멈췄다(--force 복구)"
  fi
  log "복구 모드: $RESTORE_DUMP → $db"
  bash "$REL/scripts/backup/mysql-restore.sh" "$RESTORE_DUMP" --into "$db" "${force[@]}"
}
if [ -n "${RESTORE_DUMP:-}" ]; then
  [ -f "$RESTORE_DUMP" ] || { log "RESTORE_DUMP 파일이 없다: $RESTORE_DUMP"; exit 1; }
  if ! restore_first; then
    log "복구 실패 — 앱은 띄우지 않는다(state.env 그대로). 원인을 고친 뒤 같은 명령으로 다시 부를 것"
    exit 1
  fi
  log "복구 완료 — 이어서 앱을 띄운다"
fi

log "배포: backend=$BACKEND_TAG ai=$AI_TAG admin-web=${ADMIN_TAG:-없음} (이전: backend=${CUR_BACKEND_TAG:-없음} ai=${CUR_AI_TAG:-없음} admin-web=${CUR_ADMIN_TAG:-없음})"
if rollout "$BACKEND_TAG" "$AI_TAG" "$ADMIN_TAG"; then
  cat > "$STATE" <<EOF
CUR_BACKEND_TAG=$BACKEND_TAG
CUR_AI_TAG=$AI_TAG
CUR_ADMIN_TAG=$ADMIN_TAG
PREV_BACKEND_TAG=${CUR_BACKEND_TAG}
PREV_AI_TAG=${CUR_AI_TAG}
PREV_ADMIN_TAG=${CUR_ADMIN_TAG}
EOF
  log "성공"
else
  log "실패 — 로그 마지막 줄:"
  docker logs --tail 40 shadowfit-backend 2>&1 || true
  if [ -n "$CUR_BACKEND_TAG" ] && [ -n "$CUR_AI_TAG" ]; then
    log "직전 태그로 롤백: backend=$CUR_BACKEND_TAG ai=$CUR_AI_TAG admin-web=${CUR_ADMIN_TAG:-없음}"
    if rollout "$CUR_BACKEND_TAG" "$CUR_AI_TAG" "$CUR_ADMIN_TAG"; then
      log "롤백 완료 (이미지만 — DB 스키마는 그대로)"
    else
      log "롤백도 실패 — 수동 확인 필요"
    fi
  fi
  exit 1
fi

# ── 공개 앞단(edge) 확인 ───────────────────────────────────────────────────
# 실패해도 배포를 되돌리지 않는다 — 롤백은 이미지 태그만 바꾸므로 Caddyfile·도메인 문제를 못 고친다.
# 대신 크게 알린다. 80 으로 api.<도메인> 을 치면 Caddy 는 https 로 넘기는 308 을 준다 — 그게 «라우팅이 산다» 는 뜻이다.
SITE_DOMAIN="$(sed -n 's/^SITE_DOMAIN=//p' "$ENV_FILE" | tail -1)"
edge_code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 -H "Host: api.$SITE_DOMAIN" http://127.0.0.1/ || true)"
if [ "$edge_code" = "308" ]; then
  log "edge 확인: api.$SITE_DOMAIN → https 리다이렉트(308). 인증서 상태는 'docker logs shadowfit-edge'"
else
  log "⚠️ edge 응답이 예상과 다르다(http $edge_code) — 공개 경로가 막혀 있을 수 있다. 'docker logs shadowfit-edge' 확인"
fi

# 오래된 릴리스·이미지 정리 (최근 5개 유지)
ls -1dt "$ROOT"/releases/*/ 2>/dev/null | tail -n +6 | xargs -r rm -rf
docker image prune -f >/dev/null
