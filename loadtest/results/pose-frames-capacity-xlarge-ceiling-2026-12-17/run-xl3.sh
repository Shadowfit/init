#!/bin/bash
# 부하기 프로세스 6개로 나눠 총 세션 수를 늘린다 — 한 프로세스(asyncio 한 스레드) 천장 배제
cd ~/m
H=172.31.5.168
until curl -sf -o /dev/null http://$H:8000/health && [ "$(curl -s -o /dev/null -w '%{http_code}' http://$H:8080/member/login)" = 401 ]; do sleep 10; done
ssh ec2-user@$H true
C=shadowfit-ai,shadowfit-backend,shadowfit-mysql,shadowfit-ai-nginx
for per in 7 14 20 27 34 40; do
  tot=$((per*6))
  for p in 1 2 3 4 5 6; do
    DOCKER_HOST=ssh://ec2-user@$H python3 loadtest/measure_pose_frames_capacity.py --spring http://$H:8080 --ai http://$H:8000 --containers $C --ai-workers 3 --sessions $per --duration 90 --idle 1 --settle 25 > xl-$tot-$p.log 2>&1 &
    sleep 1
  done
  sleep 60; top -b -d 10 -n 3 | grep -E "^%Cpu" > xl-$tot-lgtop.log; ssh ec2-user@$H 'top -b -d 10 -n 2 | grep -E "^%Cpu"' > xl-$tot-tgttop.log
  wait; sleep 20
done
echo RUN-DONE > xl-done
