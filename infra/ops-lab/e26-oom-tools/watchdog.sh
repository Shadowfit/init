#!/usr/bin/env bash
# PC 에서: 6분 동안 ssh 가 안 되는 시험 서버를 재부팅한다(그 판은 «회복 못 함»). 모두 끝나면 나간다. watchdog.sh <함수 파일> <서버>...
. "$1"; shift; export AWS_PAGER=""; declare -A last fin; for n in "$@"; do last[$n]=$(date +%s); done
while :; do left=0; for n in "$@"; do [ "${fin[$n]}" = 1 ] && continue; left=1
  if out=$(timeout 20 ssh $O ec2-user@$(pub $n) 'sudo bash -c "ls /root/e26/LISTDONE 2>/dev/null; echo up"' 2>/dev/null); then last[$n]=$(date +%s); case "$out" in *LISTDONE*) fin[$n]=1; echo "$(date -u +%T) $n 끝";; esac
  elif [ $(( $(date +%s) - last[$n] )) -gt 360 ]; then echo "$(date +%s) $n 재부팅" | tee -a $S/reboots.txt; aws ec2 reboot-instances --instance-ids $(iid $n); last[$n]=$(( $(date +%s) + 120 )); fi; done
  [ $left = 0 ] && break; sleep 10; done; echo 모두-끝
