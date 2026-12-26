#!/usr/bin/env bash
# 시험용 EC2 한 대에서 root 로: ec2.sh <비율-오류율-초당 요청:판>...  끝나면 /root/c3/ALLDONE, 실패하면 FAILED. 이미 준비된 서버면 준비를 건너뛴다
L=$(cd "$(dirname "$0")" && pwd); mkdir -p /root/c3/out
[ -e /root/c3/out/manifest.txt ] || bash $L/rig.sh setup || { touch /root/c3/FAILED /root/c3/ALLDONE; exit 1; }
for x in "$@"; do python3 $L/probe.py "${x%:*}" "${x#*:}" || { echo "실패 $x"; touch /root/c3/FAILED; }; done; touch /root/c3/ALLDONE
