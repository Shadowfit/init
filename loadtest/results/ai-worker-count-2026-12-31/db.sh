#!/bin/bash
# 대상에서: 버퍼풀 1G(A) 대 2G(B). 순서 A B B A A B, 판마다 mysql 재생성 + OS 페이지 캐시 비우기. db.sh
set -euo pipefail
PW=$(sed -n 's/^MYSQL_ROOT_PASSWORD=//p' "$HOME/env")
compose() {
  BACKEND_IMAGE=sf/backend AI_IMAGE=sf/ai IMAGE_TAG=head docker compose -p sf --project-directory "$HOME/arm-head" \
    --env-file "$HOME/env" -f "$HOME/arm-head/docker-compose.prod.yml" -f "$HOME/docker-compose.measure.yml" "$@"
}
DB() { docker exec -i -e MYSQL_PWD="$PW" shadowfit-mysql mysql -uroot shadowfit "$@"; }
wait_db() { for _ in $(seq 1 120); do [ "$(docker inspect -f '{{.State.Health.Status}}' shadowfit-mysql)" = healthy ] && return 0; sleep 2; done; return 1; }

bash target.sh up w3 >/dev/null
docker stop shadowfit-backend shadowfit-ai shadowfit-ai-nginx >/dev/null
echo "seed start $(date -u +%T)"
DB < "$HOME/template.sql"
D10="(SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9)"
DB -e "INSERT INTO users (email,password,username,sex,role,selected_persona,height,weight,onboarding_completed,created_at)
 VALUES ('seeddb@seed.local','x','seeddb','MALE','USER','BEGINNER',175,70,1,'2026-06-01');
 SET @u=LAST_INSERT_ID();
 INSERT INTO exercise_sessions (member_id,exercise_id,reference_source,start_time,end_time,total_reps,avg_sync_rate,max_sync_rate,min_sync_rate,status,version,created_at)
 SELECT @u,1,'seeddb',TIMESTAMP('2026-06-01')+INTERVAL n*5 HOUR,TIMESTAMP('2026-06-01')+INTERVAL n*5 HOUR+INTERVAL 15 MINUTE,25,75,95,50,'COMPLETED',0,TIMESTAMP('2026-06-01')+INTERVAL n*5 HOUR
 FROM (SELECT a.n+b.n*10+c.n*100 n FROM $D10 a, $D10 b, $D10 c) s WHERE n < 800;"
for i in $(seq 0 9); do
  DB -e "INSERT INTO pose_data (session_id,timestamp_sec,joint_coordinates,sync_rate,rep_number,smoothed_knee_angle,feedback_message,created_at)
   SELECT s.id,t.timestamp_sec,t.joint_coordinates,t.sync_rate,t.rep_number,t.smoothed_knee_angle,t.feedback_message,s.start_time
   FROM _pose_template t CROSS JOIN (SELECT id,start_time FROM exercise_sessions WHERE reference_source='seeddb' AND id % 10 = $i) s;"
done
DB -e "ANALYZE TABLE pose_data, exercise_sessions;" >/dev/null
echo "seed done $(date -u +%T)"
DB -N -e "SELECT COUNT(*) FROM pose_data; SET SESSION information_schema_stats_expiry=0; SELECT CONCAT('SIZE data_mib=',ROUND(SUM(data_length)/1048576),' index_mib=',ROUND(SUM(index_length)/1048576)) FROM information_schema.partitions WHERE table_schema='shadowfit' AND table_name='pose_data';"
pip3 install -q pymysql cryptography
n=0
for arm in 1G 2G 2G 1G 1G 2G; do
  n=$((n+1))
  sed -i "s/^INNODB_BUFFER_POOL_SIZE=.*/INNODB_BUFFER_POOL_SIZE=$arm/" "$HOME/env"
  compose stop mysql >/dev/null 2>&1
  sync; echo 3 | sudo tee /proc/sys/vm/drop_caches >/dev/null
  compose up -d --no-build --force-recreate mysql >/dev/null 2>&1
  wait_db
  IP=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' shadowfit-mysql | awk '{print $1}')
  python3 "$HOME/dbbench.py" "$IP" "$PW" "$n-$arm"
  echo "DBMEM $n-$arm $(docker stats --no-stream --format '{{.MemUsage}}' shadowfit-mysql)"
done
echo DB-DONE
