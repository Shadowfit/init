#!/bin/bash
# 대상에서: AI 컨테이너가 뜬 뒤의 메모리 최고값과 OOM 횟수. peak.sh <라벨>
d=/sys/fs/cgroup/system.slice/docker-$(docker inspect -f '{{.Id}}' shadowfit-ai).scope
echo "PEAK $1 peak_mib=$(( $(cat $d/memory.peak) / 1048576 )) $(grep -E '^oom_kill ' $d/memory.events) restarts=$(docker inspect -f '{{.RestartCount}}' shadowfit-ai)"
