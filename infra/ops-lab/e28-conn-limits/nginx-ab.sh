#!/usr/bin/env bash
# PC 에서. 앞단 512m 은 그대로 두고 nginx worker_connections 만 1024 ↔ 4096. nginx-ab.sh <함수 파일> <이름> <단계>...
. "$1"; T=$2; shift 2; q=; for a in "$@"; do q="$q '$a'"; done; L=/root/lab/ops-lab/e28-conn-limits
r T28 "docker run --rm --entrypoint cat \$(docker inspect -f '{{.Config.Image}}' shadowfit-ai-nginx) /etc/nginx/nginx.conf > /root/e28/base.conf && sed 's/worker_connections *1024/worker_connections 4096/' /root/e28/base.conf > /root/e28/nginx.conf; grep worker_conn /root/e28/nginx.conf; cd /root/e28/out; true; nsenter -t \$(docker inspect -f '{{.State.Pid}}' shadowfit-ai-nginx) -n sysctl net.ipv4.tcp_max_tw_buckets | tee tw.txt"
i=0; for a in 1024 4096 4096 1024 1024 4096 4096 1024 1024 4096; do i=$((i+1))
  r T28 ". /root/lab/stack/stack.sh; EXTRA='$L/edge512.yml $([ $a = 4096 ] && echo $L/nginx4096.yml)' dc up -d --force-recreate --no-deps edge ai-nginx >/dev/null 2>&1; ready; docker exec shadowfit-ai-nginx grep -q 'worker_connections  *$a;' /etc/nginx/nginx.conf" || { echo "$i n$a nginx 가 뜨지 않았다"; continue; }
  r L28 "bash $L/ladder.sh $(prv T28) /root/e28/conns.jsonl ab-$T$a-$i $q"
  echo "$i n$a 경고 $(r T28 "docker logs shadowfit-ai-nginx 2>&1 | grep -c 'connections are not enough'")"; done
