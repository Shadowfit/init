#!/bin/bash
# 호스트에서 도는 배포 스크립트. GitHub Actions 가 SSM Run Command 로 부른다.
#
#   deploy.sh <번들 S3 키> [backend 태그] [ai 태그] [admin-web 태그]
#     태그는 sha-<커밋> 또는 sha-<커밋>@sha256:<다이제스트>(#1390, 자동 배포는 뒤 모양). state.env 에도 그대로 남아 롤백이 같은 이미지를 쓴다.
#   deploy.sh --mysql-only <번들 S3 키>      # 복구 전용 — MySQL 만 올리고 멈춘다 (docs/21 «실제 복구»)
#
# 새 호스트(호스트 통째 유실 뒤)에서 사람이 넣을 것이 없게 한다 (2026-12-05 복구 훈련에서 드러난 것):
#   - 떠 있던 태그(state.env)를 배포 버킷 state/ 에도 둔다. 로컬에 없으면 거기서 읽는다 → 첫 배포에 태그를 안 줘도 된다
#   - 앞단의 인증서(/mnt/shadowfit/acme)를 배포 버킷 caddy/nginx/ 에 올려 두고, 새 호스트에 없으면 내려받는다
#     → Let's Encrypt 재발급(같은 이름 주간 5회 한도)을 피한다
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

# 복구 전용 모드: MySQL 만 올린다. 백엔드를 올리면 Flyway 가 빈 스키마를 먼저 만들어, 덤프를 부을 때
# --force 로 덮어야 한다(훈련에서 그렇게 했다). 이 모드는 태그·state·타이머를 건드리지 않는다 —
# 특히 백업 타이머를 켜지 않는다(복구 전 빈 DB 를 «최신 백업» 으로 올리지 않게).
MYSQL_ONLY=""
if [ "${1:-}" = "--mysql-only" ]; then
  MYSQL_ONLY=1
  shift
fi

BUNDLE_KEY="${1:?번들 S3 키가 필요하다}"
NEW_BACKEND_TAG="${2:-}"
NEW_AI_TAG="${3:-}"
NEW_ADMIN_TAG="${4:-}"

ROOT=/opt/shadowfit
PROJECT=shadowfit
IMAGE_REPO="${IMAGE_REPO:-ghcr.io/shadowfit/init}"
STATE="$ROOT/state.env"
ACME_DIR=/mnt/shadowfit/acme

# 동시에 두 배포가 돌면 한쪽이 다른 쪽의 compose 를 덮는다.
exec 9>"$ROOT/deploy.lock"
flock -n 9 || { echo "다른 배포가 진행 중이다"; exit 1; }

# shellcheck disable=SC1091
source "$ROOT/host.env"
export AWS_DEFAULT_REGION="$AWS_REGION"

log() { echo "[deploy $(date +%H:%M:%S)] $*"; }

# ── 상태 ────────────────────────────────────────────────────────────────────
# 로컬 state.env 가 없으면(새 호스트) 배포 버킷의 사본을 쓴다. 사본은 배포가 성공할 때마다 올린다(아래).
STATE_S3="s3://$DEPLOY_BUCKET/state/state.env"
if [ ! -f "$STATE" ]; then
  if aws s3 cp "$STATE_S3" "$STATE.s3" --only-show-errors 2>/dev/null; then
    # 사본은 «KEY=값» 줄만 받는다 — 다른 것이 섞여 있으면 source 하지 않는다.
    if grep -qvE '^(CUR|PREV)_(BACKEND|AI|ADMIN)_TAG=[A-Za-z0-9._-]*(@sha256:[0-9a-f]{64})?$' "$STATE.s3"; then
      log "⚠️ 버킷의 state 사본 형식이 이상하다 — 쓰지 않는다"
    else
      mv "$STATE.s3" "$STATE"
      log "로컬 state 가 없어 버킷 사본을 썼다: $STATE_S3"
    fi
  fi
  rm -f "$STATE.s3"
fi
CUR_BACKEND_TAG=""; CUR_AI_TAG=""; CUR_ADMIN_TAG=""
[ -f "$STATE" ] && source "$STATE"   # CUR_BACKEND_TAG, CUR_AI_TAG, CUR_ADMIN_TAG
BACKEND_TAG="${NEW_BACKEND_TAG:-$CUR_BACKEND_TAG}"
AI_TAG="${NEW_AI_TAG:-$CUR_AI_TAG}"
ADMIN_TAG="${NEW_ADMIN_TAG:-$CUR_ADMIN_TAG}"   # 비어 있으면 관리자 웹을 띄우지 않는다
if [ -z "$MYSQL_ONLY" ] && { [ -z "$BACKEND_TAG" ] || [ -z "$AI_TAG" ]; }; then
  echo "첫 배포에는 backend·ai 태그를 둘 다 줘야 한다 (backend='$BACKEND_TAG' ai='$AI_TAG', 버킷 사본도 없음)"
  exit 1
fi

# ── 데이터 디스크 ───────────────────────────────────────────────────────────
# 안 붙은 채 진행하면 아래 mkdir 들이 루트 디스크에 폴더를 만들고, 나중에 디스크가 붙으면 그 파일들이 가려진다.
# MySQL 폴더는 여기서 만들지 않는다(user_data 가 만든다) — 엉뚱한 빈 디스크가 붙었을 때도 새 DB 로 뜨지 않게.
if ! mountpoint -q /mnt/shadowfit; then
  echo "데이터 디스크가 /mnt/shadowfit 에 붙어 있지 않다 — 배포 중단. 볼륨 연결을 확인하고 mount -a 뒤 다시 배포한다(docs/alarm-runbook.md api-down)"
  exit 1
fi

