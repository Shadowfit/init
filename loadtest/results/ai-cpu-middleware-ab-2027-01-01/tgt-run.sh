#!/bin/bash
# usage: tgt-run.sh NAME START_EPOCH PROFILE(0|1) SECS
N=$1; T0=$2; PROF=$3; SECS=$4; O=~/out/$N; mkdir -p $O
cg(){ for c in shadowfit-ai shadowfit-backend shadowfit-mysql shadowfit-ai-nginx; do id=$(sudo docker inspect -f '{{.Id}}' $c); echo "$c $(sed -n 's/^usage_usec //p' /sys/fs/cgroup/system.slice/docker-$id.scope/cpu.stat)"; done; echo "host $(head -1 /proc/stat)"; echo "time $(date +%s.%N)"; }
sleep $(( T0 + 15 - $(date +%s) ))
cg > $O/before
if [ $PROF = 1 ]; then
  for p in $(pgrep -f 'uvicorn app.main:app'); do sudo py-spy record --gil --nonblocking -r 100 -d $SECS -f raw -p $p -o $O/w$p.raw > $O/w$p.log 2>&1 & done
  wait
else sleep $SECS; fi
cg > $O/after
sudo chown -R ec2-user $O
