#!/usr/bin/env bash
# 부하기에서 이미지를 한 번만 빌드해 사설 주소로 나눠 준다(시험 서버마다 빌드하면 CPU 크레딧을 먼저 쓴다). build.sh <커밋>
set -euo pipefail
cd /root/init; git fetch -q --depth 1 origin "$1"; git checkout -q "$1"
docker build -q -t lab-backend:rig -f backend/Dockerfile . & a=$!; docker build -q -t lab-ai:rig -f ai-server/Dockerfile . & b=$!; wait $a; wait $b
mkdir -p /root/share; docker save lab-backend:rig lab-ai:rig | gzip -1 > /root/share/images.tgz.part; mv /root/share/images.tgz.part /root/share/images.tgz
