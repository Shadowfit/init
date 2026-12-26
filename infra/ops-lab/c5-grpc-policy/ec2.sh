#!/usr/bin/env bash
# 시험용 EC2 한 대에서 root 로. 끝나면 /root/c5/ALLDONE, 실패하면 FAILED
L=$(cd "$(dirname "$0")" && pwd); mkdir -p /root/c5/out /root/c4/out; r(){ bash $L/rig.sh "$@" || { echo "실패 $*"; touch /root/c5/FAILED; }; }
cd /usr/local/bin; curl -fsSLo kind https://kind.sigs.k8s.io/dl/v0.31.0/kind-linux-amd64; curl -fsSLo kubectl https://dl.k8s.io/release/v1.35.0/bin/linux/amd64/kubectl
echo "eb244cbafcc157dff60cf68693c14c9a75c4e6e6fedaf9cd71c58117cb93e3fa  kind
a2e984a18a0c063279d692533031c1eff93a262afcc0afdc517375432d060989  kubectl" | sha256sum -c || { touch /root/c5/FAILED /root/c5/ALLDONE; exit 1; }
chmod +x kind kubectl; cd /root/init
bash infra/ops-lab/a1-disk-full/rig.sh setup && docker build -q -t a2-ai:rig -f ai-server/Dockerfile . && bash $L/rig.sh setup || { touch /root/c5/FAILED /root/c5/ALLDONE; exit 1; }
[ -n "${SKIP_BASE:-}" ] || for i in 1 2 3; do r base $i; r flow nomesh-$i; done   # 메시를 깔기 전 기준
bash $L/rig.sh mesh || { touch /root/c5/FAILED /root/c5/ALLDONE; exit 1; }
for i in 1 2 3 4 5; do r switch $i; done
for i in 1 2 3; do r policy off; r flow mesh-off-$i; r policy on; r flow mesh-on-$i; done
r policy wrong; r flow mesh-wrong-1; r policy on; sleep 30; r flow mesh-fixed-1; touch /root/c5/ALLDONE
