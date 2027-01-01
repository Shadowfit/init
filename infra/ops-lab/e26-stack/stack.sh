# 시험 서버에서 source 한다. 운영 compose + lab.yml 을 운영 한도로 띄우고, 공개 경로(Caddy TLS)로 준비를 확인한다.
# 한도: 백엔드 1024m·CPU 2, 버퍼풀 256M, 워커 2 는 A2 실험이 적어 둔 운영 값. AI 1024m 은 2027-01-01 에 바뀐 Terraform 기본값.
[ ! -e /opt/shadowfit ] || { echo "운영 배포가 있는 서버다 — 멈춘다"; exit 1; }
REPO=/root/init; ST=/root/lab; DOM=lab.internal; ALL="shadowfit-mysql shadowfit-ai shadowfit-backend shadowfit-ai-nginx shadowfit-edge"
SVC="mysql shadowfit-backend shadowfit-ai ai-nginx edge"
dc(){ local f x=(); for f in ${EXTRA:-}; do x+=(-f "$f"); done; docker compose --project-directory $REPO --env-file $ST/env -f $REPO/docker-compose.prod.yml -f $ST/stack/lab.yml "${x[@]}" "$@"; }
stack_setup(){ # 이미지 주소
  mkdir -p $ST/feed; chown 10001:10001 $ST/feed
  [ -f $ST/env ] || { local p; p=$(openssl rand -hex 16); cat > $ST/env <<X
MYSQL_USER=shadowfit
MYSQL_PASSWORD=$p
DB_USERNAME=shadowfit
DB_PASSWORD=$p
MYSQL_ROOT_PASSWORD=$(openssl rand -hex 16)
INTERNAL_API_TOKEN=$(openssl rand -hex 16)
JWT_SECRET=$(openssl rand -base64 48 | tr -d '\n')
CORS_ALLOWED_ORIGINS=http://localhost
FEED_PHOTO_HOST_DIR=$ST/feed
SITE_DOMAIN=$DOM
AI_MEM_LIMIT=1024m
BACKEND_MEM_LIMIT=1024m
BACKEND_CPU_LIMIT=2
INNODB_BUFFER_POOL_SIZE=256M
AI_WORKER_COUNT=2
X
  }
  grep -q api.$DOM /etc/hosts || echo "127.0.0.1 api.$DOM ai.$DOM" >> /etc/hosts
  docker image inspect lab-ai:rig >/dev/null 2>&1 || { until curl -fsI "$1" >/dev/null 2>&1; do sleep 3; done; curl -fsS "$1" | gunzip | docker load; }
  docker pull -q eclipse-temurin:21-jdk >/dev/null & dc pull -q mysql ai-nginx edge; wait; }
ready(){ local _; for _ in $(seq 180); do curl -kfs -m 3 https://api.$DOM/health >/dev/null 2>&1 && curl -kfs -m 3 https://ai.$DOM/health >/dev/null 2>&1 && return 0; sleep 1; done; docker ps -a; docker logs --tail 30 shadowfit-backend; return 1; }
stack_up(){ dc down -t 20 >/dev/null 2>&1 || true; dc up -d $SVC >/dev/null 2>$ST/up.err || { cat $ST/up.err; return 1; }; ready; }
cgdir(){ ls -d /sys/fs/cgroup/*.slice/docker-"$(docker inspect -f '{{.Id}}' "$1")".scope; }
manifest(){ date -u; git -C $REPO rev-parse HEAD; uname -r; nproc; free -m; docker --version; docker compose version; sysctl net.core.somaxconn net.ipv4.tcp_max_syn_backlog net.ipv4.ip_local_port_range net.ipv4.tcp_tw_reuse vm.overcommit_memory; grep -E 'LIMIT|POOL|WORKER' $ST/env; docker inspect -f '{{.Name}} mem={{.HostConfig.Memory}} cpu={{.HostConfig.NanoCpus}} {{.Config.Image}}' $ALL; }