# ── 번들 ────────────────────────────────────────────────────────────────────
REL="$ROOT/releases/$(basename "$BUNDLE_KEY" .tgz)"
mkdir -p "$REL"
log "번들 내려받기: s3://$DEPLOY_BUCKET/$BUNDLE_KEY"
aws s3 cp "s3://$DEPLOY_BUCKET/$BUNDLE_KEY" /tmp/bundle.tgz --only-show-errors
# --no-same-owner: root 로 풀면 번들을 만든 러너의 UID(1001)가 그대로 소유자가 된다 → 이 호스트에서 그 번호를 받은 계정이 배포 파일을 고칠 수 있다
tar -xzf /tmp/bundle.tgz --no-same-owner -C "$REL"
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

# ── 피드 사진 호스트 폴더 ───────────────────────────────────────────────────
# compose 가 FEED_PHOTO_HOST_DIR 를 필수로 받는다(§2-1). 2026-12-09 전에 만든 호스트는 host.env 에 이 줄이 없고
# user_data 는 처음 부팅 때만 돌므로 여기서 채운다 — 기준 영상과 같은 데이터 EBS 쪽.
if ! grep -q '^FEED_PHOTO_HOST_DIR=' "$ENV_FILE"; then
  echo "FEED_PHOTO_HOST_DIR=/mnt/shadowfit/feed-photos" >> "$ENV_FILE"
fi
FEED_PHOTO_HOST_DIR="$(sed -n 's/^FEED_PHOTO_HOST_DIR=//p' "$ENV_FILE" | tail -1)"
mkdir -p "$FEED_PHOTO_HOST_DIR"
# 볼륨이 생기기 전의 백엔드 컨테이너는 사진을 컨테이너 안(/app/data/feed-photos)에 쌓았다. 이번 배포가 그 컨테이너를
# 다시 만들면 사진이 지워지므로, 호스트 폴더가 비어 있을 때 한 번 꺼내 둔다(그 뒤로는 폴더가 비어 있지 않아 다시 돌지 않는다).
if [ -z "$(ls -A "$FEED_PHOTO_HOST_DIR" 2>/dev/null)" ] && docker inspect shadowfit-backend >/dev/null 2>&1; then
  if docker cp shadowfit-backend:/app/data/feed-photos/. "$FEED_PHOTO_HOST_DIR/" 2>/dev/null; then
    log "피드 사진을 옛 컨테이너에서 호스트 폴더로 옮겼다: $(ls -1 "$FEED_PHOTO_HOST_DIR" | wc -l)개 → $FEED_PHOTO_HOST_DIR"
  fi
fi
# 백엔드는 root 가 아니라 UID 10001 로 돈다(backend/Dockerfile). 예전 root 컨테이너가 만든 파일까지 이 번호로 맞춰야
# 사진 저장·관리자 영상 업로드가 «권한 거부» 로 깨지지 않는다. 기준 영상 폴더는 ai-server(같은 10001)가 읽기만 한다.
REFERENCE_VIDEO_HOST_DIR="$(sed -n 's/^REFERENCE_VIDEO_HOST_DIR=//p' "$ENV_FILE" | tail -1)"
for d in "$FEED_PHOTO_HOST_DIR" "$REFERENCE_VIDEO_HOST_DIR"; do
  [ -n "$d" ] || continue
  # 750 — 파일 백업 작업이 root 가 아니라 이 그룹으로 읽는다(shadowfit-files-backup.service).
  mkdir -p "$d" && chown -R 10001:10001 "$d" && chmod 0750 "$d"
done

GHCR_USER="$(echo "$PARAMS" | jq -r '.[] | select(.[0]|endswith("/GHCR_USER")) | .[1]')"
GHCR_TOKEN="$(echo "$PARAMS" | jq -r '.[] | select(.[0]|endswith("/GHCR_TOKEN")) | .[1]')"
if [ -n "$GHCR_USER" ] && [ -n "$GHCR_TOKEN" ]; then
  echo "$GHCR_TOKEN" | docker login ghcr.io -u "$GHCR_USER" --password-stdin >/dev/null
  log "GHCR 로그인 완료"
else
  log "GHCR 자격증명이 없다 — 패키지가 공개라고 가정하고 진행"
fi

# ── 바인드 마운트 설정 파일은 릴리스 폴더 밖, 내용 해시 경로에서 ─────────────────
# 원본을 $REL 안에 두면 배포마다 경로가 바뀌어 compose 가 MySQL·edge 를 내용이 같아도 다시 만든다
# (2026-12-17 운영: 배포마다 MySQL 재시작 → 버퍼풀·상태 카운터 초기화. docs/decisions/slow-query-log.md §4).
# pin-conf.sh 가 $ROOT/conf/<이름>/<내용 해시>/ 에 복사해 두고 그 경로를 준다 — 내용이 같으면 경로도 같아 그대로 두고,
# 바뀌면 경로가 바뀌어 그 서비스만 다시 만든다. 롤백도 같은 $REL 을 쓰므로 같은 경로다.
# 보관 위치 $ROOT/conf · 이름마다 5개 보관 · 해시 16자는 2026-12-17 사용자 확정(처음엔 Claude 선택 — 5 는 릴리스 폴더 보관 개수에,
# 16자(64비트)는 설정 파일 몇 개의 판본을 가르기엔 충분하고 경로가 짧은 선에 맞췄다).
CONF_STORE="$ROOT/conf"
# 점검 안내 파일이 놓이는 곳(infra/host/maintenance/maintenance.py). 폴더째 물려야 파일을 바꿔 끼워도 컨테이너가 새것을 본다
install -d -m 0755 /mnt/shadowfit/status
pin_conf() { bash "$REL/infra/host/conf/pin-conf.sh" "$REL/$1" "$CONF_STORE" "$2"; }
MYSQL_CNF="$(pin_conf mysql/my.cnf mysql-cnf)"
AI_NGINX_CONF="$(pin_conf nginx-ai/default.conf ai-nginx-conf)"
EDGE_CONF="$(pin_conf infra/edge/nginx edge-conf)"
EDGE_SITE="$(pin_conf infra/edge/site edge-site)"
log "설정 파일 경로: my.cnf=$MYSQL_CNF ai-nginx=$AI_NGINX_CONF edge=$EDGE_CONF site=$EDGE_SITE"

