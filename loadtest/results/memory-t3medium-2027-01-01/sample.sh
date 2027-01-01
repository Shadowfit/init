#!/bin/bash
# 2초마다 컨테이너별 memory.current·anon(바이트)과 호스트 MemAvailable(KiB)을 적는다. usage: sample.sh 파일
while :; do
  for c in shadowfit-ai shadowfit-backend shadowfit-mysql shadowfit-ai-nginx; do
    d=/sys/fs/cgroup/system.slice/docker-$(sudo docker inspect -f '{{.Id}}' $c).scope
    echo "$c $(cat $d/memory.current) $(sed -n 's/^anon //p' $d/memory.stat)"
  done
  echo "host $(sed -n 's/^MemAvailable: *\([0-9]*\).*/\1/p' /proc/meminfo) 0"
  sleep 2
done > "$1"
