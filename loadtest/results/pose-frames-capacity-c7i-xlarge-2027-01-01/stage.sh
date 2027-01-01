#!/bin/bash
# 부하기: usage stage.sh 이름 대상IP 프로세스당세션 초  (프로세스 6개)
N=$1; H=$2; cd ~/m; mkdir -p ~/out/$N
for p in 1 2 3 4 5 6; do
  python3 -u loadtest/measure_pose_frames_capacity.py --spring http://$H:8080 --ai http://$H:8000 --no-cgroup --sessions $3 --duration $4 --idle 1 --settle 30 > ~/out/$N/l$p.log 2>&1 &
  sleep 1
done
top -b -d 30 -n 6 | grep -E '^%Cpu' > ~/out/$N/loader-cpu.log &
T=$!; wait $(jobs -p | grep -v "^$T$"); kill $T 2>/dev/null
echo "ok=$(grep -l '"requests_ok"' ~/out/$N/l*.log | wc -l)/6"
