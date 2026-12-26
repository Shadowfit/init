#!/usr/bin/env bash
# 시험용 EC2 한 대에서 root 로: ec2.sh <팔:판>...  끝나면 /root/b6/ALLDONE, 실패하면 FAILED
L=$(cd "$(dirname "$0")/.." && pwd); cd $L/b6-binlog-flush; mkdir -p /root/b6/out
dnf install -y -q python3-pip && pip3 install -q pymysql cryptography && bash $L/a1-disk-full/rig.sh setup && python3 rig.py base || { touch /root/b6/FAILED /root/b6/ALLDONE; exit 1; }
for x in "$@"; do python3 rig.py "${x%:*}" "${x#*:}" || { echo "실패 $x"; touch /root/b6/FAILED; }; done; touch /root/b6/ALLDONE
