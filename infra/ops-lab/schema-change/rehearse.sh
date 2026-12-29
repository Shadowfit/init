#!/usr/bin/env bash
# 스키마 변경 절차(docs/28-schema-change-procedure.md) 연습 (#1384).
# 빈 MySQL 컨테이너에 마이그레이션을 적용하고 pose_data 에 행을 채운 뒤, 인덱스 추가를 «사전 확인 → 락 실패 →
# 실행 → 사후 확인 → 되돌리기» 순서로 해 본다. 만든 컨테이너는 끝나면 지운다. 로컬·CI 전용 — 운영에 돌리지 않는다.
#   bash infra/ops-lab/schema-change/rehearse.sh [행 수(백만 단위, 기본 1)]
set -euo pipefail
cd "$(dirname "$0")/../../.."
MILLIONS="${1:-1}"
C="schema-rehearsal-$$"
IMAGE="$(grep -oE 'image: mysql:\S+' docker-compose.yml | head -1 | awk '{print $2}')"
q() { docker exec -i "$C" mysql -h127.0.0.1 -uroot -plab shadowfit --batch --raw "$@" 2> >(grep -v 'Using a password' >&2); }
say() { printf '\n## %s\n' "$*"; }
trap 'docker rm -f -v "$C" >/dev/null 2>&1 || true' EXIT

docker run -d --name "$C" -e MYSQL_ROOT_PASSWORD=lab -e MYSQL_DATABASE=shadowfit "$IMAGE" \
  --character-set-server=utf8mb4 --innodb-buffer-pool-size=256M >/dev/null
for _ in $(seq 120); do docker exec "$C" mysqladmin ping -h127.0.0.1 -uroot -plab >/dev/null 2>&1 && break; sleep 1; done
for f in $(ls backend/src/main/resources/db/migration/V*.sql | sort -V); do q < "$f" >/dev/null; done

say "행 채우기 (${MILLIONS}백만)"
q <<SQL
SET SESSION cte_max_recursion_depth = 1000001;
CREATE TABLE seq (n INT PRIMARY KEY);
INSERT INTO seq WITH RECURSIVE s(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM s WHERE n < 999999) SELECT n FROM s;
SQL
for m in $(seq 0 $((MILLIONS - 1))); do
  q <<SQL
INSERT INTO pose_data (session_id, rep_number, timestamp_sec, joint_coordinates, sync_rate, smoothed_knee_angle, created_at)
SELECT $m * 10000 + n DIV 100, n MOD 100 DIV 10 + 1, n MOD 100, JSON_OBJECT('pad', REPEAT('x', 800)), 80, 90,
       TIMESTAMP('2026-01-01 00:00:00') + INTERVAL (n MOD 150) DAY
  FROM seq;
SQL
done
q -e "ANALYZE TABLE pose_data; DROP TABLE seq" >/dev/null

say "1. 사전 확인"
q -e "SELECT table_rows, ROUND((data_length+index_length)/1024/1024) AS mib FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='pose_data'"
q -e "SELECT trx_mysql_thread_id, TIMESTAMPDIFF(SECOND, trx_started, NOW()) AS sec FROM information_schema.innodb_trx WHERE trx_started < NOW() - INTERVAL 60 SECOND"
docker exec "$C" df -h /var/lib/mysql | tail -1
q -e "SHOW CREATE TABLE pose_data\G" | sed 's/AUTO_INCREMENT=[0-9]*//' > before.txt
q -e "EXPLAIN SELECT COUNT(*) FROM pose_data WHERE rep_number = 3"

ALTER="ALTER TABLE pose_data ADD INDEX ix_rehearsal_rep (rep_number), ALGORITHM=INPLACE, LOCK=NONE"

say "2. 긴 트랜잭션이 있으면 5초 만에 포기하는가"
docker exec -d "$C" mysql -uroot -plab shadowfit -e "BEGIN; SELECT id FROM pose_data LIMIT 1; SELECT SLEEP(20); COMMIT"
sleep 3
start=$(date +%s)
if q -e "SET SESSION lock_wait_timeout = 5; $ALTER" 2>lock.txt; then echo "❌ 실패해야 하는데 성공"; exit 1; fi
echo "포기까지 $(( $(date +%s) - start ))초: $(grep -o 'ERROR 1205.*' lock.txt)"
test "$(q -N -e "SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND index_name='ix_rehearsal_rep'")" = 0
echo "스키마 안 바뀜"
sleep 20

say "3. 쓰기를 넣으면서 실행"
( i=0; : > writes.txt
  while [ ! -f stop ]; do
    i=$((i + 1)); t0=$(date +%s%3N)
    if q -e "INSERT INTO pose_data (session_id, rep_number, timestamp_sec, joint_coordinates, created_at) VALUES (99999999, 1, $i, '{}', '2026-05-01')" >/dev/null 2>&1; then r=ok; else r=fail; fi
    echo "$r $(( $(date +%s%3N) - t0 ))" >> writes.txt
  done ) &
sleep 3
start=$(date +%s)
q -e "SET SESSION lock_wait_timeout = 5; $ALTER"
echo "DDL $(( $(date +%s) - start ))초"
sleep 3; touch stop; wait; rm stop
awk '{n++; if($1!="ok")f++; if($2>m)m=$2} END {printf "그동안 쓰기 %d건, 실패 %d건, 가장 느린 것 %dms (docker exec 시간 포함)\n", n, f+0, m}' writes.txt

say "4. 사후 확인"
q -e "SHOW INDEX FROM pose_data WHERE Key_name='ix_rehearsal_rep'" | cut -f2,3,5 | head -3
q -e "EXPLAIN SELECT COUNT(*) FROM pose_data WHERE rep_number = 3"

say "5. 되돌리기"
start=$(date +%s)
q -e "SET SESSION lock_wait_timeout = 5; ALTER TABLE pose_data DROP INDEX ix_rehearsal_rep, ALGORITHM=INPLACE, LOCK=NONE"
echo "DROP $(( $(date +%s) - start ))초"
q -e "SHOW CREATE TABLE pose_data\G" | sed 's/AUTO_INCREMENT=[0-9]*//' > after.txt
diff before.txt after.txt && echo "스키마가 실행 전과 같다"
rm -f before.txt after.txt lock.txt writes.txt
