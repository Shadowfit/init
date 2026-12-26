#!/usr/bin/env bash
# 시험용 EC2 한 대에서 root 로: ec2.sh <팔:판>...  B1 의 rig.py base 가 끝나 있어야 한다. 끝나면 /root/b3/ALLDONE, 실패하면 FAILED
cd "$(dirname "$0")" || exit 1; mkdir -p /root/b3/out; cp /root/b1/out/manifest.txt /root/b3/out/ 2>/dev/null
for x in "$@"; do python3 rig.py "${x%:*}" "${x#*:}" || touch /root/b3/FAILED; done
touch /root/b3/ALLDONE
