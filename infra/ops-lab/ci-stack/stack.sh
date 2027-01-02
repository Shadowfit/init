# 운영 compose(docker-compose.prod.yml)를 CI 러너에 그대로 띄운다. source 해서 쓴다: stack_build · stack_up · dc · sql
# 운영과 다른 것: 이미지는 여기서 빌드하고, 로그는 CloudWatch 대신 파일, 인증서는 Caddy 자체 발급, 앞단 포트는 18443(러너의 443 은 다른 것이 쓸 때가 있다).
# 🔴 앞단이 Caddy 이던 구조용이다. nginx 하나로 합친 뒤(#1775)의 커밋에서는 뜨지 않는다 — 다시 재려면 c804c437 에서 돌리거나 이 파일을 nginx 에 맞춘다.
REL=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd); L=/tmp/lab; ENV_FILE=$L/env; PATH_DOWN=$L/ctl/path
log() { echo "[$(date +%H:%M:%S)] $*"; }
dc() { docker compose -p shadowfit --project-directory "$REL" --env-file "$ENV_FILE" -f "$REL/docker-compose.prod.yml" -f "$L/override.yml" "$@"; }
sql() { docker exec -i shadowfit-mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -h127.0.0.1 -uroot -N -B shadowfit' <<< "$1"; }
stack_override() { # 백엔드 태그
  { echo "services:"; for s in mysql shadowfit-backend shadowfit-backend-surge shadowfit-ai ai-nginx edge admin-web; do
      echo "  $s:"; echo "    logging: !override { driver: json-file }"
      case $s in shadowfit-backend*) echo "    image: lab/backend:$1";; shadowfit-ai) echo "    image: lab/ai:v1"; [ -z "${GRPC_VIA:-}" ] || echo "    environment: { BACKEND_GRPC_ADDRESS: '$GRPC_VIA:6565' }";;
        edge) printf '    ports: !override ["18443:443"]\n    volumes:\n      - %s/Caddyfile:/etc/caddy/Caddyfile:ro\n' "$L";; esac; done; } > "$L/override.yml"; }
stack_build() { mkdir -p $L/refs $L/photos $L/ctl; chmod 777 $L/refs $L/photos; echo up > $PATH_DOWN
  docker build -q -f "$REL/backend/Dockerfile" -t lab/backend:v1 "$REL" & local b=$!; docker build -q -f "$REL/ai-server/Dockerfile" -t lab/ai:v1 "$REL"; wait $b
  printf 'FROM lab/backend:v1\nLABEL lab=v2\n' | docker build -q -t lab/backend:v2 -; }
stack_up() { r() { openssl rand -hex 24; }; local p; p=$(r)
  cat > "$ENV_FILE" <<E
MYSQL_ROOT_PASSWORD=$(r)
MYSQL_USER=shadowfit
MYSQL_PASSWORD=$p
DB_USERNAME=shadowfit
DB_PASSWORD=$p
JWT_SECRET=$(openssl rand -base64 48 | tr -d '\n')
INTERNAL_API_TOKEN=$(r)
HEALTH_DATA_KEY=$(openssl rand -base64 32)
CORS_ALLOWED_ORIGINS=http://localhost
SITE_DOMAIN=lab.test
FEED_PHOTO_HOST_DIR=$L/photos
REFERENCE_VIDEO_HOST_DIR=$L/refs
BACKEND_MEM_LIMIT=${BACKEND_MEM:-2048m}
BACKEND_CPU_LIMIT=${CPUS:-4}
AI_MEM_LIMIT=1024m
AI_WORKER_COUNT=${WORKERS:-3}
${SPOOL_OFF:+AI_SPOOL_DIR=}
E
  sed -E 's/^\tadmin off$/\tadmin off\n\tlocal_certs/' "$REL/infra/edge/Caddyfile" > "$L/Caddyfile"; grep -q local_certs "$L/Caddyfile"
  grep -q api.lab.test /etc/hosts || echo '127.0.0.1 api.lab.test ai.lab.test' | sudo tee -a /etc/hosts >/dev/null
  stack_override v1; dc up -d --quiet-pull 2>&1 | tail -3
  stack_wait || { docker logs --tail 60 shadowfit-backend; docker logs --tail 40 shadowfit-ai; return 1; }
  log "전부 healthy"; }
stack_wait() { local i c ok; for i in $(seq 100); do ok=1; for c in mysql backend ai; do [ "$(docker inspect -f '{{.State.Health.Status}}' shadowfit-$c 2>/dev/null)" = healthy ] || ok=0; done; [ $ok = 1 ] && return 0; sleep 3; done; return 1; }
