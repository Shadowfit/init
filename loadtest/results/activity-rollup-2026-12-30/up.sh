#!/usr/bin/env bash
# 가짜 데이터용 MySQL. 데이터는 메모리(tmpfs)에만 둔다 — 디스크를 쓰지 않고, 지우면 남지 않는다.
export MSYS_NO_PATHCONV=1
docker run -d --name lab-mysql --tmpfs /var/lib/mysql:size=2500m --memory 4g -e MYSQL_ROOT_PASSWORD=root -p 127.0.0.1:13307:3306 mysql:8.4.13 \
  --innodb-buffer-pool-size=768M --binlog-row-metadata=FULL --innodb-flush-log-at-trx-commit=1 --sync-binlog=1 --max-binlog-size=100M "$@"
