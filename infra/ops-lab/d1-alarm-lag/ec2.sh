#!/usr/bin/env bash
# 시험용 EC2 한 대에서 root 로. ec2.sh <장애:판>... 끝나면 /root/d1/ALLDONE, 실패하면 FAILED
L=$(cd "$(dirname "$0")" && pwd); mkdir -p /root/d1/out; cd /root/init
docker pull -q caddy:2.11.9-alpine & bash infra/ops-lab/a1-disk-full/rig.sh setup && docker build -q -t a2-ai:rig -f ai-server/Dockerfile . && wait || { touch /root/d1/FAILED /root/d1/ALLDONE; exit 1; }
cp /root/a1/out/manifest.txt /root/d1/out/
for x in "$@"; do bash $L/rig.sh run "${x%:*}" "${x#*:}" || { echo "실패 $x"; touch /root/d1/FAILED; }; done; touch /root/d1/ALLDONE
