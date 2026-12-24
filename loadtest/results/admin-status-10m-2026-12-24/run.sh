#!/usr/bin/env bash
# #629 — 상태별 세션 집계(countGroupedByStatus)가 1,000만 행에서도 같은 계획·선형인가.
# 표 하나를 100만 → 250만 → 500만 → 1,000만 행으로 키우며(지우지 않는다) 단계마다 잰다.
# 버퍼풀 두 값: 256M(운영 t3.medium 값) · 1536M(인덱스가 다 들어가는 값), 단계 안에서 A B B A.
# 전용 컨테이너(es10m-db)만 만들고 지운다. KEEP=1 이면 끝나고 남긴다.
set -euo pipefail
export MSYS_NO_PATHCONV=1
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../../.." && pwd)"; RAW="$HERE/raw"; C=es10m-db
STAGES="${STAGES:-1000000 2500000 5000000 10000000}"; REPS="${REPS:-15}"
cleanup(){ [ "${KEEP:-0}" = 1 ] || docker rm -fv "$C" >/dev/null 2>&1 || true; }
trap cleanup EXIT
q(){ docker exec -i "$C" mysql -uroot -pprobe --default-character-set=utf8mb4 -N -B "${DB:-t}" 2> >(grep -v 'Using a password' >&2); }
docker run -d --name "$C" --memory 2300m --cpus 2 -e MYSQL_ROOT_PASSWORD=probe -e MYSQL_DATABASE=t -e TZ=Asia/Seoul mysql:8.4.13 \
  --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci --skip-log-bin \
  --innodb-buffer-pool-size=1536M --innodb-redo-log-capacity=1G --innodb-flush-log-at-trx-commit=2 >/dev/null
until docker exec "$C" mysql -h127.0.0.1 -uroot -pprobe -e 'select 1' t >/dev/null 2>&1; do sleep 2; done
# 실제 마이그레이션으로 스키마를 만든다 — 손으로 베낀 DDL 이 어긋나는 것을 막는다
for f in $(ls "$ROOT"/backend/src/main/resources/db/migration/V*.sql | sort -V); do q < "$f" >/dev/null || { echo "마이그레이션 실패: $f"; exit 1; }; done
echo "CREATE TABLE es LIKE exercise_sessions; CREATE TABLE seq(n INT PRIMARY KEY);
SET SESSION cte_max_recursion_depth=1000001; INSERT INTO seq WITH RECURSIVE r AS (SELECT 0 n UNION ALL SELECT n+1 FROM r WHERE n<499999) SELECT n FROM r;" | q
echo "SHOW CREATE TABLE es\G" | q > "$RAW/schema.txt"
# 회원 번호로 흩어져 들어가는 색인 셋은 적재만 느리게 하고 이 쿼리가 읽지 않는다. 적재 중에는 빼고,
# 마지막에 전부 되돌려 «모든 색인이 있을 때도 같은 계획인가» 를 본다. 재는 색인(status, start_time)은 그대로 둔다.
echo "ALTER TABLE es DROP INDEX exercise_id, DROP INDEX idx_session_member_status_start, DROP INDEX idx_session_member_exercise_status_start" | q
ST="FROM performance_schema.global_status WHERE VARIABLE_NAME IN ('Innodb_buffer_pool_reads','Innodb_buffer_pool_read_ahead','Innodb_buffer_pool_read_requests','Created_tmp_disk_tables','Handler_read_next')"
Q="SELECT s.status, COUNT(s.id) FROM es s GROUP BY s.status"
pool(){ echo "SET GLOBAL innodb_buffer_pool_size=$1*1024*1024" | q
  until [ "$(echo "SELECT @@innodb_buffer_pool_size DIV 1048576 = $1 AND (SELECT VARIABLE_VALUE FROM performance_schema.global_status WHERE VARIABLE_NAME='Innodb_buffer_pool_resize_status_code')=0" | q)" = 1 ]; do sleep 1; done; }
have=0
for N in $STAGES; do
  t=$SECONDS
  while [ $have -lt "$N" ]; do
    # 상태 분포는 이전 곡선(admin-page-scope §4-5 ②-1)과 같다: COMPLETED 50 / FAILED 25 / IN_PROGRESS 25
    echo "INSERT INTO es(member_id,exercise_id,start_time,end_time,total_reps,avg_sync_rate,status)
      SELECT 1+FLOOR(RAND($have+1)*100000), 1+(n%3), '2024-01-01'+INTERVAL ($have+n)*5 SECOND, '2024-01-01'+INTERVAL ($have+n)*5+600 SECOND, 30, 80.5,
             ELT(1+(n%4),'COMPLETED','FAILED','COMPLETED','IN_PROGRESS') FROM seq ORDER BY n" | q
    have=$((have+500000)); echo "$(date +%T) $have"
  done
  echo "$N 적재 $((SECONDS-t))s" | tee -a "$RAW/seed.txt"
  echo "ANALYZE TABLE es" | q >/dev/null
  { echo "== $N"; echo "SELECT index_name, stat_value*16/1024 mib FROM mysql.innodb_index_stats WHERE database_name='t' AND table_name='es' AND stat_name='size'" | q; } >> "$RAW/size.txt"
  { echo "== $N"; echo "EXPLAIN $Q" | q; } >> "$RAW/explain.txt"
  k=0
  for P in 256 1536 1536 256; do
    k=$((k+1)); pool $P
    # 한 접속에서 예열 2회 → 상태값 → 측정 REPS 회 → 상태값. 호출마다 docker exec 를 새로 띄우지 않는다.
    { echo "$Q; $Q; SELECT 'A',VARIABLE_NAME,VARIABLE_VALUE $ST;"; for r in $(seq "$REPS"); do echo "EXPLAIN ANALYZE $Q;"; done; echo "SELECT 'B',VARIABLE_NAME,VARIABLE_VALUE $ST;"; } | q > "$RAW/run-$N-$k-$P.txt"
    awk -v n=$N -v p=$P -v k=$k '/^-> /{if(match($0,/actual time=[0-9.e+]+\.\.[0-9.e+]+/)){x=substr($0,RSTART,RLENGTH);sub(/.*\.\./,"",x);print n"\t"p"\t"k"\t"(++c)"\t"x}}' "$RAW/run-$N-$k-$P.txt" >> "$RAW/times.tsv"
    awk -F'\t' -v n=$N -v p=$P -v k=$k '$1=="A"{a[$2]=$3} $1=="B"{print n"\t"p"\t"k"\t"$2"\t"$3-a[$2]}' "$RAW/run-$N-$k-$P.txt" >> "$RAW/status.tsv"
    awk -F'\t' -v n=$N -v p=$P -v k=$k '$1==n&&$2==p&&$3==k{c++; if(m==""||$5+0<m)m=$5+0} END{print n,p,k,"n="c,"min="m}' "$RAW/times.tsv"
  done
  pool 1536
done
t=$SECONDS
echo "ALTER TABLE es ADD INDEX exercise_id(exercise_id), ADD INDEX idx_session_member_status_start(member_id,status,start_time), ADD INDEX idx_session_member_exercise_status_start(member_id,exercise_id,status,start_time); ANALYZE TABLE es" | q
echo "색인 셋 되돌림 $((SECONDS-t))s" | tee -a "$RAW/seed.txt"
{ echo "== $N 전체 색인"; echo "EXPLAIN $Q" | q; } >> "$RAW/explain.txt"
echo "SHOW CREATE TABLE es\G" | q > "$RAW/schema-end.txt"
