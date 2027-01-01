#!/usr/bin/env bash
# D2 로그와 추적을 요청 ID 로 잇기 (이슈 1215) — 시험용 EC2(t3.large) 한 대의 kind 에서 root 로. rig.sh setup | run <off|on|link> <판> | usage <파일>
# 클러스터는 C4 의 것, 추적·중앙 로그는 infra/k8s-lab 의 것을 그대로 쓴다. 앱 코드는 고치지 않는다.
# Claude 선택(사용자 미확정): 데우기 120초·측정 120초, 찾기 9건, 조회 초당 20건, 추적은 전부 수집.
set -euo pipefail; HERE=$(cd "$(dirname "$0")" && pwd); W=/root/d2; OUT=$W/out; R=/root/init; K8=$R/infra/k8s-lab; export HOME=/root; mkdir -p $OUT; V=2.34.0
k(){ kubectl -n shadowfit "$@"; }; o(){ kubectl -n observability "$@"; }
# port-forward 는 연결이 한 번 깨지면 스스로 끝난다(본 측정 18판 중 6판의 찾기가 이것으로 멈췄다) → 끝나면 다시 띄운다
keep(){ while :; do o port-forward $1 $2 >/dev/null 2>&1 || true; sleep 0.5; done; }
forward(){ keep svc/jaeger 26686:16686 & p1=$!; keep svc/loki 13100:3100 & p2=$!; trap 'x=$(pgrep -P $p1; pgrep -P $p2) || true; kill $p1 $p2 $x 2>/dev/null || true' EXIT; }
case $1 in
setup) sysctl -qw fs.inotify.max_user_instances=1024 fs.inotify.max_user_watches=524288   # 노드 4개가 한 서버의 한도를 나눠 써 기본값 128 로는 로그 수집기가 못 뜬다
  mkdir -p $W/otel; curl -fsSLo $W/otel/opentelemetry-javaagent.jar https://github.com/open-telemetry/opentelemetry-java-instrumentation/releases/download/v$V/opentelemetry-javaagent.jar
  echo "da44154cea128257779c8a782b9651fd7c0c6aa177cd3810f9a867ac8509555d  $W/otel/opentelemetry-javaagent.jar" | sha256sum -c
  bash $HERE/../c4-node-drain/rig.sh setup; docker tag a1-backend:rig shadowfit-lab/backend:dev
  docker build -q -t shadowfit-lab/backend:otel -f $K8/tracing/backend-otel.Dockerfile $W/otel; docker build -q -t shadowfit-lab/ai:otel -f $K8/tracing/ai-otel.Dockerfile $K8/tracing
  kind load docker-image --name lab-c4 --nodes lab-c4-worker shadowfit-lab/backend:otel; kind load docker-image --name lab-c4 --nodes lab-c4-worker2,lab-c4-worker3 shadowfit-lab/ai:otel
  kubectl apply -f $K8/tracing/10-jaeger.yaml -f $K8/logging/10-loki.yaml -f $K8/logging/20-fluent-bit.yaml >/dev/null
  # 관측 도구가 측정 대상과 자원을 덜 다투게 다른 노드에 두고, 전부 수집하므로 Jaeger 한도를 올린다
  o patch deployment jaeger --type merge -p '{"spec":{"strategy":{"type":"Recreate","rollingUpdate":null},"template":{"spec":{"nodeSelector":{"lab":"ai"},"containers":[{"name":"jaeger","image":"jaegertracing/jaeger:2.23.0","ports":[{"containerPort":16686},{"containerPort":4318},{"containerPort":4317},{"containerPort":9411}],"resources":{"limits":{"memory":"1Gi"}}}]}}}}' >/dev/null
  sed 's/"shadowfit-ai", port/f"shadowfit-ai-{port - 8585}.shadowfit-ai", 8585/' $HERE/../a4-slow-ai/proxy.py > $W/proxy.py; grep -q 'port - 8585' $W/proxy.py
  k create configmap ai-slow --from-file=proxy.py=$W/proxy.py; k apply -f $HERE/slow.yaml >/dev/null; k rollout status deployment/ai-slow --timeout=120s >/dev/null
  o rollout status deployment/jaeger --timeout=300s; o rollout status daemonset/fluent-bit --timeout=300s; o get pods; cp /root/c4/out/manifest.txt $OUT/;;
usage) for p in deploy/shadowfit-backend shadowfit-ai-0 shadowfit-ai-1; do echo "$p $(date +%s.%3N) $(k exec $p -- sh -c 'awk "/^usage_usec/{print \$2}" /sys/fs/cgroup/cpu.stat; cat /sys/fs/cgroup/memory.current; awk "/^(anon|inactive_file) /{print \$2}" /sys/fs/cgroup/memory.stat' | paste -sd' ')"; done > $2;;
find) D=$OUT/$2; forward; sleep 3; python3 $HERE/find.py $D; touch $D/DONE; echo "찾기 끝 $2";;   # 찾기만 다시: 그 판의 추적이 아직 Jaeger 메모리에 있을 때만 된다
run) arm=$2; D=$OUT/$arm-$3; mkdir $D; k scale deployment/shadowfit-backend statefulset/shadowfit-ai --replicas=0 >/dev/null; k wait --for=delete pod -l 'app in (shadowfit-backend,shadowfit-ai)' --timeout=120s >/dev/null || true
  o rollout restart deployment/jaeger >/dev/null; o rollout status deployment/jaeger --timeout=120s >/dev/null; python3 $HERE/arms.py $K8 $arm > $D/manifests.yaml; k apply -f $D/manifests.yaml >/dev/null
  k rollout status statefulset/shadowfit-ai --timeout=300s >/dev/null; k rollout status deployment/shadowfit-backend --timeout=600s >/dev/null
  k logs deploy/shadowfit-backend | grep -oE 'Started ShadowfitApplication[^"]*|Started [A-Za-z]+ in [^"]*' | head -1 > $D/startup.txt || true
  forward; sleep 3
  n=9; [ $arm = off ] && n=0; python3 $HERE/load.py $D ${SEC:-120} ${CASES:-$n}
  k logs deploy/shadowfit-backend | gzip > $D/backend.log.gz; for i in 0 1; do k logs shadowfit-ai-$i | gzip > $D/ai-$i.log.gz; done; k get pods -o wide > $D/pods.txt; o get pods -o wide >> $D/pods.txt; free -m >> $D/pods.txt
  touch $D/DONE; echo "판 끝 $arm-$3 $(date +%T)";;
esac
