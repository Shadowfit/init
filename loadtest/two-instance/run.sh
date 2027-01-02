#!/bin/bash
# EC2(AL2023) user-data 에서 저장소를 받은 뒤 root 로 실행한다. 결과는 콘솔에 찍고 스스로 내려간다.
exec > /var/log/repro.log 2>&1
say() { echo "REPRO $*" > /dev/console; echo "REPRO $*"; }
finish() {
  say "LOG_TAIL"; tail -n 30 /var/log/repro.log | cut -c1-200 > /dev/console
  if ! grep -q "^6_local_cache" /tmp/repro.out 2>/dev/null; then for c in shadowfit-backend shadowfit-backend2; do docker logs --tail 12 $c 2>&1 | cut -c1-300 > /dev/console; done; fi
  say "END"; sleep 240; shutdown -h now
}
trap finish EXIT
set -euo pipefail
cd "$(dirname "$0")/../.."
say "step=install"
dnf -q -y install docker python3-pip
systemctl start docker
mkdir -p /usr/local/lib/docker/cli-plugins
curl -sSfL -o /usr/local/lib/docker/cli-plugins/docker-compose https://github.com/docker/compose/releases/download/v2.32.4/docker-compose-linux-x86_64
curl -sSfL -o /usr/local/lib/docker/cli-plugins/docker-buildx https://github.com/docker/buildx/releases/download/v0.21.2/buildx-v0.21.2.linux-amd64
chmod +x /usr/local/lib/docker/cli-plugins/*
fallocate -l 4G /swap; chmod 600 /swap; mkswap /swap; swapon /swap
R() { openssl rand -hex 24; }
DBPW=$(R)
cat > .env <<ENV
MYSQL_DATABASE=shadowfit
MYSQL_USER=shadowfit
MYSQL_ROOT_PASSWORD=$(R)
MYSQL_PASSWORD=$DBPW
DB_USERNAME=shadowfit
DB_PASSWORD=$DBPW
JWT_SECRET=$(openssl rand -base64 48 | tr -d '\n')
INTERNAL_API_TOKEN=$(R)
MYSQL_EXPORTER_PASSWORD=$(R)
AI_CPU_LIMIT=2
BACKEND_CPU_LIMIT=2
BACKEND_MEM_LIMIT=1536m
ENV
mkdir -p backend/data/feed-photos backend/data/reference-videos; chmod 777 backend/data/*
DC="docker compose -f docker-compose.yml -f loadtest/two-instance/compose.override.yml"
$DC config -q
say "step=build"
$DC build shadowfit-backend shadowfit-ai
say "step=up"
$DC up -d --no-build mysql shadowfit-backend shadowfit-backend2 shadowfit-ai ai-nginx
for i in $(seq 1 90); do
  curl -s -o /dev/null http://localhost:8080/ && curl -s -o /dev/null http://localhost:8081/ && break
  sleep 5
done
sleep 20
$DC ps --format '{{.Name}} {{.Status}}' | sed 's/^/REPRO /' > /dev/console
say "step=repro"
python3 -m venv /tmp/venv
/tmp/venv/bin/pip -q install httpx websockets
OUT=/tmp/result.json /tmp/venv/bin/python loadtest/two-instance/repro.py 2>&1 | tee /tmp/repro.out
say "RESULT_BEGIN"
grep -E '^[0-9]_|_error|ERROR' /tmp/repro.out | sed 's/^/REPRO /' > /dev/console
say "RESULT_END"
