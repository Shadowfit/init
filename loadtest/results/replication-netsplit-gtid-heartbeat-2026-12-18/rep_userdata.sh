#!/bin/bash
# 리플리카 박스(db2) — 리플리카를 띄우고 rig.sh 로 판을 돈 뒤, 결과를 S3 에 올리고 DONE 을 남긴 뒤 내려간다.
# rig.sh 는 공개 저장소가 아니라 launch.sh 가 gzip+base64 로 user-data 에 넣어 보낸다(로컬 자격 증명에 S3 쓰기 권한이 없다).
set -uo pipefail
RUN_ID=@@RUN_ID@@
CAP_MIN=@@CAP_MIN@@
PW=@@PW@@
DB1=@@DB1@@
TRIALS="@@TRIALS@@"
S3=s3://shadowfit-measure-055447613012/shadowfit/$RUN_ID
LOG=/root/round.log
exec > >(tee -a "$LOG") 2>&1
up() { aws s3 cp "$LOG" "$S3/db2.round.log" --only-show-errors || true; }
finish() {
  echo "== finish: $1 ($(date -Is))"
  [ -d /root/rig_out ] && aws s3 cp /root/rig_out "$S3/out/" --recursive --only-show-errors
  aws s3 cp - "$S3/DONE" <<< "$1 $(date -Is)"
  up; shutdown -h now
}
echo "== start $(date -Is) RUN_ID=$RUN_ID DB1=$DB1 CAP_MIN=$CAP_MIN"
( sleep $((CAP_MIN * 60)); echo "상한 ${CAP_MIN}분 도달 — 끈다"; finish CAP ) &
( while sleep 30; do up; [ -f /root/rig_out/samples.tsv ] && aws s3 cp /root/rig_out/ "$S3/live/" --recursive --only-show-errors; done ) &

dnf -y -q install docker iptables-nft python3 >/dev/null || finish PKG_FAIL
systemctl enable --now docker || finish DOCKER_FAIL
docker pull -q mysql:8.0 || finish PULL_FAIL
echo "@@RIG_B64@@" | base64 -d | gunzip > /root/rig.sh || finish NO_RIG
chmod +x /root/rig.sh

docker run -d --name mdb --network host -e MYSQL_ROOT_PASSWORD="$PW" -v mvol:/var/lib/mysql mysql:8.0 \
  --server-id=2 --log-bin=binlog --binlog-format=ROW --gtid-mode=ON --enforce-gtid-consistency=ON \
  --innodb-flush-log-at-trx-commit=1 --sync-binlog=1 --innodb-buffer-pool-size=1G --read-only=ON >/dev/null || finish RUN_FAIL

for _ in $(seq 1 240); do aws s3 ls "$S3/READY.db1" >/dev/null 2>&1 && break; sleep 5; done
aws s3 ls "$S3/READY.db1" >/dev/null 2>&1 || finish NO_DB1

{ echo "instance_type=$(curl -s -H "X-aws-ec2-metadata-token: $(curl -s -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 60')" http://169.254.169.254/latest/meta-data/instance-type)";
  nproc; free -m; uname -r; docker --version; } > /root/box.txt
aws s3 cp /root/box.txt "$S3/db2.box.txt" --only-show-errors
up

OUT=/root/rig_out DB1="$DB1" PW="$PW" TRIALS="$TRIALS" /root/rig.sh && finish OK || finish RIG_FAIL
