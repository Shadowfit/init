#!/bin/bash
# 대상에서: usage run.sh 팔 — AI 만 그 팔의 이미지로 새로 띄운다
set -e; cd ~/app; C="sudo docker compose -f docker-compose.prod.yml -f docker-compose.measure.yml -f rl.yml"
sudo docker tag ai:$1 ghcr.io/shadowfit/init/ai-server:latest
$C up -d --force-recreate --no-deps --pull never shadowfit-ai >/dev/null 2>&1
for i in $(seq 60); do [ "$(sudo docker inspect -f '{{.State.Health.Status}}' shadowfit-ai)" = healthy ] && break; sleep 2; done
$C restart ai-nginx >/dev/null 2>&1; sleep 5
echo "arm=$1 base=$(sudo docker exec shadowfit-ai grep -c BaseHTTPMiddleware\) app/middleware/auth.py || true) slots=$(sudo docker exec shadowfit-ai grep -c 'slots=True' app/models/pose.py || true) health=$(sudo docker inspect -f '{{.State.Health.Status}}' shadowfit-ai)"