# ── compose 덮어쓰기 파일 ───────────────────────────────────────────────────
# 1) 서비스별 이미지 태그  2) MySQL 데이터를 별도 EBS 에 두기 (named volume → bind mount)
# 3) admin-web 태그가 있으면 그 이미지 (없으면 서비스가 프로파일 밖이라 아예 안 뜬다)
# 4) 바인드 마운트 설정 파일을 위의 고정 경로로 (compose 는 같은 컨테이너 경로의 마운트를 덮어쓴다)
write_override() {
  cat > "$ROOT/override.yml" <<EOF
services:
  shadowfit-backend:
    image: $IMAGE_REPO/backend:$1
    volumes:
      - /mnt/shadowfit/status:/var/run/shadowfit-status:ro
  shadowfit-backend-surge:
    image: $IMAGE_REPO/backend:$1
    volumes:
      - /mnt/shadowfit/status:/var/run/shadowfit-status:ro
  shadowfit-ai:
    image: $IMAGE_REPO/ai-server:$2
  mysql:
    volumes:
      # 짧은 표기(경로:경로)는 폴더가 없으면 Docker 가 빈 폴더를 만든다. fstab 이 nofail 이라 데이터 디스크가 안 붙어도 부팅되는데,
      # 그때 MySQL 이 빈 DB 로 새로 떠 회원이 0명인 채 정상처럼 돌았다(2026-12-26 재현). 폴더가 없으면 시작을 거절하게 한다.
      - type: bind
        source: /mnt/shadowfit/mysql
        target: /var/lib/mysql
        bind:
          create_host_path: false
      - $MYSQL_CNF:/etc/mysql/conf.d/charset.cnf:ro
  edge:
    volumes:
      - $EDGE_CONF:/edge:ro
      - $AI_NGINX_CONF:/etc/nginx/conf.d/default.conf:ro
      - $EDGE_SITE:/srv/site:ro
      - /mnt/shadowfit/acme:/data
      - /mnt/shadowfit/status:/srv/status:ro
EOF
  if [ -n "${3:-}" ]; then
    cat >> "$ROOT/override.yml" <<EOF
  admin-web:
    image: $IMAGE_REPO/admin-web:$3
EOF
  fi
}

# 인증서는 데이터 EBS 에 둔다 — 인스턴스를 바꿔도 Let's Encrypt 에서 다시 받지 않는다(infra/edge/nginx).
# 데이터 EBS 까지 잃은 새 호스트에서는 비어 있다 → 배포 버킷 사본을 내려받는다(배포 성공 때마다 올린다, 아래).
# 사본이 오래돼 만료됐어도 해는 없다 — nginx 가 그때 새로 받는다.
# caddy/ 아래인 까닭: 호스트의 IAM 권한이 이 앞부분만 허용한다(infra/terraform/iam.tf). 2027-01-02 까지 앞단이 Caddy 였다.
ACME_S3="s3://$DEPLOY_BUCKET/caddy/nginx"
mkdir -p "$ACME_DIR"
has_certs() { compgen -G "$ACME_DIR/acme/*.crt" >/dev/null; }   # 계정 키(account.key)는 설정만 확인해도 생겨서 안 친다
if [ -z "$MYSQL_ONLY" ] && ! has_certs; then
  if aws s3 sync "$ACME_S3/" "$ACME_DIR/" --only-show-errors; then
    if has_certs; then
      # 내려받은 파일은 root 것이다. nginx 워커(이미지의 UID 101)가 갱신할 때 쓸 수 있게 돌려놓는다.
      chown -R 101:101 "$ACME_DIR/acme" && chmod -R go= "$ACME_DIR/acme"
      log "인증서 사본을 내려받았다: $ACME_S3 (재발급 안 함)"
    else
      log "인증서 사본이 없다 — nginx 가 새로 받는다"
    fi
  else
    log "⚠️ 인증서 사본 내려받기 실패 — nginx 가 새로 받는다(주간 한도 주의)"
  fi
fi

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
  # 실제 사용 흐름(2026-12-17, 자동화 후보 6-1): 일회용 계정으로 가입 → 세션 시작 → 실촬영 스쿼트 좌표를 실시간으로
  # (약 13초) → 반복 판정 → 종료 → 리포트 → 탈퇴. /health 가 200 이어도 로그인·Spring↔AI gRPC·판정·리포트가 깨질 수 있다.
  # 실패하면 이 배포는 실패이고 직전 태그로 롤백된다. 번들에 스크립트가 없으면(옛 번들) 건너뛴다.
  local flow="$REL/infra/host/smoke/smoke_user_flow.py"
  if [ -f "$flow" ]; then
    python3 "$flow" --spring http://127.0.0.1:8080 --ai http://127.0.0.1:8000 || return 1
  else
    log "사용 흐름 스모크 건너뜀 — 번들에 $flow 가 없다"
  fi
}

# 백엔드 무중단 교체(여벌 하나를 겹쳐 띄운다). SCHEMA_UNCHANGED 는 아래 «마이그레이션 직전 백업» 이 정한다.
source "$REL/infra/host/rollout/backend-surge.sh"

