#!/bin/bash
# 서버에서 실행 — E31 속도·메모리, 이어서 E30 속도. 두 폴더가 나란히 있어야 한다.
set -uo pipefail
cd "$(dirname "$0")"; E30=../activity-rollup-2026-12-30
python3 -m venv ~/v && ~/v/bin/pip -q install pymysql==1.2.4 mysql-replication==1.0.17
up() { docker rm -f lab-mysql >/dev/null 2>&1; bash $E30/up.sh "$@" >/dev/null; until docker exec lab-mysql mysql -h127.0.0.1 -uroot -proot -e 'select 1' >/dev/null 2>&1; do sleep 2; done; }
{ echo "$(nproc) vCPU · $(uname -r) · $(~/v/bin/python -V)"; up; for r in 1 20 100; do ~/v/bin/python -W ignore bench.py speed $r; done; ~/v/bin/python -W ignore bench.py memory; echo 끝; } > raw-ec2.txt 2>&1
{ up --skip-log-bin; for n in 500 5000 50000; do ~/v/bin/python -W ignore $E30/bench.py speed $n; done; echo 끝; } > $E30/raw-ec2.txt 2>&1
