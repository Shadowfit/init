#!/usr/bin/env bash
# 시험용 EC2 한 대에서 root 로: ec2.sh <팔:판>...  끝나면 /root/b7/ALLDONE, 실패하면 FAILED
L=$(cd "$(dirname "$0")/.." && pwd); cd $L/b7-replica-read; mkdir -p /root/b7/out
{ modprobe sch_netem || dnf install -y -q "kernel-modules-extra-$(uname -r)" || dnf install -y -q kernel-modules-extra; } && dnf install -y -q python3-pip iproute-tc && pip3 install -q pymysql cryptography \
  && bash $L/a1-disk-full/rig.sh setup && python3 rig.py base || { touch /root/b7/FAILED /root/b7/ALLDONE; exit 1; }
for x in "$@"; do python3 rig.py "${x%:*}" "${x#*:}" || { echo "실패 $x"; touch /root/b7/FAILED; }; done; touch /root/b7/ALLDONE
