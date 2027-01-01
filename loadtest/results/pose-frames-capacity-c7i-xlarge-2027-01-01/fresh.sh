#!/bin/bash
# 대상: 볼륨까지 지우고 스택을 새로 띄운다
cd ~/app; C="sudo docker compose -f docker-compose.prod.yml -f docker-compose.measure.yml -f rl.yml"
$C down -v >/dev/null 2>&1
$C up -d --pull missing mysql shadowfit-backend shadowfit-ai ai-nginx > up.log 2>&1
for i in $(seq 90); do
  [ "$(sudo docker inspect -f '{{.State.Health.Status}}' shadowfit-ai 2>/dev/null)" = healthy ] && curl -sf -o /dev/null localhost:8000/health && [ "$(curl -s -o /dev/null -w '%{http_code}' localhost:8080/member/login)" = 401 ] && { echo STACK-UP; exit 0; }
  sleep 3
done
echo STACK-FAILED; exit 1
