#!/usr/bin/env bash
# 3단계 실험 — 백엔드 Pod 2개에서 «Pod 마다 따로 들고 있는 것» 이 실제로 갈라지는지 본다.
# Service(NodePort)를 거치면 어느 Pod 로 갈지 모르므로, Pod 마다 port-forward 를 따로 열어 «A 로 보내기 / B 로 보내기» 를 고른다.
#
#   bash infra/k8s-lab/stage3/experiments.sh
#
# 실험 계정은 매 실행 새로 만든다(<run>-*@lab.local). 비밀번호는 실행마다 무작위이고 출력하지 않는다.
# 실험 1 은 종목 1 의 «분석 지원» 을 껐다가 끝에 다시 켠다.
#
# ⚠️ Claude 선택(사용자 미확정, 2026-12-17): 경합 실험 5회, 로그인 실패 8회 — 결과가 갈리는지 보기에 충분한 최소 횟수로 골랐다(통계 실험 아님).
set -uo pipefail
NS=shadowfit
RUN="r$(date +%H%M%S)"
PW="Lab-$(head -c 9 /dev/urandom | base64 | tr -dc A-Za-z0-9)1!"
mapfile -t PODS < <(kubectl -n $NS get pods -l app=shadowfit-backend -o jsonpath='{range .items[*]}{.metadata.name}{"\n"}{end}')
[ "${#PODS[@]}" -ge 2 ] || { echo "백엔드 Pod 가 2개 이상이어야 한다 (지금 ${#PODS[@]})"; exit 1; }
A=http://127.0.0.1:18081; B=http://127.0.0.1:18082
kubectl -n $NS port-forward "pod/${PODS[0]}" 18081:8080 >/dev/null 2>&1 & PF1=$!
kubectl -n $NS port-forward "pod/${PODS[1]}" 18082:8080 >/dev/null 2>&1 & PF2=$!
trap 'kill $PF1 $PF2 2>/dev/null' EXIT
sleep 3
echo "Pod A = ${PODS[0]}   Pod B = ${PODS[1]}"

sql() { kubectl -n $NS exec shadowfit-mysql-0 -- sh -c "mysql -uroot -p\"\$MYSQL_ROOT_PASSWORD\" -N shadowfit -e \"$1\"" 2>/dev/null; }
token() { curl -s -H 'Content-Type: application/json' -d "{\"email\":\"$1\",\"password\":\"$PW\"}" $A/member/login \
          | python -c "import sys,json;print(json.load(sys.stdin).get('accessToken',''))"; }
mkuser() {   # mkuser <이름> → 가입·온보딩, 토큰 출력
  local e="$RUN-$1@lab.local"
  curl -s -o /dev/null -H 'Content-Type: application/json' \
    -d "{\"username\":\"$RUN$1\",\"email\":\"$e\",\"password\":\"$PW\",\"sex\":\"MALE\",\"birthDate\":\"2000-01-01\",\"role\":\"USER\"}" $A/member/signup
  local t; t=$(token "$e")
  curl -s -o /dev/null -X PATCH -H "Authorization: Bearer $t" -H 'Content-Type: application/json' \
    -d '{"preferredUrl":"https://www.youtube.com/watch?v=k8slab"}' $A/member/onboarding/$e
  echo "$t"
}
start() {    # start <base> <token> → "HTTP코드 syncGoodThreshold"
  curl -s -w ' %{http_code}' -H "Authorization: Bearer $2" -H 'Content-Type: application/json' -d '{"exerciseId":1}' "$1/exercises/sessions" \
    | python -c "import sys,json
raw=sys.stdin.read(); body,code=raw.rsplit(' ',1)
try: g=json.loads(body).get('syncGoodThreshold')
except Exception: g='-'
print(code, g)"
}

