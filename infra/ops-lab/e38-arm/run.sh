#!/usr/bin/env bash
# 운영 이미지가 이 서버 종류(x86/ARM)에서 빌드되고 뜨는가 (#1492).   run.sh
set -uo pipefail; cd "$(dirname "$0")/../../.."; HERE=infra/ops-lab/e38-arm; W=/tmp/e38; mkdir -p $W; chmod 777 $W; echo "ARCH $(uname -m) $(lscpu | grep 'Model name' | cut -d: -f2 | xargs)"
b() { local t=$SECONDS; if docker build -q -f "$1" -t "$2" . >$W/$3.log 2>&1; then echo "BUILD $3 성공 $((SECONDS-t))초 $(docker image inspect -f '{{.Size}}' $2 | awk '{printf "%.0fMB",$1/1e6}')"; else echo "BUILD $3 실패 $((SECONDS-t))초"; grep -iE "error" $W/$3.log | tail -5; return 1; fi; }
b backend/Dockerfile lab/backend backend; b admin-web/Dockerfile lab/admin admin; AI=0; b ai-server/Dockerfile lab/ai ai-지금 && AI=1
docker run --rm nginx:1.31.11-alpine@sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8 sh -c 'echo "NGINX $(uname -m) $(nginx -v 2>&1)"; ls /etc/nginx/modules/*acme* && nginx -t -g "load_module modules/ngx_http_acme_module.so;"' 2>&1 | tail -3
docker run -d --name labdb -e MYSQL_ALLOW_EMPTY_PASSWORD=1 mysql:8.4.13@sha256:40cbe63f35f4ebcf8261d4bf3eceabce8a7d0043fef38b36315206a0c91a60ea >/dev/null 2>&1; sleep 30; docker exec labdb mysql -h127.0.0.1 -N -e 'select concat("MYSQL ",version()," ",@@version_compile_machine)'; docker rm -f labdb >/dev/null
check() { # 이미지 이름표
  docker run --rm -v "$PWD/ai-server/tests:/app/tests:ro" -v "$PWD/$HERE:/lab:ro" -v "$PWD/ai-server/scripts:/app/scripts:ro" -v "$PWD/frontend/lib/motion/fixtures:/frontend/lib/motion/fixtures:ro" -v "$PWD/.git:/.git:ro" -v $W:/out -e INTERNAL_API_TOKEN=x -e PYTHONDONTWRITEBYTECODE=1 -w /app $1 sh -c "python -m tests.rep_accuracy --out /out/rep-$2.json > /out/rep-$2.txt 2>&1; r=\$?; echo 횟수시험-종료코드 \$r; PYTHONPATH=/app python /lab/landmarks.py scripts/demo_videos/demo_squat.mp4 /out/lm-$2.json 2>/dev/null && exit \$r"; local r=$?; tail -4 $W/rep-$2.txt; [ $r = 0 ] || { echo "ERROR: $2 판정 시험 실패 $r"; exit 1; }; }
[ $AI = 1 ] && check lab/ai "$(uname -m)-0.10.21"
# ARM 배포본이 있는 마지막 판으로 바꾸면 되는지 본다(운영 코드는 그대로다).
python3 - <<'P'
import json, re, urllib.request
h = [f["digests"]["sha256"] for f in json.load(urllib.request.urlopen("https://pypi.org/pypi/mediapipe/0.10.18/json"))["urls"]]; p = "ai-server/requirements.txt"; s = open(p).read()
new = "mediapipe==0.10.18 \\\n" + " \\\n".join(f"    --hash=sha256:{x}" for x in h) + "\n"; s, n = re.subn(r"(?m)^mediapipe==.*\n(?:    --hash=.*\n)+", lambda m: new, s); assert n == 1; open(p, "w").write(s)
P
[ $? = 0 ] || { echo "ERROR: 0.10.18 로 바꾸지 못했다"; exit 1; }
b ai-server/Dockerfile lab/ai18 ai-0.10.18 && check lab/ai18 "$(uname -m)-0.10.18"
echo "== 스택 전체(0.10.18)와 운동 60개"; bash infra/ops-lab/e52-worker-count/run.sh none 3 3 1 2>&1 | grep -E "^\||앱 요청|healthy|rror" | tail -8
echo "== 서울 EC2 리눅스 시간당 요금"; curl -s https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/current/ap-northeast-2/index.csv | grep -E '"(t3|t4g)\.(medium|large)"|"(c7i|c7g|c8g)\.(large|xlarge)"' | grep '"OnDemand"' | grep '"Linux"' | grep '"Shared"' | grep '"NA"' | grep '"Used"' | grep 'RunInstances"' | grep -oE '"[^"]*On Demand Linux[^"]*"' | sort -u
