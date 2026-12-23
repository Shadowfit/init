#!/usr/bin/env bash
# MySQL 8.0.46 <-> 8.4.13 비교 (EC2 한 대, root 로 실행). 실험용 DB 이고 운영과 무관하다.
#   A = 8.0.46 기본값 / B = 8.4.13 기본값 / C = 8.4.13 + 8.0 의 옛 기본값 (버전 효과와 기본값 효과를 가른다)
# 판마다 같은 데이터 디렉터리의 reflink 사본에서 시작한다. 판은 동시에 돌리지 않는다(디스크를 나눠 쓰면 비교가 깨진다).
# Claude 선택(사용자 미확정): 세션 수·접속 수·판 길이·판 순서. 운영 부하를 본뜬 값이 아니라 두 버전을 견주려고 정한 값이다.
set -euo pipefail
W=${W:-/root/cmp}; OUT=${OUT:-$W/out}; POSE_SESSIONS=${POSE_SESSIONS:-1400}; ALL_SESSIONS=${ALL_SESSIONS:-20000}
SECS=${SECS:-30}; WARM=${WARM:-10}; ORDER=${ORDER:-"A B C C B A A B C C B A"}
I80=mysql:8.0.46; I84=mysql:8.4.13; PW=rigonly
# t3.medium 의 2 vCPU 는 물리 코어 하나의 두 스레드다 → 같은 코어 짝을 MySQL 에, 나머지를 부하기에 준다
DBCPU=$(tr - , < /sys/devices/system/cpu/cpu0/topology/thread_siblings_list)
LDCPU=$(seq 0 $(($(nproc)-1)) | grep -vxE "$(echo $DBCPU | tr , '|')" | paste -sd,)
OLD="--innodb-flush-method=fsync --innodb-io-capacity=200 --innodb-io-capacity-max=2000 --innodb-change-buffering=all --innodb-adaptive-hash-index=ON --innodb-log-buffer-size=16M"
# 보충 팔: D = C + 나머지 바뀐 기본값까지 되돌림(C 에서 빠뜨린 것) / E = 8.4 기본값 + io_capacity 만 gp3 3000 IOPS 에 맞춤
OLDALL="$OLD --innodb-doublewrite-pages=4 --innodb-use-fdatasync=OFF --innodb-purge-threads=4 --innodb-log-writer-threads=ON --innodb-page-cleaners=1"
FIT="--innodb-io-capacity=1500 --innodb-io-capacity-max=3000"
mkdir -p $OUT
log(){ echo "$(date +%T) $*" | tee -a $OUT/run.log; }
sql(){ docker exec -i cmpdb mysql -uroot -p$PW shadowfit "$@" 2> >(grep -v 'Using a password' >&2); }
up(){ # 이미지 데이터디렉터리 추가플래그...
  local img=$1 dir=$2; shift 2
  docker run -d --name cmpdb --cpuset-cpus $DBCPU --memory 1g --memory-swap 1g -p 127.0.0.1:3306:3306 -e TZ=Asia/Seoul \
    -e MYSQL_ROOT_PASSWORD=$PW -e MYSQL_ROOT_HOST=% -e MYSQL_DATABASE=shadowfit -v $dir:/var/lib/mysql $img \
    --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci --innodb-buffer-pool-size=256M "$@" >/dev/null
  for _ in $(seq 300); do docker exec cmpdb mysql -h127.0.0.1 -uroot -p$PW -e 'select 1' >/dev/null 2>&1 && return 0
    docker ps -q -f name=cmpdb | grep -q . || { docker logs --tail 40 cmpdb; return 1; }; sleep 1; done; return 1; }
down(){ docker stop -t 300 cmpdb >/dev/null; docker rm cmpdb >/dev/null; }
load(){ docker run --rm --network host --cpuset-cpus $LDCPU -v $PWD:/w -v $OUT:/out -w /w cmpload python load.py "$@"; }