echo; echo "== 실험 1: Caffeine 캐시가 Pod 마다 갈라지나 — 관리자가 종목 1 «분석 지원» 을 끄면"
# 임계값은 세션 시작 때 DB 에서 다시 읽혀 안 갈라진다(첫 시도에서 확인). 캐시 값을 그대로 쓰는 건 «분석 지원» 판정이다
# (SessionService.createSession → findByIdCached → getAnalysisSupported, 꺼져 있으면 세션 시작을 막는다).
ADMIN=$(mkuser admin); sql "UPDATE users SET role='ADMIN' WHERE email='$RUN-admin@lab.local'"; ADMIN=$(token "$RUN-admin@lab.local")
echo "  데우기         A: $(start $A "$(mkuser c1)" | cut -d' ' -f1)   B: $(start $B "$(mkuser c2)" | cut -d' ' -f1)"
code=$(curl -s -o /dev/null -w '%{http_code}' -X PATCH -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json' \
       -d '{"supported":false}' $A/admin/exercises/1/analysis-support)
echo "  A 로 분석 지원 끄기 → $code   (DB analysis_supported: $(sql 'SELECT analysis_supported FROM exercises WHERE id=1' | tr -d '\r'))"
echo "  끈 뒤          A: $(start $A "$(mkuser c3)" | cut -d' ' -f1)   B: $(start $B "$(mkuser c4)" | cut -d' ' -f1)   ← 꺼졌으면 막혀야(4xx) 한다. 202 면 옛 캐시 값"
curl -s -o /dev/null -X PATCH -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json' -d '{"supported":true}' $A/admin/exercises/1/analysis-support
echo "  (다시 켬 — B 의 옛 값도 «켜짐» 이라 어긋남이 사라진다)"

echo; echo "== 실험 2: 같은 회원이 두 Pod 에 동시에 세션 시작 (회원 행 잠금이 Pod 를 넘어 지키나)"
for i in 1 2 3 4 5; do
  t=$(mkuser race$i)
  start $A "$t" > /tmp/k8slab-a.$$ & J1=$!; start $B "$t" > /tmp/k8slab-b.$$ & J2=$!; wait $J1 $J2   # 맨 wait 는 port-forward 까지 기다려 멈춘다
  echo "  $i회: A $(cut -d' ' -f1 /tmp/k8slab-a.$$)  B $(cut -d' ' -f1 /tmp/k8slab-b.$$)   만들어진 세션 행: $(sql "SELECT COUNT(*) FROM exercise_sessions s JOIN users m ON m.id=s.member_id WHERE m.email='$RUN-race$i@lab.local'" | tr -d '\r')"
done
echo "  (비교) 같은 Pod A 에 동시에 두 번:"
for i in 1 2 3 4 5; do
  t=$(mkuser same$i)
  start $A "$t" > /tmp/k8slab-a.$$ & J1=$!; start $A "$t" > /tmp/k8slab-b.$$ & J2=$!; wait $J1 $J2
  echo "  $i회: A $(cut -d' ' -f1 /tmp/k8slab-a.$$)  A $(cut -d' ' -f1 /tmp/k8slab-b.$$)   만들어진 세션 행: $(sql "SELECT COUNT(*) FROM exercise_sessions s JOIN users m ON m.id=s.member_id WHERE m.email='$RUN-same$i@lab.local'" | tr -d '\r')"
done
rm -f /tmp/k8slab-a.$$ /tmp/k8slab-b.$$

echo; echo "== 실험 3: 로그인 실패 제한(계정당 3회/60초)이 Pod 마다 따로 세지나"
mkuser lim1 >/dev/null; mkuser lim2 >/dev/null
bad() { curl -s -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' -d "{\"email\":\"$RUN-$2@lab.local\",\"password\":\"wrong-pass-1!\"}" "$1/member/login"; }
row=""; for i in 1 2 3 4 5 6 7 8; do row="$row $(bad $A lim1)"; done; echo "  A 로만 8회:     $row"
row=""; for i in 1 2 3 4; do row="$row $(bad $A lim2) $(bad $B lim2)"; done; echo "  A·B 번갈아 8회: $row"

echo; echo "== 실험 4: 스케줄 작업 잠금(ShedLock) — 누가 잡고 있나"
sql "SELECT name, locked_by, locked_at, lock_until FROM shedlock ORDER BY locked_at DESC" | sed 's/^/  /'