# 🔴 이 함수는 `if rollout ...` 안에서 불리므로 set -e 가 꺼진다. 각 단계를 && 로 이어야
#    `pull` 이 실패했을 때 "옛 컨테이너가 아직 healthy" 라는 이유로 성공으로 판정되지 않는다.
# 컨테이너를 바꾸는 동안 사용자가 몇 초 못 썼나 (자동화 후보 §1-17). 1초마다 백엔드·AI 를 쳐서 실패한 초를 센다.
# 바깥이 아니라 호스트에서 재므로 앞단(edge) 재기동은 안 들어간다. 재는 것이 실패해도 배포에는 영향이 없다.
watch_downtime() { # 결과 파일
  local b=0 a=0 b_down a_down start
  while :; do
    start=$SECONDS b_down=0 a_down=0
    # 401 이어도 떠 있는 것이다. 본체를 바꾸는 동안은 여벌이 요청을 받는다.
    curl -s -o /dev/null --max-time 2 http://127.0.0.1:8080/ || backend_surge_answers || b_down=1
    curl -fs -o /dev/null --max-time 2 http://127.0.0.1:8000/health || a_down=1 # nginx 의 502 는 못 쓰는 것이다
    sleep 1
    b=$((b + b_down * (SECONDS - start))) a=$((a + a_down * (SECONDS - start)))
    echo "backend ${b}초 · ai ${a}초" > "$1"
  done
}
# 다이제스트로 받은 이미지에는 로컬 태그가 안 붙는다(<none>) — 그대로 두면 prune-images.sh 가 세지 못하고 `docker image prune` 몫이 된다.
# 태그를 다시 붙인다. 못 붙여도 배포는 계속한다.
tag_pulled() { # backend 태그, ai 태그, admin-web 태그
  local pair name tag
  for pair in "backend:$1" "ai-server:$2" "admin-web:${3:-}"; do
    name="${pair%%:*}" tag="${pair#*:}"
    case "$tag" in
      *@sha256:*) docker tag "$IMAGE_REPO/$name@${tag#*@}" "$IMAGE_REPO/$name:${tag%@*}" || log "⚠️ 이미지 태그를 못 붙였다: $name:${tag%@*}" ;;
    esac
  done
}

rollout() {
  ADMIN_ENABLED="${3:-}"
  write_override "$1" "$2" "${3:-}" && dc pull || return 1
  tag_pulled "$1" "$2" "${3:-}"
  # 앞단 설정이 틀리면 API·AI·관리자 웹이 함께 멈추고 이미지 롤백으로는 못 고친다 → 떠 있는 것을 바꾸기 전에 문법을 본다.
  dc run --rm --no-deps -T edge check </dev/null || { log "앞단(nginx) 설정이 틀렸다 — 떠 있는 것은 그대로다"; return 1; }
  backend_surge_up || return 1
  local rc=0 out watcher
  # 바꾸지 않은 MySQL·edge 가 다시 만들어지면 알린다(#1594). 새 버전이 뜨는 데는 지장이 없어 배포를 실패로 보지 않는다
  # (⚠️ Claude 선택, 사용자 미확정, 2026-12-30). 확인하다 실패해도 배포는 이어 간다.
  local recreated="$REL/infra/host/rollout/recreated.py" before
  before="$(mktemp)"
  python3 "$recreated" save "$before" || log "⚠️ 컨테이너 상태를 적어 두지 못했다 — 이유 없이 다시 만들어져도 모른다"
  out="$(mktemp)"
  watch_downtime "$out" 9>&- &
  watcher=$!
  replace_all || rc=1
  kill "$watcher" 2>/dev/null || true
  wait "$watcher" 2>/dev/null || true
  log "중단 시간: $(cat "$out")"
  python3 "$recreated" compare "$before" | while IFS= read -r line; do log "$line"; done \
    || log "⚠️ 다시 만들어진 컨테이너가 있는지 확인하지 못했다"
  rm -f "$out" "$before"
  [ $rc = 0 ] && smoke
}

# 여벌은 교체가 실패해도 지운다 — 남으면 메모리를 계속 쓰고, 롤백한 뒤에도 새 버전이 요청을 받는다.
replace_all() {
  local rc=0
  { dc up -d --remove-orphans && wait_healthy; } || rc=1
  backend_surge_down
  return $rc
}

# ── 스냅숏에서 만든 디스크면 옛 서버 번호 치우기 ───────────────────────────────
# MySQL 을 켜기 전이어야 한다. 실패하면 멈춘다 — 그대로 켜면 S3 의 옛 binlog 를 덮어쓴다. 옛 번들에는 스크립트가 없다.
if [ -f "$REL/infra/host/db/fresh-server-id.sh" ]; then
  bash "$REL/infra/host/db/fresh-server-id.sh"
fi

# ── 복구 전용: MySQL 만 ─────────────────────────────────────────────────────
if [ -n "$MYSQL_ONLY" ]; then
  # 다른 서비스는 안 띄우지만 compose 가 override 의 image 를 해석하므로 태그 자리를 채운다.
  write_override "${BACKEND_TAG:-unused}" "${AI_TAG:-unused}" ""
  log "복구 모드: MySQL 만 올린다 (백엔드·AI·edge 는 띄우지 않는다)"
  dc up -d mysql
  deadline=$((SECONDS + 300))
  until [ "$(docker inspect -f '{{.State.Health.Status}}' shadowfit-mysql 2>/dev/null || echo none)" = "healthy" ]; do
    [ $SECONDS -lt $deadline ] || { log "MySQL 이 300초 안에 healthy 가 안 됐다"; exit 1; }
    sleep 5
  done
  log "MySQL healthy. 다음: 덤프 복구(mysql-restore.sh) → 태그 없이 deploy.sh 로 전체 배포 (docs/21 «실제 복구»)"
  exit 0
fi

