#!/usr/bin/env bash
# 시험용 EC2 한 대에서 root 로: ec2.sh <팔:판>...  끝나면 /root/c1/ALLDONE, 실패하면 FAILED
L=$(cd "$(dirname "$0")" && pwd); mkdir -p /root/c1/out
dnf install -y -q python3-pip && pip3 install -q websockets && bash $L/rig.sh setup || { touch /root/c1/FAILED /root/c1/ALLDONE; exit 1; }
for x in "$@"; do bash $L/rig.sh "${x%:*}" "${x#*:}" || { echo "실패 $x"; touch /root/c1/FAILED; }; done; touch /root/c1/ALLDONE
