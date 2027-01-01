#!/bin/bash
# usage: load-run.sh NAME START_EPOCH PROCS PER DURATION
N=$1; export START_AT=$2; cd ~/m; mkdir -p ~/out/$N
for p in $(seq $3); do python3 loadtest/measure_pose_frames_capacity.py --spring http://172.31.12.83:8080 --ai http://172.31.12.83:8000 --no-cgroup --sessions $4 --duration $5 --idle 1 --settle 3 > ~/out/$N/l$p.log 2>&1 & sleep 1; done
wait