# ── 문의 번호로 로그 찾기 (#1506) ──────────────────────────────────────────
# 릴리스 폴더는 배포마다 바뀌어 런북에 적을 수 있게 고정 경로에 둔다. 실패해도 배포를 막지 않는다.
# 옛 커밋으로 되돌리면 번들에 이 파일이 없을 수 있다 — 그때는 전에 깔아 둔 것을 그대로 둔다.
if [ -f "$REL/scripts/find_request.sh" ]; then
  mkdir -p "$ROOT/bin" && install -m 0755 "$REL/scripts/find_request.sh" "$ROOT/bin/find_request.sh" \
    || log "⚠️ find_request.sh 설치 실패"
fi
# 재부팅 전에 서버 상태를 모으는 명령(#1438). 런북이 이 경로를 적는다.
if [ -f "$REL/infra/host/diag/capture-state.sh" ]; then
  mkdir -p "$ROOT/bin" && install -m 0755 "$REL/infra/host/diag/capture-state.sh" "$ROOT/bin/capture-state.sh" \
    || log "⚠️ capture-state.sh 설치 실패"
fi

# ── 정기 작업 실패 알림 — 아래 유닛들의 OnFailure= 가 부르므로 먼저 깐다 (docs/19-deployment.md §5-2) ──
install_job_failed() {
  mkdir -p "$ROOT/alarm" \
    && install -m 0755 "$REL/infra/host/alarm/notify-job-failed.sh" "$ROOT/alarm/notify-job-failed.sh" \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-job-failed@.service" /etc/systemd/system/ \
    && systemctl daemon-reload
}
install_job_failed || log "⚠️ 정기 작업 실패 알림 설치 실패 — 작업이 실패해도 Discord 로 오지 않는다"

# ── 백업 스크립트·타이머 설치 ──────────────────────────────────────────────
# 앱 배포의 성패와 무관하게 멱등으로 갱신한다. 실패해도 배포를 막지 않는다 — 대신 크게 알린다.
# 단계마다 && 로 잇는다 — if 안에서 부른 함수에는 set -e 가 안 먹어, 중간이 실패해도 마지막 명령만 되면 «설치 완료» 로 찍혔다(2026-12-25).
install_backup() {
  mkdir -p "$ROOT/backup" /var/backups/shadowfit \
    && install -m 0755 "$REL/scripts/backup/mysql-backup.sh"  "$ROOT/backup/mysql-backup.sh" \
    && install -m 0755 "$REL/scripts/backup/mysql-restore.sh" "$ROOT/backup/mysql-restore.sh" \
    && install -m 0755 "$REL/scripts/backup/files-restore.sh" "$ROOT/backup/files-restore.sh" \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-backup.service" /etc/systemd/system/ \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-backup.timer"   /etc/systemd/system/ \
    && systemctl daemon-reload \
    && systemctl enable --now shadowfit-backup.timer
}
if install_backup; then
  log "백업 타이머 설치 완료: $(systemctl list-timers shadowfit-backup.timer --no-legend | head -1)"
else
  log "⚠️ 백업 타이머 설치 실패 — 앱 배포는 계속하지만 백업이 안 돌고 있을 수 있다"
fi

# ── DB 밖 파일 반출(5분)·덤프 복원 확인(매주) 타이머 — docs/21 ─────────────────────────────
# 이 작업만 root 가 아닌 계정으로 돌아, 스크립트 폴더를 열어 둔다(위 umask 077 때문에 700 으로 생긴다). 비밀값은 없는 폴더다.
# 그룹 10001 도 만들어 둔다 — systemd 는 호스트에 없는 그룹 번호를 거절한다(216/GROUP, 2026-12-26 시험에서 드러남).
install_files_backup() {
  mkdir -p "$ROOT/backup" \
    && chmod 0755 "$ROOT/backup" \
    && { getent group 10001 >/dev/null || groupadd --gid 10001 shadowfit-app; } \
    && install -m 0755 "$REL/scripts/backup/files-backup.sh" "$ROOT/backup/files-backup.sh" \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-files-backup.service" /etc/systemd/system/ \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-files-backup.timer"   /etc/systemd/system/ \
    && systemctl daemon-reload \
    && systemctl enable --now shadowfit-files-backup.timer
}
if install_files_backup; then
  log "파일 반출 타이머 설치 완료: $(systemctl list-timers shadowfit-files-backup.timer --no-legend | head -1)"
else
  log "⚠️ 파일 반출 타이머 설치 실패 — 호스트를 잃으면 피드 사진·기준 영상을 되살릴 수 없다"
fi
install_restore_verify() {
  mkdir -p "$ROOT/backup" /var/lib/shadowfit \
    && install -m 0755 "$REL/scripts/backup/verify-latest-dump.sh" "$ROOT/backup/verify-latest-dump.sh" \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-restore-verify.service" /etc/systemd/system/ \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-restore-verify.timer"   /etc/systemd/system/ \
    && systemctl daemon-reload \
    && systemctl enable --now shadowfit-restore-verify.timer || return 1
  # 한 번도 확인하지 않은 호스트는 «설치한 때» 부터 센다 — 기준이 없으면 지표도 없어, 영영 안 돌아도 알람이 안 울린다.
  [ -f /var/lib/shadowfit/restore-verified.at ] || date +%s > /var/lib/shadowfit/restore-verified.at
}
if install_restore_verify; then
  log "덤프 복원 확인 타이머 설치 완료: $(systemctl list-timers shadowfit-restore-verify.timer --no-legend | head -1)"
else
  log "⚠️ 덤프 복원 확인 타이머 설치 실패 — 덤프가 되살려지는지 아무도 확인하지 않는다"
fi

