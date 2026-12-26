#!/usr/bin/env bash
# C4 노드 한 대를 비우면 진행 중인 운동은 어떻게 되나 (이슈 1212) — 시험용 EC2(t3.large) 한 대의 kind 노드 4개에서 root 로. rig.sh setup | rig.sh <팔> <판>
#   none      안 비움 — 대조군(AI Pod 둘이 한 노드)
#   together  AI Pod 둘이 한 노드에 있을 때 그 노드를 비움, 제한 없음
#   pdb       together 와 같고 «한 번에 하나만 내려간다» 제한(PodDisruptionBudget maxUnavailable 1)
#   spread    AI Pod 이 노드에 하나씩일 때 한 노드를 비움, 제한 없음
#   dns5      together 와 같고 nginx 가 AI 주소를 기억하는 시간만 30초 → 5초 (끊긴 시간의 원인 확인용, 3판)
# 매니페스트는 infra/k8s-lab/stage2 를 쓰고 노드 고정·운영 프로파일·MySQL 8.4.13 만 바꾼다.
# Claude 선택(사용자 미확정): 운동 12건, 정상 25초·비운 뒤 90초 관찰, 5판, t3.large(노드 4개를 4GB 에 못 올린다).
set -euo pipefail; HERE=$(cd "$(dirname "$0")" && pwd); W=/root/c4; OUT=$W/out; R=/root/init; K8=$R/infra/k8s-lab; mkdir -p $OUT; export HOME=/root
k(){ kubectl -n shadowfit "$@"; }
sql(){ k exec -i shadowfit-mysql-0 -- sh -c 'exec mysql -h127.0.0.1 -uroot -p"$MYSQL_ROOT_PASSWORD" -N shadowfit' 2> >(grep -v 'Using a password' >&2); }
if [ $1 = setup ]; then
  kind create cluster --config $HERE/kind.yaml --image kindest/node:v1.35.0 --wait 180s
  docker tag a1-backend:rig shadowfit-lab/backend:stage2; docker tag a2-ai:rig shadowfit-lab/ai:dev
  kind load docker-image --name lab-c4 --nodes lab-c4-worker shadowfit-lab/backend:stage2; kind load docker-image --name lab-c4 --nodes lab-c4-worker2,lab-c4-worker3 shadowfit-lab/ai:dev
  kubectl apply -f $K8/stage1/00-namespace.yaml
  k create secret generic shadowfit-db --from-literal=username=shadowfit --from-literal=password=rigonly --from-literal=root-password=rigonly
  k create secret generic shadowfit-internal --from-literal=token=rig-only-token --from-literal=jwt-secret="$(cat /root/a1/jwt)"
  python3 - $K8 <<'P' | kubectl apply -f -
import re, sys
from pathlib import Path
k = Path(sys.argv[1]); pin = lambda t, n: re.sub(r"\n    spec:\n      containers:", f"\n    spec:\n      nodeSelector: {{ lab: {n} }}\n      containers:", t)
sql = (k / "stage1/20-mysql.yaml").read_text(encoding="utf-8").replace("mysql:8.0.46", "mysql:8.4.13").replace("buffer-pool-size=512M", "buffer-pool-size=256M").replace("            - --skip-character-set-client-handshake\n", "")
be = (k / "stage2/40-backend.yaml").read_text(encoding="utf-8").replace("SPRING_PROFILES_ACTIVE, value: dev }", 'SPRING_PROFILES_ACTIVE, value: prod }\n            - { name: DB_NAME, value: shadowfit }\n            - { name: CORS_ALLOWED_ORIGINS, value: "http://localhost" }\n            - { name: AUTH_RATE_LIMIT_ENABLED, value: "false" }')
assert "8.4.13" in sql and "skip-character" not in sql  # 8.4 에서 없어진 옵션이라 그대로 두면 기동하지 못한다
assert "AUTH_RATE_LIMIT" in be
out = [pin(sql, "core"), pin(be, "core"), pin((k / "stage2/35-ai-nginx.yaml").read_text(encoding="utf-8"), "core"), pin((k / "stage2/30-ai.yaml").read_text(encoding="utf-8"), "ai")]
assert all("nodeSelector" in x for x in out); print("\n---\n".join(out))
P
  k rollout status statefulset/shadowfit-mysql --timeout=400s; k rollout status statefulset/shadowfit-ai --timeout=300s; k rollout status deployment/shadowfit-ai-nginx --timeout=200s; k rollout status deployment/shadowfit-backend --timeout=600s
  { git -C $R rev-parse HEAD; kubectl version; kubectl get nodes -o wide; k get pods -o wide; free -m | sed -n 2p; } > $OUT/manifest.txt; exit; fi
