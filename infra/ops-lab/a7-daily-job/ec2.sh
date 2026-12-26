#!/usr/bin/env bash
# A7 을 시험용 EC2 한 대에서 root 로 돌린다. 한 번에 한 판만 돌린다(t3.medium 4GB 에 백엔드 1GB·MySQL 1GB).
#   ec2.sh <팔:판>...     /root/a7img(Dockerfile·app.jar)와 이 폴더가 올라와 있어야 한다. 결과는 /root/a7out
set -uo pipefail
O=/root/a7out; R="python3 $(cd "$(dirname "$0")" && pwd)/rig.py"; mkdir -p $O
{ docker build -q -t a7-backend:rig /root/a7img && docker pull -q mysql:8.4.13 && $R $O base; } || { echo 준비실패; touch $O/FAILED; exit 1; }
{ sha256sum /root/a7img/app.jar; sha256sum "$(dirname "$0")/rig.py"; uname -r; nproc; free -m | sed -n 2p; } > $O/manifest-$(hostname).txt
for x in "$@"; do a=${x%:*} k=${x#*:}
  $R $O run $a $k 0 || { mv $O/$a-$k $O/$a-$k.bad; echo "다시: $a-$k"; $R $O run $a $k 0; }; done
touch $O/ALLDONE