# ── OS 보안 업데이트(매주, 바뀐 것이 있으면 재부팅) — infra/host/patch/os-patch.sh ─────────────
install_os_patch() {
  mkdir -p "$ROOT/patch" /var/lib/shadowfit \
    && install -m 0755 "$REL/infra/host/patch/os-patch.sh" "$ROOT/patch/os-patch.sh" \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-os-patch.service" /etc/systemd/system/ \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-os-patch.timer"   /etc/systemd/system/ \
    && systemctl daemon-reload \
    && systemctl enable --now shadowfit-os-patch.timer || return 1
  # 복원 확인과 같은 이유로 «설치한 때» 부터 센다. 그때 패치가 됐다는 뜻은 아니다.
  [ -f /var/lib/shadowfit/os-patched.at ] || date +%s > /var/lib/shadowfit/os-patched.at
}
if install_os_patch; then
  log "OS 보안 업데이트 타이머 설치 완료: $(systemctl list-timers shadowfit-os-patch.timer --no-legend | head -1)"
else
  log "⚠️ OS 보안 업데이트 타이머 설치 실패 — 서버가 보안 패치를 받지 않는다"
fi

# ── outbox FAILED 지표 발행 타이머 설치 (알람은 infra/terraform/alarm.tf) ─────────
# 백업과 같은 방침: 멱등, 실패해도 배포를 막지 않되 크게 알린다.
install_outbox_metric() {
  # 디스크 사용률(5분) — 같은 묶음으로 설치한다. 알람은 infra/terraform/alarm_host.tf.
  mkdir -p "$ROOT/alarm" /var/lib/shadowfit \
    && install -m 0755 "$REL/infra/host/alarm/publish-outbox-failed.sh" "$ROOT/alarm/publish-outbox-failed.sh" \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-outbox-metric.service" /etc/systemd/system/ \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-outbox-metric.timer"   /etc/systemd/system/ \
    && systemctl daemon-reload \
    && systemctl enable --now shadowfit-outbox-metric.timer \
    && install -m 0755 "$REL/infra/host/alarm/publish-host-metrics.sh" "$ROOT/alarm/publish-host-metrics.sh" \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-host-metric.service" /etc/systemd/system/ \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-host-metric.timer"   /etc/systemd/system/ \
    && systemctl daemon-reload \
    && systemctl enable --now shadowfit-host-metric.timer
}
if install_outbox_metric; then
  log "outbox 지표 타이머 설치 완료: $(systemctl list-timers shadowfit-outbox-metric.timer --no-legend | head -1)"
  log "호스트 지표(디스크·재시작·OOM) 타이머 설치 완료: $(systemctl list-timers shadowfit-host-metric.timer --no-legend | head -1)"
else
  log "⚠️ 지표 타이머 설치 실패 — 앱 배포는 계속하지만 outbox·디스크 알람이 «데이터 없음» 으로 울릴 것이다"
fi

# ── 힙 덤프 지우기 — OS 가 하루 한 번 도는 정리 작업에 규칙만 더한다. 실패해도 배포를 막지 않되 크게 알린다 ──
if [ -f "$REL/infra/host/tmpfiles/shadowfit-heapdump.conf" ]; then
  install -m 0644 "$REL/infra/host/tmpfiles/shadowfit-heapdump.conf" /etc/tmpfiles.d/ \
    || log "⚠️ 힙 덤프 정리 규칙 설치 실패 — 덤프가 생기면 직접 지워야 한다(회원 정보가 들어 있을 수 있다)"
fi

# ── 파기 기록 내보내기 타이머 (docs/decisions/erasure-survives-restore.md) ────────────────
# 백업과 같은 방침: 멱등, 실패해도 배포를 막지 않되 크게 알린다. 옛 번들에는 폴더가 없다.
install_erasure_export() {
  [ -d "$REL/infra/host/erasure" ] || { log "파기 기록 내보내기 건너뜀 — 번들에 infra/host/erasure 가 없다"; return 0; }
  mkdir -p "$ROOT/erasure" /var/lib/shadowfit \
    && install -m 0755 "$REL/infra/host/erasure/export-erasures.sh" "$ROOT/erasure/export-erasures.sh" \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-erasure-export.service" /etc/systemd/system/ \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-erasure-export.timer"   /etc/systemd/system/ \
    && systemctl daemon-reload \
    && systemctl enable --now shadowfit-erasure-export.timer
}
if install_erasure_export; then
  log "파기 기록 내보내기 타이머 설치 완료: $(systemctl list-timers shadowfit-erasure-export.timer --no-legend | head -1)"
else
  log "⚠️ 파기 기록 내보내기 타이머 설치 실패 — 복원하면 탈퇴 회원이 되살아날 수 있다"
fi

# ── 느린 쿼리 기록 회전 타이머 (docs/decisions/slow-query-log.md) ────────────────────────
install_slowlog_rotate() {
  [ -d "$REL/infra/host/db" ] || { log "느린 쿼리 회전 건너뜀 — 번들에 infra/host/db 가 없다"; return 0; }
  mkdir -p "$ROOT/db" \
    && install -m 0755 "$REL/infra/host/db/rotate-slowlog.sh" "$ROOT/db/rotate-slowlog.sh" \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-slowlog-rotate.service" /etc/systemd/system/ \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-slowlog-rotate.timer"   /etc/systemd/system/ \
    && systemctl daemon-reload \
    && systemctl enable --now shadowfit-slowlog-rotate.timer
}
# ── 쿼리 주간 보고 타이머 (자동화 후보 §4-6) ─────────────────────────────────────────────
install_slow_query_report() {
  mkdir -p "$ROOT/db" /var/lib/shadowfit \
    && install -m 0755 "$REL/infra/host/db/slow_query_report.py" "$ROOT/db/slow_query_report.py" \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-slow-query-report.service" /etc/systemd/system/ \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-slow-query-report.timer"   /etc/systemd/system/ \
    && systemctl daemon-reload \
    && systemctl enable --now shadowfit-slow-query-report.timer
}
if install_slow_query_report; then
  log "쿼리 주간 보고 타이머 설치 완료: $(systemctl list-timers shadowfit-slow-query-report.timer --no-legend | head -1)"