arm=$1; D=$OUT/$arm-$2; mkdir $D; w1=lab-c4-worker2 w2=lab-c4-worker3; [ $(( $2 % 2 )) = 0 ] && { w1=lab-c4-worker3 w2=lab-c4-worker2; }
ready(){ k rollout status statefulset/shadowfit-ai --timeout=240s >/dev/null; k wait --for=condition=Ready pod/shadowfit-ai-0 pod/shadowfit-ai-1 --timeout=240s >/dev/null; }
k delete pdb shadowfit-ai --ignore-not-found >/dev/null; kubectl uncordon $w1 $w2 >/dev/null; kubectl cordon $w2 >/dev/null; k delete pod shadowfit-ai-0 shadowfit-ai-1 >/dev/null; sleep 2; ready
if [ $arm = spread ]; then kubectl uncordon $w2 >/dev/null; kubectl cordon $w1 >/dev/null; k delete pod shadowfit-ai-1 >/dev/null; sleep 2; ready; fi
kubectl uncordon $w1 $w2 >/dev/null; [ $arm = pdb ] && k apply -f $HERE/pdb.yaml >/dev/null
v=30s; [ $arm = dns5 ] && v=5s
k get configmap shadowfit-ai-nginx -o yaml | sed -E "s/valid=[0-9]+s/valid=$v/" | k replace -f - >/dev/null; k rollout restart deployment/shadowfit-ai-nginx >/dev/null; k rollout status deployment/shadowfit-ai-nginx --timeout=120s >/dev/null
k exec deploy/shadowfit-ai-nginx -- grep valid= /etc/nginx/conf.d/default.conf > $D/resolver.txt
k get pods -o wide > $D/pods-before.txt; sleep 35   # DNS 캐시(30초)가 옛 주소를 잊을 때까지 — 앞 판의 자리 옮김이 이번 판에 섞이지 않게
date +%s.%N > $D/start.txt
( while :; do echo "$(date +%s.%3N) $(k get pods -l app=shadowfit-ai -o jsonpath='{range .items[*]}{.metadata.name}|{.metadata.uid}|{.spec.nodeName}|{.metadata.deletionTimestamp}|{.status.conditions[?(@.type=="Ready")].status} {end}')"; sleep 0.5; done > $D/pods.log 2>/dev/null ) & P1=$!
( while :; do echo "SELECT UNIX_TIMESTAMP(NOW(3)), session_id, COUNT(DISTINCT rep_number) FROM pose_data GROUP BY session_id" | sql; sleep 1; done > $D/saved.tsv 2>/dev/null ) & P2=$!
trap 'kill $P1 $P2 2>/dev/null || true' EXIT
python3 $HERE/app.py $D $arm $2 $w1
kill $P1 $P2 2>/dev/null || true
echo "SELECT s.id, s.status, s.total_reps, s.completed_without_ai, COUNT(DISTINCT p.rep_number) FROM exercise_sessions s LEFT JOIN pose_data p ON p.session_id=s.id GROUP BY s.id" | sql > $D/sessions.tsv
s=$(cut -d. -f1 $D/start.txt); a=$(( $(date +%s) - s + 5 ))s
k logs deploy/shadowfit-ai-nginx --since=$a | gzip > $D/nginx.log.gz; k logs deploy/shadowfit-backend --since=$a | gzip > $D/backend.log.gz; for i in 0 1; do k logs shadowfit-ai-$i --since=$a | gzip > $D/ai-$i.log.gz; done
k get pods -o wide > $D/pods-after.txt; k get events --sort-by=.lastTimestamp | tail -40 > $D/events.txt; touch $D/DONE; echo "판 끝 $arm-$2"
