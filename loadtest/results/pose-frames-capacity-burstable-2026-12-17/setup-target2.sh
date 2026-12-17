#!/bin/bash
set -e
while [ ! -f /var/tmp/ready ]; do sleep 5; done
mkdir -p ~/src && tar xzf ~/src.tgz -C ~/src
sudo mkdir -p /opt/m/feed /opt/m/ref && sudo chmod 777 /opt/m/feed /opt/m/ref
cd ~/src
if [ "$(uname -m)" = aarch64 ]; then
  # 측정 전용: mediapipe 0.10.21 은 리눅스 arm64 휠이 없어 0.10.18 로 바꾸고 해시 고정을 푼다(좌표 경로는 서버 추론을 안 쓴다).
  sed -i -E '/^\s+--hash=/d; s/ \\$//; s/^mediapipe==0\.10\.21/mediapipe==0.10.18/' ai-server/requirements.txt
  sed -i 's/ --require-hashes//' ai-server/Dockerfile
  echo "ARM patch applied"; grep -n "^mediapipe" ai-server/requirements.txt
fi
sudo docker build -q -t sf/backend:m -f backend/Dockerfile .
sudo docker build -q -t sf/ai:m -f ai-server/Dockerfile .
sudo docker compose --env-file ~/env -f docker-compose.prod.yml -f ~/docker-compose.measure.yml up -d mysql shadowfit-backend shadowfit-ai ai-nginx
echo SETUP-DONE
