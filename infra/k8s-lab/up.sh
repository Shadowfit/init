#!/usr/bin/env bash
# ShadowFit 학습용 kind 클러스터를 만들고 1단계 매니페스트를 올린다. 여러 번 돌려도 된다(있는 것은 건너뛴다).
#
#   bash infra/k8s-lab/up.sh            # 클러스터 + 이미지 적재 + 1단계 배포
#   kind delete cluster --name shadowfit-lab   # 전부 지우기(PVC 데이터 포함)
#
# 이미지는 미리 만들어 둔다(README «이미지»). 레지스트리에 올리지 않고 `kind load` 로 노드에 직접 넣는다 —
# 그래서 매니페스트가 imagePullPolicy: Never 다.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
KIND=${KIND:-kind}
CLUSTER=shadowfit-lab
NS=shadowfit
# 직접 만든 이미지 — 호스트에서 노드로 넣는다.
LOCAL_IMAGES=(shadowfit-lab/backend:dev shadowfit-lab/ai:dev)
# 공개 이미지 — 노드가 직접 받는다. `kind load` 로 넣으면 Docker Desktop(containerd 이미지 저장소, 여러 플랫폼 이미지)에서
# "ctr: content digest ... not found" 로 실패했다(2026-12-17, nginx:1.27-alpine·mysql:8.0.46).
PUBLIC_IMAGES=(docker.io/library/mysql:8.0.46 docker.io/library/nginx:1.27-alpine)

if ! "$KIND" get clusters 2>/dev/null | grep -qx "$CLUSTER"; then
  "$KIND" create cluster --config "$HERE/kind-config.yaml" --wait 180s
fi
kubectl config use-context "kind-$CLUSTER" >/dev/null

NODE="$CLUSTER-control-plane"
for img in "${LOCAL_IMAGES[@]}"; do
  if docker exec "$NODE" crictl inspecti "docker.io/$img" >/dev/null 2>&1; then
    continue   # 이미 노드에 있다(호스트 쪽 이미지는 지워도 된다 — 디스크 절약)
  fi
  docker image inspect "$img" >/dev/null 2>&1 || { echo "🔴 이미지 없음: $img — README «이미지» 대로 먼저 만들 것"; exit 1; }
  # kind load 는 이미지를 tar 로 임시 폴더에 풀었다 넣는다(AI 는 2GB). TMPDIR 이 여유 있는 드라이브인지 볼 것.
  "$KIND" load docker-image --name "$CLUSTER" "$img"
done
for img in "${PUBLIC_IMAGES[@]}"; do
  docker exec "$NODE" crictl pull "$img" >/dev/null
done

kubectl apply -f "$HERE/stage1/00-namespace.yaml"

# 비밀값은 저장소에 두지 않는다. 처음 한 번 무작위로 만들고, 있으면 그대로 둔다(MySQL 데이터와 비밀번호가 어긋나지 않게).
rand() { head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 32; }
if ! kubectl -n "$NS" get secret shadowfit-db >/dev/null 2>&1; then
  kubectl -n "$NS" create secret generic shadowfit-db \
    --from-literal=username=shadowfit --from-literal=password="$(rand)" --from-literal=root-password="$(rand)"
fi
if ! kubectl -n "$NS" get secret shadowfit-internal >/dev/null 2>&1; then
  kubectl -n "$NS" create secret generic shadowfit-internal \
    --from-literal=token="$(rand)" --from-literal=jwt-secret="$(rand)$(rand)"
fi

kubectl apply -f "$HERE/stage1/"
echo "== 기다리는 중 (MySQL → AI → 백엔드, 첫 기동은 Flyway 때문에 몇 분 걸린다)"
kubectl -n "$NS" rollout status statefulset/shadowfit-mysql --timeout=300s
kubectl -n "$NS" rollout status deployment/shadowfit-ai --timeout=300s
kubectl -n "$NS" rollout status deployment/shadowfit-ai-nginx --timeout=120s
kubectl -n "$NS" rollout status deployment/shadowfit-backend --timeout=600s
kubectl -n "$NS" get pods -o wide
echo "백엔드: http://127.0.0.1:30080   AI(nginx): http://127.0.0.1:30000"
