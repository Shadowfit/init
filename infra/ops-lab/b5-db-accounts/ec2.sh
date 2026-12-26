#!/usr/bin/env bash
# 시험용 EC2 한 대에서 root 로: ec2.sh <flow|tests> <인자>...  예) ec2.sh flow one:1 dml:1 · ec2.sh tests one:1:mysql part:1:all. 끝나면 /root/b5/ALLDONE
L=$(cd "$(dirname "$0")/.." && pwd); mkdir -p /root/b5/out; kind=$1; shift; { git -C /root/init rev-parse HEAD; free -m | sed -n 2p; } > /root/b5/out/manifest-$kind.txt
if [ $kind = flow ]; then { (cd /root/init && docker build -q -t a2-ai:rig -f ai-server/Dockerfile . >/dev/null) & bash $L/a1-disk-full/rig.sh setup && wait $!; docker pull -q nginx:1.31.0-alpine >/dev/null; }
else dnf install -y -q java-21-amazon-corretto-devel && fallocate -l 4G /root/swap && chmod 600 /root/swap && mkswap /root/swap >/dev/null && swapon /root/swap; fi || { touch /root/b5/FAILED /root/b5/ALLDONE; exit 1; }
for x in "$@"; do bash $L/b5-db-accounts/rig.sh $kind ${x//:/ } || { echo "실패 $x"; touch /root/b5/FAILED; }; done
touch /root/b5/ALLDONE
