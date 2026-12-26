#!/usr/bin/env bash
# 시험용 EC2 한 대에서 root 로: ec2.sh <팔:판>...  준비(A1 의 원본 DB → A8 이미지·영상) 뒤 차례로 돌린다. 끝나면 /root/a8/ALLDONE, 실패하면 FAILED
L=/root/init/infra/ops-lab; W=/root/a8
{ [ -e /root/a1/READY ] || bash $L/a1-disk-full/rig.sh setup; } && { [ -s $W/long.mp4 ] || bash $L/a8-extract-overlap/rig.sh setup; } || { mkdir -p $W; touch $W/FAILED; exit 1; }
for x in "$@"; do bash $L/a8-extract-overlap/rig.sh run "${x%:*}" "${x#*:}" || { mv "$W/out/${x%:*}-${x#*:}" "$W/out/${x/:/-}.bad"; bash $L/a8-extract-overlap/rig.sh run "${x%:*}" "${x#*:}" || touch $W/FAILED; }; done
touch $W/ALLDONE
