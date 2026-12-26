#!/usr/bin/env bash
# 시험용 EC2 한 대에서 root 로: ec2.sh <팔:판>...  A1 의 원본 DB(rig.sh setup)가 있어야 한다. 끝나면 /root/b1/ALLDONE, 실패하면 FAILED
cd "$(dirname "$0")" || exit 1; mkdir -p /root/b1
{ dnf install -y -q python3-pip && pip3 install -q pymysql cryptography && { [ -e /root/b1/READY ] || python3 rig.py base; } && python3 rig.py patch; } || { touch /root/b1/FAILED; exit 1; }
for x in "$@"; do python3 rig.py run "${x%:*}" "${x#*:}" || touch /root/b1/FAILED; done
touch /root/b1/ALLDONE
