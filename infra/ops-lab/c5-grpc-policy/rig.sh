#!/usr/bin/env bash
# C5 AI gRPC 를 백엔드만 부를 수 있게 하기 (이슈 1213) — 시험용 EC2(t3.large) 한 대에서 root 로. rig.sh setup | base <판> | mesh | switch <판> | flow <이름>
#   base    메시 없음(지금 운영처럼 내부 토큰만)          mesh  Linkerd 를 깔고 서비스 계정을 나눈다(정책은 아직 없음)
#   switch  정책 없음 20초 → 있음 40초 → 없음 20초. 그동안 세 종류의 Pod 가 계속 부른다
#   flow    지금 상태에서 배포 점검 스크립트(가입→운동→리포트)를 돌린다 — 진짜 백엔드가 AI 를 부르는 길
# 클러스터는 C4 의 것을 그대로 쓴다. Claude 선택(사용자 미확정): Linkerd edge-26.12.3(k8s-lab 4단계와 같은 판), 단계 길이, 5판.
set -euo pipefail; HERE=$(cd "$(dirname "$0")" && pwd); W=/root/c5; OUT=$W/out; R=/root/init; export HOME=/root; mkdir -p $OUT; LV=edge-26.12.3
k(){ kubectl -n shadowfit "$@"; }
up(){ k rollout status statefulset/shadowfit-ai --timeout=240s; k rollout status deployment/shadowfit-ai-nginx --timeout=120s; k rollout status statefulset/shadowfit-mysql --timeout=240s; k rollout status deployment/shadowfit-backend --timeout=600s; } >/dev/null
callers(){ k delete pod caller-backend caller-other caller-nomesh --ignore-not-found --grace-period=1 >/dev/null; k apply -f $HERE/callers.yaml >/dev/null; k wait --for=condition=Ready pod/caller-backend pod/caller-other pod/caller-nomesh --timeout=120s >/dev/null; for c in backend other nomesh; do k exec -i caller-$c -c c -- sh -c 'cat > /tmp/call.py' < $HERE/call.py; done; }
loops(){ local D=$1 s=$2 c; for c in backend other nomesh; do k exec caller-$c -c c -- python /tmp/call.py loop $s > $D/$c.tsv & done; }
lat(){ k exec caller-backend -c c -- python /tmp/call.py lat 1000 > $1; }
ev(){ echo -e "$(date +%s.%3N)\t$1" >> $D/events.tsv; }
case $1 in
setup) bash $HERE/../c4-node-drain/rig.sh setup; for a in shadowfit-backend shadowfit-ai shadowfit-ai-nginx other; do k create serviceaccount $a; done
  k set serviceaccount deployment/shadowfit-backend shadowfit-backend; k set serviceaccount statefulset/shadowfit-ai shadowfit-ai; k set serviceaccount deployment/shadowfit-ai-nginx shadowfit-ai-nginx; sleep 3; up; callers; cp /root/c4/out/manifest.txt $OUT/;;
base) D=$OUT/base-$2; mkdir $D; ev off; loops $D 20; wait; lat $D/lat.txt; touch $D/DONE; echo "판 끝 base-$2";;
mesh) cd /usr/local/bin; curl -fsSLo linkerd https://github.com/linkerd/linkerd2/releases/download/$LV/linkerd2-cli-$LV-linux-amd64; want=0a391e35f71e55a0138334c95465a90ee7aa9ae3afa694d86ca7819030d8f7e1;  # GitHub 릴리스 기록의 해시
   [ "$(sha256sum linkerd | cut -d' ' -f1)" = "$want" ] || { echo "linkerd 해시가 다르다"; exit 1; }; chmod +x linkerd; cd - >/dev/null
  kubectl apply --server-side -f https://github.com/kubernetes-sigs/gateway-api/releases/download/v1.6.3/standard-install.yaml >/dev/null; linkerd install --crds | kubectl apply -f - >/dev/null; linkerd install | kubectl apply -f - >/dev/null; linkerd check --wait 5m | tail -3
  kubectl apply -f $R/infra/k8s-lab/stage4/00-namespace.yaml; k rollout restart statefulset/shadowfit-mysql; k rollout status statefulset/shadowfit-mysql --timeout=240s >/dev/null; k rollout restart statefulset/shadowfit-ai deployment/shadowfit-ai-nginx deployment/shadowfit-backend; sleep 3; up; callers; { linkerd version; k get pods -o wide; free -m | sed -n 2p; } >> $OUT/manifest.txt;;
switch) D=$OUT/switch-$2; mkdir $D; k delete -f $HERE/policy.yaml --ignore-not-found >/dev/null; sleep 5; [ $(( $2 % 2 )) = 1 ] && lat $D/lat-off.txt; loops $D 85; sleep 22; ev on; k apply -f $HERE/policy.yaml >/dev/null; ev on-applied; sleep 40; ev off; k delete -f $HERE/policy.yaml >/dev/null; ev off-applied; wait
  k apply -f $HERE/policy.yaml >/dev/null; sleep 5; lat $D/lat-on.txt; k delete -f $HERE/policy.yaml >/dev/null; sleep 5; [ $(( $2 % 2 )) = 1 ] || lat $D/lat-off.txt
  for i in 0 1; do k logs shadowfit-ai-$i -c linkerd-proxy --since=150s | grep -iE "denied|unauthor" | tail -20 > $D/proxy-$i.log || true; done; touch $D/DONE; echo "판 끝 switch-$2";;
policy) if [ $2 = on ]; then k apply -f $HERE/policy.yaml; elif [ $2 = wrong ]; then sed 's/name: shadowfit-backend }/name: shadowfit-backend-old }/' $HERE/policy.yaml | k apply -f -; else k delete -f $HERE/policy.yaml --ignore-not-found; fi >/dev/null; sleep 5;;
flow) D=$OUT/flow-$2; mkdir $D; python3 $R/infra/host/smoke/smoke_user_flow.py --spring http://127.0.0.1:30080 --ai http://127.0.0.1:30000 > $D/flow.txt 2>&1 && r=통과 || r=실패; echo $r > $D/result.txt
  k logs deploy/shadowfit-backend -c backend --since=80s | grep -E "WARN|ERROR" | cut -c1-400 | tail -30 > $D/backend.log || true; touch $D/DONE; echo "판 끝 flow-$2 $r";;
esac
