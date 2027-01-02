#!/bin/bash
# EC2 안에서 한 판을 끝까지 돌린다(#1548). launch_aws.sh 가 값을 채우고 rig 파일을 뒤에 붙인다.
# 끝나면 결과를 S3 에 올리고 스스로 꺼진다(= 삭제). 어디서 멈춰도 상한 시간이 지나면 꺼진다.
shutdown -h +__CAP_MIN__
set -x
exec > /var/log/year.log 2>&1
DEST=__DEST__
export HOME=/root AWS_DEFAULT_REGION=ap-northeast-2
W=/opt/init; R=$W/loadtest/year-in-a-day; OUTD=/opt/out; mkdir -p $OUTD
put() { cp /var/log/year.log $OUTD/server.log; aws s3 cp --recursive --only-show-errors $OUTD "$DEST/"; }
finish() {
  trap - ERR; set +e
  cd $R && docker compose -p year logs --no-log-prefix --no-color backend 2>/dev/null | grep -vE 'DEBUG|Hibernate:' | gzip > $OUTD/backend.log.gz
  docker compose -p year exec -T mysql sh -c 'mysqldump -uroot -pyear-local-only -h127.0.0.1 --single-transaction shadowfit' 2>/dev/null | gzip > $OUTD/db.sql.gz
  echo "$1 $(date -u +%FT%TZ)" > $OUTD/STATUS
  # 올리기에 실패하면 끄지 않고 다시 해 본다. 그래도 안 되면 상한이 끈다.
  until put; do sleep 30; done
  shutdown -c; shutdown -h now
}
trap 'finish FAILED' ERR
set -eE
echo "BOOT $(date -u +%FT%TZ)" > $OUTD/STATUS; put
# 이 서버에서는 진짜 시각이 갑자기 바뀌면 안 된다. 켜진 직후 맞춘 뒤로는 천천히만 고친다(chrony 기본).
chronyc tracking > $OUTD/clock-before.txt || true
dnf -y -q install docker git tar xz
systemctl enable --now docker
mkdir -p /usr/libexec/docker/cli-plugins
curl -fsSL https://github.com/docker/compose/releases/download/v2.39.4/docker-compose-linux-x86_64 -o /usr/libexec/docker/cli-plugins/docker-compose
curl -fsSL https://github.com/docker/buildx/releases/download/v0.19.3/buildx-v0.19.3.linux-amd64 -o /usr/libexec/docker/cli-plugins/docker-buildx
chmod +x /usr/libexec/docker/cli-plugins/*
git init -q $W && cd $W && git fetch -q --depth 1 https://github.com/Shadowfit/init.git __SHA__ && git checkout -q FETCH_HEAD
mkdir -p $R && sed '1,/^__RIG__$/d' "$0" | base64 -d | tar xJf - -C $R
cd $R
( trap - ERR; docker build -q -t shadowfit-year-mysql -f mysql.Dockerfile ../../mysql ) & a=$!
( trap - ERR; docker build -q -t shadowfit-year-driver -f driver.Dockerfile . ) & b=$!
docker build -q -t shadowfit-year-backend-base -f ../../backend/Dockerfile ../..
wait $a; wait $b
docker build -q -t shadowfit-year-backend -f backend.Dockerfile .
export START='__FROM__ 05:15:00' OUT_DIR=$OUTD
docker compose -p year up -d
timeout 300 sh -c 'until curl -sf http://127.0.0.1:29090/actuator/health >/dev/null; do sleep 1; done'
echo "RUNNING $(date -u +%FT%TZ)" > $OUTD/STATUS
( trap - ERR; set +e; while sleep 30; do put; done ) & P=$!
docker compose -p year exec -T driver python /rig/driver.py __FROM__ __TO__ < /dev/null > $OUTD/driver.out 2>&1
kill $P; wait $P || true
chronyc tracking > $OUTD/clock-after.txt || true
trap - ERR
finish DONE
exit 0
__RIG__