else
  log "⚠️ 쿼리 주간 보고 타이머 설치 실패 — 느린 쿼리 보고가 오지 않는다(배포에는 영향 없음)"
fi

# ── 점검 안내 도구 (#1470, docs/48-maintenance.md) ─────────────────────────────
install -d -m 0755 "$ROOT/maintenance" \
  && install -m 0755 "$REL/infra/host/maintenance/maintenance.py" "$ROOT/maintenance/maintenance.py" \
  || log "⚠️ 점검 안내 도구 설치 실패 — 점검을 알릴 때 쓰는 도구다(배포에는 영향 없음)"

# ── 주간 운영 요약 타이머 (자동화 후보 §5-7-2·§4-9) ──────────────────────────────────────
# slow_query_report.py 의 함수를 쓰므로 같은 폴더에 둔다.
install_weekly_ops_report() {
  install -m 0755 "$REL/infra/host/db/weekly_ops_report.py" "$ROOT/db/weekly_ops_report.py" \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-weekly-ops-report.service" /etc/systemd/system/ \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-weekly-ops-report.timer"   /etc/systemd/system/ \
    && systemctl daemon-reload \
    && systemctl enable --now shadowfit-weekly-ops-report.timer
}
if install_weekly_ops_report; then
  log "주간 운영 요약 타이머 설치 완료: $(systemctl list-timers shadowfit-weekly-ops-report.timer --no-legend | head -1)"
else
  log "⚠️ 주간 운영 요약 타이머 설치 실패 — 월요일 요약이 오지 않는다(배포에는 영향 없음)"
fi

# ── binlog 반출 타이머 (docs/decisions/binlog-shipping.md) ───────────────────────────────
install_binlog_ship() {
  [ -f "$REL/infra/host/db/ship-binlogs.sh" ] || { log "binlog 반출 건너뜀 — 번들에 ship-binlogs.sh 가 없다"; return 0; }
  mkdir -p "$ROOT/db" \
    && install -m 0755 "$REL/infra/host/db/ship-binlogs.sh" "$ROOT/db/ship-binlogs.sh" \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-binlog-ship.service" /etc/systemd/system/ \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-binlog-ship.timer"   /etc/systemd/system/ \
    && systemctl daemon-reload \
    && systemctl enable --now shadowfit-binlog-ship.timer
}
if install_binlog_ship; then
  log "binlog 반출 타이머 설치 완료: $(systemctl list-timers shadowfit-binlog-ship.timer --no-legend | head -1)"
else
  log "⚠️ binlog 반출 타이머 설치 실패 — 호스트를 잃으면 마지막 덤프까지만 되살린다"
fi

if install_slowlog_rotate; then
  log "느린 쿼리 회전 타이머 설치 완료: $(systemctl list-timers shadowfit-slowlog-rotate.timer --no-legend | head -1)"
else
  log "⚠️ 느린 쿼리 회전 타이머 설치 실패 — slow.log 가 회전 없이 자란다(쿼리 값이 오래 남는다)"
fi

# ── 새 마이그레이션이 있으면 먼저 백업 ──────────────────────────────────────
# 롤백은 이미지만 되돌리므로 스키마·데이터를 되돌릴 지점을 여기서 만든다. 못 만들면 아무것도 바꾸지 않고 멈춘다.
SCHEMA_UNCHANGED_FILE="$(mktemp)"
if ! SCHEMA_UNCHANGED_FILE="$SCHEMA_UNCHANGED_FILE" BACKUP_S3_URI="${BACKUP_S3_URI:-}" BACKUP_DIR="${BACKUP_DIR:-/var/backups/shadowfit}" \
     bash "$REL/scripts/backup/pre-migration-backup.sh" "$IMAGE_REPO/backend:$BACKEND_TAG"; then
  log "배포 중단 — 마이그레이션 직전 백업을 뜨지 못했다. 떠 있는 서비스는 그대로다. 디스크·MySQL 상태를 보고 다시 배포할 것"
  exit 1
fi
SCHEMA_UNCHANGED="$(cat "$SCHEMA_UNCHANGED_FILE")"; rm -f "$SCHEMA_UNCHANGED_FILE"

# ── DB 계정 (docs/19-deployment.md §6.3) ─────────────────────────────────────
# 새 백엔드가 붙을 앱 계정을 먼저 맞춘다. 못 맞추면 백엔드가 못 뜨므로 아무것도 바꾸지 않고 멈춘다.
# MySQL 이 안 떠 있으면(새 호스트) MySQL 만 먼저 올린다. 계정은 덤프에 없어 복구한 호스트에서도 여기서 다시 만든다.
if [ "$(docker inspect -f '{{.State.Running}}' shadowfit-mysql 2>/dev/null || true)" != true ]; then
  write_override "$BACKEND_TAG" "$AI_TAG" "$ADMIN_TAG"
  dc up -d mysql
fi
if ! bash "$REL/infra/host/db/apply-app-user.sh" "$ENV_FILE"; then
  log "배포 중단 — DB 계정을 맞추지 못했다. 백엔드·AI 는 그대로다"
  exit 1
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
  # 새 호스트가 태그를 물려받도록 버킷에도 둔다. 실패해도 배포는 성공이다 — 다만 크게 알린다.
  if aws s3 cp "$STATE" "$STATE_S3" --only-show-errors; then
    log "state 사본 저장: $STATE_S3"
  else
    log "⚠️ state 사본 저장 실패 — 호스트를 잃으면 첫 배포에 태그를 손으로 줘야 한다"
  fi
  log "성공"
