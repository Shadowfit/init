#!/usr/bin/env bash
# 시험용 EC2 한 대에서 root 로: PROD_INSTANCE_ID=<운영 ID> ec2.sh <팔:판>...  이미지 준비부터 한다. 끝나면 /root/b4/ALLDONE, 실패하면 FAILED
L=$(cd "$(dirname "$0")/.." && pwd); mkdir -p /root/b4/out; : "${PROD_INSTANCE_ID:?}"; export PROD_INSTANCE_ID
{ (cd /root/init && docker build -q -t a2-ai:rig -f ai-server/Dockerfile . >/dev/null) & bash $L/a1-disk-full/rig.sh setup && wait $! && bash $L/b4-db-password/rig.sh setup; } || { touch /root/b4/FAILED /root/b4/ALLDONE; exit 1; }
for x in "$@"; do bash $L/b4-db-password/rig.sh run "${x%:*}" "${x#*:}" || { echo "실패 $x"; touch /root/b4/FAILED; }; done
touch /root/b4/ALLDONE
