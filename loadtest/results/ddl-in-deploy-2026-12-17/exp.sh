#!/bin/sh
# 컨테이너 안에서 돈다. 각 실험의 소요(초)와 결과를 찍는다.
M="mysql -uroot -plab lab -N"
t() { s=$(date +%s.%N); out=$($M -e "$1" 2>&1 | grep -v Warning); rc=$?; e=$(date +%s.%N); printf '%-58s %7.2fs  %s\n' "$2" "$(awk "BEGIN{print $e-$s}")" "$(echo "$out" | head -1 | cut -c1-110)"; }
echo "== E1 ADD COLUMN"
t "ALTER TABLE pose_data ADD COLUMN e1 INT NULL" "E1a ADD COLUMN (ALGORITHM 없음)"
t "ALTER TABLE pose_data ADD COLUMN e1b INT NULL, ALGORITHM=INSTANT" "E1b ADD COLUMN ALGORITHM=INSTANT"
echo "== E2 ADD INDEX"
t "ALTER TABLE pose_data ADD INDEX ix_e2 (rep_number), ALGORITHM=INSTANT" "E2a ADD INDEX ALGORITHM=INSTANT"
t "ALTER TABLE pose_data ADD INDEX ix_e2 (rep_number), ALGORITHM=INPLACE, LOCK=NONE" "E2b ADD INDEX INPLACE LOCK=NONE"
echo "== E3 MODIFY 타입 변경"
t "ALTER TABLE pose_data MODIFY sync_rate DECIMAL(6,2) NULL, ALGORITHM=INSTANT" "E3a MODIFY ALGORITHM=INSTANT"
t "ALTER TABLE pose_data MODIFY sync_rate DECIMAL(6,2) NULL, ALGORITHM=INPLACE" "E3b MODIFY ALGORITHM=INPLACE"
t "ALTER TABLE pose_data MODIFY sync_rate DECIMAL(6,2) NULL" "E3c MODIFY (ALGORITHM 없음 → COPY)"
echo "== E4 클라이언트가 끊겨도 ALTER 가 계속 도나 (배포 롤백 = 백엔드 컨테이너 정지)"
$M -e "ALTER TABLE pose_data MODIFY smoothed_knee_angle DECIMAL(6,2) NOT NULL DEFAULT '0.00'" >/dev/null 2>&1 & pid=$!
sleep 3; kill -9 $pid; echo "  3초 뒤 클라이언트 강제 종료"
for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40; do
  st=$($M -e "select concat(time,'s ',state) from information_schema.processlist where info like 'ALTER TABLE pose_data MODIFY smoothed%'" 2>/dev/null)
  [ -z "$st" ] && break; [ $i = 1 ] && echo "  끊긴 뒤에도 서버에서 실행 중: $st"; sleep 3
done
echo "  끝난 뒤 열 타입: $($M -e "select column_type from information_schema.columns where table_schema='lab' and table_name='pose_data' and column_name='smoothed_knee_angle'" 2>/dev/null)"
echo "== E5 메타데이터 락 줄서기 — 긴 트랜잭션 하나가 INSTANT DDL 을, DDL 이 뒤의 모든 조회를 막는다"
for LWT in default 3; do
  $M -e "BEGIN; SELECT id FROM pose_data WHERE session_id=1 LIMIT 1; SELECT SLEEP(15); COMMIT" >/dev/null 2>&1 &
  sleep 1
  if [ $LWT = default ]; then pre=""; else pre="SET SESSION lock_wait_timeout=$LWT;"; fi
  ( s=$(date +%s.%N); r=$($M -e "$pre ALTER TABLE pose_data ADD COLUMN e5_$LWT INT NULL, ALGORITHM=INSTANT" 2>&1 | grep -v Warning | head -1); e=$(date +%s.%N); printf '  [lock_wait_timeout=%s] DDL %6.2fs %s\n' $LWT "$(awk "BEGIN{print $e-$s}")" "$(echo $r | cut -c1-80)" ) &
  sleep 1
  s=$(date +%s.%N); $M -e "SELECT COUNT(*) FROM pose_data WHERE session_id=7" >/dev/null 2>&1; e=$(date +%s.%N)
  printf '  [lock_wait_timeout=%s] DDL 뒤에 온 단순 조회 %6.2fs\n' $LWT "$(awk "BEGIN{print $e-$s}")"
  wait
done
echo "== E6 MDL 을 기다리던 DDL 의 클라이언트가 끊기면"
$M -e "BEGIN; SELECT id FROM pose_data WHERE session_id=1 LIMIT 1; SELECT SLEEP(12); COMMIT" >/dev/null 2>&1 & 
sleep 1
$M -e "ALTER TABLE pose_data ADD COLUMN e6 INT NULL, ALGORITHM=INSTANT" >/dev/null 2>&1 & pid=$!
sleep 2; kill -9 $pid; sleep 1
echo "  클라이언트 종료 직후 서버의 DDL: $($M -e "select concat(time,'s ',state) from information_schema.processlist where info like 'ALTER TABLE pose_data ADD COLUMN e6%'" 2>/dev/null)"
wait; sleep 1
echo "  잠금 풀린 뒤 e6 열이 생겼나: $($M -e "select count(*) from information_schema.columns where table_schema='lab' and table_name='pose_data' and column_name='e6'" 2>/dev/null)"
