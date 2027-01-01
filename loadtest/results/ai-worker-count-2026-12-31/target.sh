#!/bin/bash
# 대상 박스에서 ec2-user 로 실행.
#   target.sh build <팔>   — ~/arm-<팔>.tgz(git archive)를 풀고 이미지를 만든다
#   target.sh up <팔>      — 스택을 내리고(볼륨까지) 그 팔의 이미지·compose·nginx 설정으로 새로 띄운다
set -euo pipefail
CMD=$1
ARM=$2
DIR=$HOME/arm-$ARM

# 컨테이너 한도는 운영 xlarge 값(12-16 limits-xlarge.env)
if [ ! -f "$HOME/env" ]; then
  r() { head -c 32 /dev/urandom | base64 | tr -d '/+='; }
  J=$(head -c 48 /dev/urandom | base64 -w0)
  DBPW=$(r)
  cat > "$HOME/env" <<EOF
AI_MEM_LIMIT=2843m
AI_CPU_LIMIT=4
BACKEND_MEM_LIMIT=2048m
BACKEND_CPU_LIMIT=4
INNODB_BUFFER_POOL_SIZE=1G
AI_WORKER_COUNT=3
MYSQL_ROOT_PASSWORD=$(r)
MYSQL_USER=shadowfit
MYSQL_PASSWORD=$DBPW
DB_USERNAME=shadowfit
DB_PASSWORD=$DBPW
INTERNAL_API_TOKEN=$(r)
JWT_SECRET=$J
CORS_ALLOWED_ORIGINS=http://localhost
SITE_DOMAIN=localhost
REFERENCE_VIDEO_HOST_DIR=/opt/m/ref
FEED_PHOTO_HOST_DIR=/opt/m/feed
EOF
fi

compose() {
  BACKEND_IMAGE=sf/backend AI_IMAGE=sf/ai IMAGE_TAG="$1" docker compose -p sf --project-directory "$HOME/arm-$1" \
    --env-file "$HOME/env" -f "$HOME/arm-$1/docker-compose.prod.yml" -f "$HOME/docker-compose.measure.yml" "${@:2}"
}

case $CMD in
  build)
    rm -rf "$DIR"; mkdir -p "$DIR"; tar xzf "$HOME/arm-$ARM.tgz" -C "$DIR"
    cd "$DIR"
    docker build -q -t sf/backend:"$ARM" -f backend/Dockerfile .
    docker build -q -t sf/ai:"$ARM" -f ai-server/Dockerfile .
    ;;
  up)
    W=${ARM#w}
    sed -i "s/^AI_WORKER_COUNT=.*/AI_WORKER_COUNT=$W/" "$HOME/env"
    ARM=head
    compose head down -v --remove-orphans >/dev/null 2>&1 || true
    compose "$ARM" up -d --no-build mysql shadowfit-backend shadowfit-ai ai-nginx
    for _ in $(seq 1 90); do
      h=$(docker inspect -f '{{.State.Health.Status}}' shadowfit-backend 2>/dev/null || true)
      a=$(docker inspect -f '{{.State.Health.Status}}' shadowfit-ai 2>/dev/null || true)
      [ "$h" = healthy ] && [ "$a" = healthy ] && { echo "UP w$W workers=$(docker exec shadowfit-ai sh -c 'echo $AI_WORKER_COUNT') uvicorn=$(docker top shadowfit-ai | grep -c '[u]vicorn')"; exit 0; }
      sleep 3
    done
    docker ps -a; docker logs --tail 40 shadowfit-backend; exit 1
    ;;
esac
