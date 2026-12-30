#!/usr/bin/env bash
# 분산 추적 실험 — 세션 시작 요청 하나가 백엔드·DB·AI 를 거치며 어디서 시간을 쓰는지 Jaeger 에서 꺼내 나무 모양으로 찍는다.
#
#   bash infra/k8s-lab/tracing/trace-demo.sh
#
# 계정은 매 실행 새로 만든다(<run>-*@lab.local). 비밀번호는 무작위이고 출력하지 않는다.
set -uo pipefail
NS=shadowfit
RUN="t$(date +%H%M%S)"
PW="Lab-$(head -c 9 /dev/urandom | base64 | tr -dc A-Za-z0-9)1!"
API=http://127.0.0.1:30080
J=http://127.0.0.1:26686   # 16686 이 아닌 이유: 이 PC 에서 16686 은 다른 프로세스가 404 를 돌려줬다
kubectl -n observability port-forward svc/jaeger 26686:16686 >/dev/null 2>&1 & PF=$!
trap 'kill $PF 2>/dev/null' EXIT
sleep 3

E="$RUN-u@lab.local"
curl -s -o /dev/null -H 'Content-Type: application/json' \
  -d "{\"username\":\"${RUN}u\",\"email\":\"$E\",\"password\":\"$PW\",\"sex\":\"MALE\",\"birthDate\":\"2000-01-01\",\"role\":\"USER\"}" $API/member/signup
TOKEN=$(curl -s -H 'Content-Type: application/json' -d "{\"email\":\"$E\",\"password\":\"$PW\"}" $API/member/login \
        | python -c "import sys,json;print(json.load(sys.stdin).get('accessToken',''))")
curl -s -o /dev/null -X PATCH -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"preferredUrl":"https://www.youtube.com/watch?v=k8slab"}' $API/member/onboarding/$E

RID="trace-$RUN"
T0=$(date -u +%Y-%m-%dT%H:%M:%SZ)
echo "== 세션 시작 (X-Request-Id: $RID)"
curl -s -o /dev/null -w '  HTTP %{http_code}, 클라이언트가 본 시간 %{time_total}s\n' -H "X-Request-Id: $RID" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"exerciseId":1}' $API/exercises/sessions
sleep 8   # 에이전트가 스팬을 묶어 보내는 주기(기본 5초)를 기다린다

T1=$(date -u +%Y-%m-%dT%H:%M:%SZ)
curl -s -G "$J/api/v3/traces" --data-urlencode "query.service_name=shadowfit-backend" \
  --data-urlencode "query.operation_name=POST /exercises/sessions" \
  --data-urlencode "query.start_time_min=$T0" --data-urlencode "query.start_time_max=$T1" \
  | python "$(dirname "$0")/trace_tree.py"