else
  log "실패 — 로그 마지막 줄:"
  docker logs --tail 40 shadowfit-backend 2>&1 || true
  # 마이그레이션이 실패하면 컨테이너가 다시 뜨면서 마지막 줄이 «실패한 기록이 있다» 로만 채워진다. 처음 실패한 SQL 을 따로 보인다(#1219).
  docker logs shadowfit-backend 2>&1 | grep -m 6 -E '^(SQL State|Error Code|Message|Location|Line|Statement) +:' || true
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

# ── 컨테이너의 EC2 메타데이터 접근 막기 (infra/host/firewall/imds-guard.sh) ─────────────────
# 교체가 끝난 뒤에 건다 — aws-api 네트워크에 아직 안 붙은 옛 백엔드가 떠 있을 때 걸면 그동안 피드 사진이 끊긴다.
# Claude 선택(사용자 미확정): 확인에 실패해도 배포를 되돌리지 않고 크게 알린다. 이미지 롤백으로는 못 고친다.
install_imds_guard() {
  mkdir -p "$ROOT/firewall" \
    && install -m 0755 "$REL/infra/host/firewall/imds-guard.sh" "$ROOT/firewall/imds-guard.sh" \
    && install -m 0644 "$REL/infra/host/systemd/shadowfit-imds-guard.service" /etc/systemd/system/ \
    && systemctl daemon-reload \
    && systemctl enable shadowfit-imds-guard.service \
    && systemctl restart shadowfit-imds-guard.service \
    && "$ROOT/firewall/imds-guard.sh" status >/dev/null
}
if install_imds_guard; then
  # 규칙이 있는지가 아니라 실제로 닿는지를 본다. 토큰 없는 요청이라 자격 증명은 오가지 않는다.
  # 막혔는지는 edge 에서 본다 — AI·MySQL 은 바깥 길이 아예 없는 네트워크라 규칙이 없어도 못 닿는다.
  # IMDSv2 는 401 을 주고 그때 wget 은 실패 코드로 끝난다 — 종료 코드가 아니라 응답이 왔는지를 본다.
  backend_imds="$(docker exec shadowfit-backend wget -S -T 3 -t 1 -O /dev/null http://169.254.169.254/ 2>&1 || true)"
  edge_imds="$(docker exec shadowfit-edge wget -T 3 -O /dev/null http://169.254.169.254/ 2>&1 || true)"
  if [[ "$edge_imds" == *HTTP/* ]]; then
    log "⚠️ 메타데이터 차단이 듣지 않는다 — 앞단(edge) 컨테이너가 호스트의 AWS 역할을 쓸 수 있다"
  elif [[ "$backend_imds" != *HTTP/* ]]; then
    log "⚠️ 백엔드까지 메타데이터가 막혔다 — 피드 사진(S3)이 안 된다. 임시로 풀기: $ROOT/firewall/imds-guard.sh remove"
  else
    log "메타데이터 차단 확인: 백엔드만 닿는다"
  fi
else
  log "⚠️ 메타데이터 차단 설치 실패 — 모든 컨테이너가 호스트의 AWS 역할을 쓸 수 있다"
fi

# ── 공개 앞단(edge) 확인 ───────────────────────────────────────────────────
# 실패해도 배포를 되돌리지 않는다 — 롤백은 이미지 태그만 바꾸므로 앞단 설정·도메인 문제를 못 고친다.
# 대신 크게 알린다. 80 으로 api.<도메인> 을 치면 앞단은 https 로 넘기는 308 을 준다 — 그게 «라우팅이 산다» 는 뜻이다.
SITE_DOMAIN="$(sed -n 's/^SITE_DOMAIN=//p' "$ENV_FILE" | tail -1)"
edge_code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 -H "Host: api.$SITE_DOMAIN" http://127.0.0.1/ || true)"
if [ "$edge_code" = "308" ]; then
  log "edge 확인: api.$SITE_DOMAIN → https 리다이렉트(308). 인증서 상태는 'docker logs shadowfit-edge'"
else
  log "⚠️ edge 응답이 예상과 다르다(http $edge_code) — 공개 경로가 막혀 있을 수 있다. 'docker logs shadowfit-edge' 확인"
fi

# 인증서 사본 올리기 — 새 호스트가 재발급 없이 쓰게 한다.
if has_certs; then
  if aws s3 sync "$ACME_DIR/" "$ACME_S3/" --only-show-errors; then
    log "인증서 사본 저장: $ACME_S3"
  else
    log "⚠️ 인증서 사본 저장 실패 — 호스트를 잃으면 Let's Encrypt 에서 다시 받는다"
  fi
fi

# 오래된 릴리스·이미지 정리 (최근 5개 유지)
ls -1dt "$ROOT"/releases/*/ 2>/dev/null | tail -n +6 | xargs -r rm -rf
# 설정 파일 사본도 이름마다 최근 5개만 (지금 override.yml 이 가리키는 것은 남긴다)
bash "$REL/infra/host/conf/pin-conf.sh" --prune "$CONF_STORE" 5 "$ROOT/override.yml" \
  || log "⚠️ 설정 파일 사본 정리 실패 — $CONF_STORE 가 조금씩 자란다(배포에는 영향 없음)"
# 이미지: 커밋 태그가 붙은 옛 이미지는 `docker image prune` 이 안 지운다(태그 없는 것만 지운다). 지금·직전 버전은 순서와 상관없이 남긴다.
bash "$REL/infra/host/rollout/prune-images.sh" "$IMAGE_REPO" 5 \
  "backend:$BACKEND_TAG" "ai-server:$AI_TAG" "admin-web:$ADMIN_TAG" \
  "backend:$CUR_BACKEND_TAG" "ai-server:$CUR_AI_TAG" "admin-web:$CUR_ADMIN_TAG" \
  || log "⚠️ 옛 이미지 정리 실패 — 루트 디스크가 배포마다 찬다(배포에는 영향 없음)"
docker image prune -f >/dev/null
