#!/usr/bin/env bash
# 컨테이너 네트워크 시험 — 서비스끼리 닿는 범위와 EC2 메타데이터 차단(imds-guard.sh). 격리된 Docker(dind) 안에서 docker-compose.prod.yml 을 그대로 띄우고(이미지만 가벼운 것으로 바꾼다)
# 가짜 메타데이터 서버에 컨테이너마다 요청을 보낸다. 이 PC·러너의 방화벽은 건드리지 않는다.
#
#   bash infra/host/firewall/test-container-network.sh [docker 버전 태그]   # 기본 25-dind (AL2023 의 Docker 25 에 맞춤)
#
# 못 보는 것: 진짜 IMDSv2 의 토큰·hop limit, 실제 AWS 자격 증명, systemd 기동 순서.
set -uo pipefail

if [ "${1:-}" != "--inside" ]; then
  HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  REPO="$(cd "$HERE/../../.." && pwd)"
  TAG="${1:-25-dind}"; NAME="imds-guard-test-$$"
  trap 'docker rm -fv "$NAME" >/dev/null 2>&1' EXIT
  export MSYS_NO_PATHCONV=1
  docker run -d --privileged --name "$NAME" --entrypoint sleep -e DOCKER_TLS_CERTDIR= "docker:$TAG" 600 >/dev/null || exit 1
  tar -C "$REPO" -cf - docker-compose.prod.yml infra/host/firewall | docker exec -i "$NAME" sh -c 'mkdir -p /repo && tar -C /repo -xf -' || exit 1
  docker exec "$NAME" sh -c 'apk add -q --no-cache bash iproute2 && sed -i "s/\r$//" /repo/infra/host/firewall/*.sh && exec bash /repo/infra/host/firewall/test-container-network.sh --inside'
  exit $?
fi

# ── 여기부터 격리된 Docker 안 ────────────────────────────────────────────────
PASS=0; FAIL=0
check() { if [ "$2" = "$3" ]; then PASS=$((PASS+1)); echo "  ✓ $1"; else FAIL=$((FAIL+1)); echo "  ✗ $1: 기대 «$3» 실제 «$2»"; fi; }
GUARD=/repo/infra/host/firewall/imds-guard.sh
# dind 는 시작할 때 최상위 cgroup 을 비우고 하위로 나눈다. 그 순간 이 시험이 띄운 프로세스가 최상위에 있으면
# «sed: write error» 로 시작에 실패한다(여섯 번에 한 번꼴) → 먼저 하위로 옮겨 둔다. 자식 프로세스도 따라온다.
if [ -f /sys/fs/cgroup/cgroup.controllers ]; then
  mkdir -p /sys/fs/cgroup/init && echo $$ > /sys/fs/cgroup/init/cgroup.procs
fi
start_docker() {
  dockerd-entrypoint.sh dockerd --host=unix:///var/run/docker.sock >>/var/log/dockerd.log 2>&1 &
  for _ in $(seq 60); do docker info >/dev/null 2>&1 && return 0; sleep 0.5; done
  tail -20 /var/log/dockerd.log; exit 1
}
stop_docker() { kill "$(cat /var/run/docker.pid)"; while pgrep -x dockerd >/dev/null; do sleep 0.3; done; }

# 가짜 메타데이터 서버. 호스트 자신이 아니라 «바깥» 에 있어야 운영처럼 FORWARD 를 지난다 → 별도 네트워크 네임스페이스.
ip netns add imds
ip link add v-host type veth peer name v-imds
ip link set v-imds netns imds
ip addr add 169.254.0.1/16 dev v-host; ip link set v-host up
ip netns exec imds sh -c 'ip addr add 169.254.169.254/16 dev v-imds; ip link set v-imds up; ip link set lo up; ip route add default via 169.254.0.1'
printf '#!/bin/sh\nwhile read -r l && [ "${#l}" -gt 1 ]; do :; done\nprintf "HTTP/1.0 200 OK\\r\\n\\r\\nFAKE-CREDENTIALS\\n"\n' > /usr/local/bin/imds-reply; chmod +x /usr/local/bin/imds-reply
ip netns exec imds nc -lk -p 80 -e /usr/local/bin/imds-reply &

start_docker
echo "Docker $(docker version -f '{{.Server.Version}}') · compose $(docker compose version --short)"

# 컨테이너 이미지는 내려받지 않고 여기 있는 busybox 로 만든다 — Docker Hub 내려받기 한도에 걸리면 시험이 이유 없이 실패한다.
tar -C / -cf - bin lib etc usr/bin/wget usr/bin/getent 2>/dev/null | docker import - imds-test-box >/dev/null || exit 1

