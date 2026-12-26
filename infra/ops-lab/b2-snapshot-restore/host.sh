#!/usr/bin/env bash
# B2 의 서버 쪽 조각. drill.py 가 ssh 로 부른다. B1 의 rig.py base 가 만든 DB(/root/b1/base)와 덤프(/root/b1/dump)를 쓴다.
set -euo pipefail
C=b2-mysql; M=/mnt/b2; REPO=/root/init; PW=rigonly; export MSYS_NO_PATHCONV=1
dev(){ for _ in $(seq 60); do d=$(lsblk -dno NAME,SERIAL | awk -v s="${1/-/}" '$2==s{print "/dev/"$1}'); [ -n "$d" ] && { echo "$d"; return; }; sleep 0.5; done; exit 1; }
sql(){ docker exec -i $C mysql -h127.0.0.1 -uroot -p$PW -N "$@" 2> >(grep -v 'Using a password' >&2); }
up(){ docker rm -f $C >/dev/null 2>&1 || true
  docker run -d --name $C --stop-timeout 120 -e MYSQL_ROOT_PASSWORD=$PW -e MYSQL_ROOT_HOST=% -e TZ=Asia/Seoul -v $M/mysql:/var/lib/mysql -v $REPO/mysql/my.cnf:/etc/mysql/conf.d/charset.cnf:ro mysql:8.4.13 \
    --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci --innodb-buffer-pool-size=1G >/dev/null
  for _ in $(seq 600); do sql -e 'select 1' >/dev/null 2>&1 && return; sleep 0.5; done; docker logs --tail 30 $C; exit 1; }
down(){ docker stop $C >/dev/null 2>&1 || true; docker rm $C >/dev/null 2>&1 || true; mountpoint -q $M && umount $M || true; }
# 세 번 읽는다: 첫 조회(색인으로 흩어진 2,000건) → 표 전체 → 캐시를 비우고 똑같이 한 번 더. 두 번째와의 차이가 «처음 읽는 디스크» 의 몫이다
reads(){ for k in 1 2; do
    a=$(date +%s.%N); sql shadowfit -e "SELECT SUM(LENGTH(r.detailed_analysis)) FROM (SELECT 1+(n.i*49999)%1000000 id FROM (WITH RECURSIVE x(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM x WHERE i<1000) SELECT i FROM x) n) p JOIN session_reports r ON r.id=p.id" >/dev/null
    b=$(date +%s.%N); sql shadowfit -e "SELECT COUNT(*), SUM(LENGTH(detailed_analysis)) FROM session_reports IGNORE INDEX (uk_report_session); SELECT COUNT(*), SUM(calories_burned) FROM exercise_sessions; SELECT SUM(LENGTH(joint_coordinates)) FROM session_report_poses" >/dev/null
    c=$(date +%s.%N); echo "읽기$k 흩어진1000건 $(echo "$b-$a" | bc) 전체 $(echo "$c-$b" | bc)"
    [ $k = 2 ] || { docker stop $C >/dev/null; sync; echo 3 > /proc/sys/vm/drop_caches; docker start $C >/dev/null; for _ in $(seq 600); do sql -e 'select 1' >/dev/null 2>&1 && break; sleep 0.5; done; }; done; }
ship(){ # 진짜 S3 대신 폴더로 올린다. ship.sh <보관 폴더> <기록 폴더>
  mkdir -p /root/b2/bin "$1" "$2"; printf '#!/usr/bin/env bash\nd="%s/${4#s3://}"; mkdir -p "$(dirname "$d")"; [ -e "$d" ] && ! cmp -s "$3" "$d" && echo "덮어씀 $(basename "$d")" >> /root/b2/overwritten; cp "$3" "$d"\n' "$1" > /root/b2/bin/aws; chmod +x /root/b2/bin/aws
  PATH=/root/b2/bin:$PATH BACKUP_S3_URI=s3://bk/mysql MYSQL_DATA_DIR=$M/mysql MYSQL_CONTAINER=$C STATE_DIR="$2" bash $REPO/infra/host/db/ship-binlogs.sh; }
case $1 in
  prep) D=$(dev "$2"); mkfs.xfs -q -f "$D"; mkdir -p $M; mount "$D" $M; cp -a /root/b1/base/mysql $M/; up; sql shadowfit -e "CREATE TABLE b2_marks (n INT AUTO_INCREMENT PRIMARY KEY, at DATETIME(6))"; sync ;;
  write) nohup setsid bash -c 'while [ ! -e /root/b2.stop ]; do docker exec b2-mysql mysql -uroot -prigonly shadowfit -N -e "INSERT INTO b2_marks (at) VALUES (NOW(6)); SELECT LAST_INSERT_ID()" 2>/dev/null | sed "s/^/$(date +%s.%N) /"; sleep 0.05; done > /root/b2.marks' >/dev/null 2>&1 </dev/null & ;;
  stop) touch /root/b2.stop; sleep 1 ;;
  ship) ship "$2" "$3" ;;
  down) down ;;
  mount) D=$(dev "$2"); mkdir -p $M; mount "$D" $M ;;
  mkfs) D=$(dev "$2"); mkfs.xfs -q -f "$D"; mkdir -p $M; mount "$D" $M; mkdir $M/mysql ;;
  rmuuid) rm $M/mysql/auto.cnf ;;
  up) up ;;
  dump) sql -e "CREATE DATABASE IF NOT EXISTS shadowfit"; MYSQL_CONTAINER=$C bash $REPO/scripts/backup/mysql-restore.sh /root/b1/dump/*.sql.gz --into shadowfit >/root/b2.restore.log 2>&1 || { tail -5 /root/b2.restore.log; exit 1; } ;;
  reads) reads ;;
  state) sql -e "SELECT @@server_uuid; SELECT COUNT(*) FROM shadowfit.exercise_sessions"; sql shadowfit -e "SELECT IFNULL(MAX(n),0) FROM b2_marks" 2>/dev/null || echo 표없음 ;;
  cold) python3 $REPO/infra/ops-lab/b2-snapshot-restore/cold.py $M/mysql/shadowfit/session_reports.ibd ;;
  drop) echo 3 > /proc/sys/vm/drop_caches ;;
esac