seed(){ # base80·base84 가 이미 있으면 멈춘다(지우지 않는다) — 다시 만들려면 W 를 새 폴더로 준다
  mkdir $W/base80; up $I80 $W/base80
  local f; for f in $(ls migration/V*.sql | sort -V); do sql < $f || { log "마이그레이션 실패 $f"; exit 1; }; done
  log "스키마 적용 끝"
  python3 gen_pose_template.py --rows 750 --out /tmp/t.sql >/dev/null; sql < /tmp/t.sql
  sql -e "SET SESSION cte_max_recursion_depth=100000;
   UPDATE _pose_template SET rep_number=FLOOR(ROUND(timestamp_sec*10)/30)+1, sync_rate=55+MOD(FLOOR(ROUND(timestamp_sec*10)/30)*7,40),
     smoothed_knee_angle=ROUND(125+45*COS(2*PI()*MOD(ROUND(timestamp_sec*10),30)/30),2);
   INSERT INTO users(email,password,username) WITH RECURSIVE s AS (SELECT 1 n UNION ALL SELECT n+1 FROM s WHERE n<1000) SELECT CONCAT('u',n,'@rig.test'),'x',CONCAT('rig',n) FROM s;
   INSERT INTO exercise_sessions(member_id,exercise_id,start_time,end_time,last_active_at,total_reps,avg_sync_rate,status,created_at)
   WITH RECURSIVE s AS (SELECT 0 n UNION ALL SELECT n+1 FROM s WHERE n<$ALL_SESSIONS-1)
   SELECT (SELECT MIN(id) FROM users)+MOD(n*7919,1000),(SELECT MIN(id) FROM exercises),t,t+INTERVAL 15 MINUTE,t+INTERVAL 14 MINUTE,25,50+MOD(n*31,45),
     CASE WHEN MOD(n,100)<90 THEN 'COMPLETED' WHEN MOD(n,100)<95 THEN 'CANCELLED' WHEN MOD(n,100)<99 THEN 'FAILED' ELSE 'IN_PROGRESS' END,t
   FROM (SELECT n,TIMESTAMP('2026-01-01 06:00:00')+INTERVAL FLOOR(n*(510000/$ALL_SESSIONS)) MINUTE t FROM s) x;
   CREATE TABLE rig_sess AS SELECT id,start_time FROM exercise_sessions WHERE MOD(id,FLOOR($ALL_SESSIONS/$POSE_SESSIONS))=0 ORDER BY id LIMIT $POSE_SESSIONS;
   SET GLOBAL innodb_flush_log_at_trx_commit=2; SET GLOBAL sync_binlog=0;"
  part(){ local i; for ((i=$1*50;i<POSE_SESSIONS;i+=150)); do sql -e "INSERT INTO pose_data(session_id,rep_number,timestamp_sec,joint_coordinates,sync_rate,smoothed_knee_angle,feedback_message,created_at)
     SELECT r.id,t.rep_number,t.timestamp_sec,t.joint_coordinates,t.sync_rate,t.smoothed_knee_angle,t.feedback_message,r.start_time
     FROM (SELECT * FROM rig_sess ORDER BY id LIMIT $i,50) r CROSS JOIN _pose_template t" || return 1; done; }
  part 0 & local p0=$!; part 1 & local p1=$!; part 2 & local p2=$!; wait $p0; wait $p1; wait $p2
  sql -e "ANALYZE TABLE users,exercise_sessions,pose_data;" >/dev/null
  sql -e "SELECT table_name,table_rows,ROUND((data_length+index_length)/1048576) mb FROM information_schema.tables WHERE table_schema='shadowfit' AND table_name IN('users','exercise_sessions','pose_data'); SELECT COUNT(*) pose_rows FROM pose_data; SHOW CREATE TABLE pose_data\G" > $OUT/seed.txt
  log "시드 끝"
  docker run --rm --network host $I84 mysqlsh --no-wizard root:$PW@127.0.0.1:3306 -- util check-for-server-upgrade --target-version=8.4.13 > $OUT/upgrade-checker.txt 2>&1 || log "업그레이드 점검기 종료 코드 $?"
  down; cp -a --reflink=always $W/base80 $W/base84; local t0; t0=$(date +%s); up $I84 $W/base84
  log "8.4 업그레이드 기동 $(($(date +%s)-t0))초"; docker logs cmpdb > $OUT/upgrade-log.txt 2>&1
  sql -N -e "SELECT VERSION(); SELECT COUNT(*) FROM pose_data; CHECK TABLE users,exercise_sessions,pose_data;" > $OUT/upgrade-verify.txt; down; }

arm(){ local a=$1 k=$2 img base flags=""
  case $a in A) img=$I80 base=$W/base80;; B) img=$I84 base=$W/base84;; C) img=$I84 base=$W/base84 flags=$OLD;;
    D) img=$I84 base=$W/base84 flags=$OLDALL;; E) img=$I84 base=$W/base84 flags=$FIT;; esac
  cp -a --reflink=always $base "${W:?}/run$k"; sync; echo 3 > /proc/sys/vm/drop_caches; up $img "$W/run$k" $flags
  [ -f $OUT/vars-$a.tsv ] || sql -N -e "SHOW GLOBAL VARIABLES" > $OUT/vars-$a.tsv
  # 부하기가 먼저 막히면 비교가 무효다 → 양쪽 CPU 를 남긴다
  (while docker ps -q -f name=cmpdb | grep -q .; do docker stats --no-stream --format "$(date +%s) {{.Name}} {{.CPUPerc}} {{.MemUsage}}" >> $OUT/cpu-$k$a.txt 2>/dev/null || true; sleep 3; done) &
  log "판 $k 팔 $a 시작"; load --tag "$k$a" --secs $SECS --warm $WARM | tee -a $OUT/run.log; down; rm -r "${W:?}/run${k:?}"; }

docker build -q -t cmpload - <<'D' >/dev/null
FROM python:3.12-slim
RUN pip install -q pymysql==1.1.1 cryptography
D
{ uname -r; nproc; lscpu | grep 'Model name'; echo "db=$DBCPU load=$LDCPU"; docker image inspect $I80 $I84 --format '{{index .RepoDigests 0}}'; } > $OUT/manifest.txt
[ -f $W/SEEDED ] || { seed; touch $W/SEEDED; }
k=${K0:-0}; for a in $ORDER; do k=$((k+1)); arm $a "$(printf %02d $k)"; done; log "모두 끝"; touch $OUT/DONE
