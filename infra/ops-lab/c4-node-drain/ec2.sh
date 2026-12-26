#!/usr/bin/env bash
# 시험용 EC2 한 대에서 root 로: ec2.sh <팔:판>...  끝나면 /root/c4/ALLDONE, 실패하면 FAILED
L=$(cd "$(dirname "$0")" && pwd); mkdir -p /root/c4/out; cd /root/init; cd /usr/local/bin
curl -fsSLo kind https://kind.sigs.k8s.io/dl/v0.31.0/kind-linux-amd64; curl -fsSLo kubectl https://dl.k8s.io/release/v1.35.0/bin/linux/amd64/kubectl
echo "eb244cbafcc157dff60cf68693c14c9a75c4e6e6fedaf9cd71c58117cb93e3fa  kind
a2e984a18a0c063279d692533031c1eff93a262afcc0afdc517375432d060989  kubectl" | sha256sum -c || { touch /root/c4/FAILED /root/c4/ALLDONE; exit 1; }
chmod +x kind kubectl; cd /root/init
bash infra/ops-lab/a1-disk-full/rig.sh setup && docker build -q -t a2-ai:rig -f ai-server/Dockerfile . && bash $L/rig.sh setup || { touch /root/c4/FAILED /root/c4/ALLDONE; exit 1; }
for x in "$@"; do bash $L/rig.sh "${x%:*}" "${x#*:}" || { echo "실패 $x"; touch /root/c4/FAILED; }; done; touch /root/c4/ALLDONE
