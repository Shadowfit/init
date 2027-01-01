#!/bin/bash
# 대상: 5초마다 시각·컨테이너 누적 CPU(usec)·메모리(byte)·호스트 /proc/stat. usage: sample.sh 파일
ids=""; for c in shadowfit-ai shadowfit-backend shadowfit-mysql shadowfit-ai-nginx; do ids="$ids $c:$(sudo docker inspect -f '{{.Id}}' $c)"; done
while :; do
  t=$(date +%s.%N)
  for x in $ids; do d=/sys/fs/cgroup/system.slice/docker-${x#*:}.scope; echo "$t ${x%:*} $(sed -n 's/^usage_usec //p' $d/cpu.stat) $(cat $d/memory.current)"; done
  echo "$t host $(head -1 /proc/stat | cut -c4-)"
  sleep 5
done > "$1"