cd /repo || exit 1
# 필수 환경 변수는 이름만 채운다.
sed -n 's/.*\${\([A-Z_0-9]*\):?.*/\1/p' docker-compose.prod.yml | sort -u | sed 's/$/=x/' > .env
sed -i 's/^\(.*_MEM_LIMIT\)=x/\1=32m/; s/^\(.*_CPU_LIMIT\)=x/\1=1/; s#^\(.*_HOST_DIR\)=x#\1=/tmp/files#' .env
{
  echo "services:"
  for s in mysql shadowfit-backend shadowfit-backend-surge shadowfit-ai ai-nginx admin-web edge; do
    printf '  %s:\n    image: imds-test-box\n    entrypoint: ["sleep", "600"]\n    command: !reset []\n    init: true\n' "$s"
    printf '    volumes: !reset []\n    logging: !override {driver: json-file}\n    healthcheck: !override {test: ["CMD", "true"], interval: 1s}\n'
  done
} > test.yml
dc() { docker compose -p shadowfit --profile surge --profile admin -f docker-compose.prod.yml -f test.yml "$@"; }
dc up -d >/var/log/up.log 2>&1 || { cat /var/log/up.log; exit 1; }

get() { docker exec "$1" wget -qO- -T 2 http://169.254.169.254/ 2>/dev/null || echo 막힘; }
OTHERS="shadowfit-mysql shadowfit-ai shadowfit-ai-nginx shadowfit-admin-web shadowfit-edge"
expect_guarded() {
  local c
  for c in $OTHERS; do check "$1: $c 는 못 받는다" "$(get "$c")" 막힘; done
  for c in shadowfit-backend shadowfit-backend-surge; do check "$1: $c 는 받는다" "$(get "$c")" FAKE-CREDENTIALS; done
}

echo "── 서비스끼리 닿는 범위"
# 이름이 안 풀리는 것만으로는 막힌 게 아니다 — 상대의 모든 IP 로 직접 두드린다.
reach() {
  local ip
  for ip in $(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' "$2"); do
    docker exec "$1" ping -c1 -W1 "$ip" >/dev/null 2>&1 && { echo 닿음; return; }
  done
  echo 막힘
}
allowed() { # 붙어 있어야 하는 짝. 나머지는 모두 막혀야 한다.
  case " $1 $2 " in
    *" shadowfit-backend "*|*" shadowfit-backend-surge "*) echo 닿음 ;;
    " shadowfit-ai shadowfit-ai-nginx "|" shadowfit-ai-nginx shadowfit-ai ") echo 닿음 ;;
    *mysql*|*" shadowfit-ai "*) echo 막힘 ;;
    *) echo 닿음 ;;   # edge · ai-nginx · admin-web 은 front 를 같이 쓴다
  esac
}
ALL="$OTHERS shadowfit-backend shadowfit-backend-surge"
for a in $ALL; do for b in $ALL; do [ "$a" = "$b" ] || check "$a → $b" "$(reach "$a" "$b")" "$(allowed "$a" "$b")"; done; done
# 실제로 쓰는 이름이 풀리는가 (compose·Caddyfile·nginx 설정에 적힌 이름)
for p in "edge shadowfit-backend" "edge ai-nginx" "edge admin-web" "admin-web shadowfit-backend" "ai-nginx shadowfit-ai" \
         "ai shadowfit-backend" "backend shadowfit-ai" "backend shadowfit-mysql"; do
  set -- $p
  check "이름: $1 에서 $2" "$(docker exec "shadowfit-$1" getent hosts "$2" >/dev/null && echo ok)" ok
done

echo "── 규칙 없음 (문제 재현) — 바깥 길이 있는 컨테이너는 받고, internal 에만 붙은 MySQL·AI 는 못 받는다"
for c in shadowfit-ai-nginx shadowfit-admin-web shadowfit-edge; do check "없음: $c 도 받는다" "$(get "$c")" FAKE-CREDENTIALS; done
for c in shadowfit-mysql shadowfit-ai; do check "없음: $c 는 바깥에 못 나간다" "$(get "$c")" 막힘; done
bash $GUARD status >/dev/null 2>&1; check "규칙이 없으면 status 가 실패한다" "$([ $? -ne 0 ] && echo 실패)" 실패

echo "── 규칙 적용"
bash $GUARD apply; check "apply 성공" $? 0
expect_guarded 적용
check "호스트 자신은 받는다" "$(wget -qO- -T 2 http://169.254.169.254/)" FAKE-CREDENTIALS
check "임의의 컨테이너(기본 브리지)도 막힌다" "$(docker run --rm imds-test-box wget -qO- -T 2 http://169.254.169.254/ 2>/dev/null || echo 막힘)" 막힘

bash $GUARD apply; check "두 번 적용해도 연결 규칙은 하나" "$(iptables -S DOCKER-USER | grep -c SHADOWFIT-IMDS)" 1

echo "── 백엔드 다시 만들기 (배포)"
dc up -d --force-recreate shadowfit-backend shadowfit-backend-surge >/dev/null 2>&1
expect_guarded 재생성

echo "── Docker 재시작"
stop_docker; start_docker; dc up -d >/dev/null 2>&1
expect_guarded "Docker 재시작"

echo "── 재부팅 (방화벽이 비고, 규칙이 Docker 보다 먼저 들어간다)"
stop_docker
iptables -F; iptables -X; iptables -t nat -F; iptables -t nat -X
bash $GUARD apply; start_docker; dc up -d >/dev/null 2>&1
expect_guarded 재부팅

bash $GUARD remove; check "빼면 원래대로" "$(get shadowfit-edge)" FAKE-CREDENTIALS

echo "통과 $PASS · 실패 $FAIL"
[ "$FAIL" -eq 0 ]
