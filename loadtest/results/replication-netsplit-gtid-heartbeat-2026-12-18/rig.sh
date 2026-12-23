#!/bin/bash
# 복제 단절 때 «SBS 는 0 인데 실제로는 끊김» 을, GTID 집합 비교와 하트비트 테이블이 잡아내는가
# — 리플리카 박스(db2)에서 돈다. 소스(db1)에는 관리 포트 33062 로 붙는다(단절은 3306 만 끊는다).
#
# 질문
#   Q1 단절 중 SHOW REPLICA STATUS(IO 스레드·Seconds_Behind_Source)는 무엇을 보이는가 (사례 2 재현)
#   Q2 같은 시각, 소스 GTID 집합과 리플리카 GTID 집합을 비교하면 미반영 트랜잭션이 보이는가
#   Q3 같은 시각, 하트비트 테이블로 잰 지연은 실제 단절 시간을 따라가는가
#   Q4 복구 뒤 CHECKSUM TABLE·행 수가 소스와 같은가
#
# 팔
#   A 기본값  replica_net_timeout 60 · SOURCE_HEARTBEAT_PERIOD 30 · SOURCE_CONNECT_RETRY 60
#   B 조정값  10 · 5 · 5 (사례 2와 같은 값)
#
# 한 판: 팔 설정 → 쓰기·하트비트 시작 → PRE_S 관찰 → 3306 패킷 DROP(PART_S) → 해제 → POST_S 관찰
#        → 쓰기 멈춤 → 소스 GTID 전부가 리플리카에 들어올 때까지(DRAIN_CAP_S) → 체크섬·행 수 대조
# 표본은 약 1초마다 한 줄(samples.tsv). 판정은 analyze.py 가 한다 — 여기서는 원자료만 남긴다.
set -uo pipefail
OUT=${OUT:-/root/rig_out}
DB1=${DB1:?DB1 사설 IP}
PW=${PW:?}
# «Claude 선택(사용자 미확정)»: 첫 판 버림 + 팔마다 3판, 번갈아 돈다.
TRIALS=${TRIALS:-"B A B A B A B"}
# «Claude 선택(사용자 미확정)»: 단절 40초는 사례 2와 같게. 앞뒤 관찰 15·90초, 따라잡기 상한 180초.
PRE_S=${PRE_S:-15}
PART_S=${PART_S:-40}
POST_S=${POST_S:-90}
DRAIN_CAP_S=${DRAIN_CAP_S:-180}

mkdir -p "$OUT"
SAMPLES="$OUT/samples.tsv"
EVENTS="$OUT/events.tsv"
log() { printf '[rig %s] %s\n' "$(date +%T)" "$*" >&2; }
now() { date +%s.%N; }
gt() { awk -v a="$1" -v b="$2" 'BEGIN{exit !(a>=b)}'; }
add() { awk -v a="$1" -v b="$2" 'BEGIN{printf "%.6f", a+b}'; }
qr() { timeout 20 docker exec -i -e MYSQL_PWD="$PW" mdb mysql -uroot -h127.0.0.1 -P3306 -N -s 2>/dev/null; }
qs() { timeout 20 docker exec -i -e MYSQL_PWD="$PW" mdb mysql -uroot -h"$DB1" -P33062 -N -s 2>/dev/null; }
qs_long() { docker exec -i -e MYSQL_PWD="$PW" mdb mysql -uroot -h"$DB1" -P33062 -N -s 2>/dev/null; }
qr_long() { docker exec -i -e MYSQL_PWD="$PW" mdb mysql -uroot -h127.0.0.1 -P3306 -N -s 2>/dev/null; }

RULE_IN=(INPUT -p tcp -s "$DB1" --sport 3306 -j DROP)
RULE_OUT=(OUTPUT -p tcp -d "$DB1" --dport 3306 -j DROP)
net_cut()  { iptables -I "${RULE_IN[@]}"; iptables -I "${RULE_OUT[@]}"; }
net_heal() { iptables -D "${RULE_IN[@]}" 2>/dev/null; iptables -D "${RULE_OUT[@]}" 2>/dev/null; true; }

rstatus() {  # IO|SQL|SBS|Last_IO_Errno
  echo 'SHOW REPLICA STATUS\G' | timeout 20 docker exec -i -e MYSQL_PWD="$PW" mdb mysql -uroot -h127.0.0.1 -P3306 2>/dev/null |
    awk -F': *' '/^ *Replica_IO_Running:/{io=$2} /^ *Replica_SQL_Running:/{sq=$2}
                 /^ *Seconds_Behind_Source:/{sbs=$2} /^ *Last_IO_Errno:/{e=$2}
                 END{printf "%s\t%s\t%s\t%s", io, sq, sbs, e}'
}

# 표본 한 줄: trial arm phase t_abs | src_now src_gtid | rep_now rep_gtid rep_hb | io sql sbs io_errno
sample() {
  local t s r st src_now src_gtid rep_now rep_gtid rep_hb
  t=$(now)
  s=$(echo "SELECT UNIX_TIMESTAMP(SYSDATE(6)), REPLACE(@@gtid_executed, '\n', '');" | qs)
  IFS=$'\t' read -r src_now src_gtid <<< "$s"
  r=$(echo "SELECT UNIX_TIMESTAMP(SYSDATE(6)), REPLACE(@@gtid_executed, '\n', ''), (SELECT UNIX_TIMESTAMP(ts) FROM probe.hb WHERE id = 1);" | qr)
  IFS=$'\t' read -r rep_now rep_gtid rep_hb <<< "$r"
  st=$(rstatus)
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$1" "$2" "$3" "$t" \
    "${src_now:-NA}" "${src_gtid:-NA}" "${rep_now:-NA}" "${rep_gtid:-NA}" "${rep_hb:-NA}" "$st" >> "$SAMPLES"
}

# phase 를 end_abs 까지 약 1초 간격으로 찍는다
run_phase() {  # trial arm phase end_abs
  while ! gt "$(now)" "$4"; do
    local t0; t0=$(now)
    sample "$1" "$2" "$3"
    local rest; rest=$(awk -v a="$t0" -v b="$(now)" 'BEGIN{r=1-(b-a); if(r<0)r=0; printf "%.3f", r}')
    sleep "$rest"
  done
}

arm_params() { case $1 in A) echo "60 30 60";; B) echo "10 5 5";; esac; }

wait_io_yes() {
  local i
  for i in $(seq 1 90); do
    [ "$(rstatus | cut -f1)" = Yes ] && [ "$(rstatus | cut -f2)" = Yes ] && return 0
    sleep 1
  done
  return 1
}

setup() {
  net_heal
  # 리플리카 MySQL 초기화가 끝날 때까지 (1차 시도는 이걸 안 기다려 CHANGE 가 조용히 실패했다)
  local i
  for i in $(seq 1 180); do [ "$(echo 'SELECT 1;' | qr)" = 1 ] && break; sleep 2; done
  [ "$(echo 'SELECT 1;' | qr)" = 1 ] || { log "리플리카 MySQL 이 안 뜬다"; return 1; }
  qr <<SQL
CHANGE REPLICATION SOURCE TO SOURCE_HOST='$DB1', SOURCE_PORT=3306, SOURCE_USER='repl', SOURCE_PASSWORD='replpw',
  SOURCE_AUTO_POSITION=1, GET_SOURCE_PUBLIC_KEY=1;
START REPLICA;
SQL
  wait_io_yes || { log "복제가 안 붙었다"; echo 'SHOW REPLICA STATUS\G' | qr_long >&2; return 1; }
  # 소스에서 만든 probe 스키마가 넘어올 때까지
  for i in $(seq 1 60); do [ "$(echo 'SELECT COUNT(*) FROM probe.ctl;' | qr)" = 1 ] && break; sleep 1; done
  {
    echo "# D0 — 무대 ($(date -u '+%Y-%m-%dT%H:%M:%SZ'))"
    echo "DB1=$DB1 TRIALS=$TRIALS PRE_S=$PRE_S PART_S=$PART_S POST_S=$POST_S DRAIN_CAP_S=$DRAIN_CAP_S"
    echo "단절: 리플리카 박스 iptables — ${RULE_IN[*]} / ${RULE_OUT[*]}"
    for v in version server_id gtid_mode binlog_format sync_binlog innodb_flush_log_at_trx_commit admin_port; do
      printf 'source   %-34s %s\n' "$v" "$(echo "SELECT @@$v;" | qs)"
    done
    for v in version server_id gtid_mode read_only replica_net_timeout; do
      printf 'replica  %-34s %s\n' "$v" "$(echo "SELECT @@$v;" | qr)"
    done
  } > "$OUT/D0_stage.txt"
  cat "$OUT/D0_stage.txt" >&2
  printf 'trial\tarm\tphase\tt_abs\tsrc_now\tsrc_gtid\trep_now\trep_gtid\trep_hb\tio\tsql\tsbs\tio_errno\n' > "$SAMPLES"
  printf 'trial\tkind\tarm\tnet_timeout\thb_period\tconnect_retry\tt_load\tt_cut\tt_heal\tt_stop\tt_drained\tdrained\trows_written\tsrc_final_gtid\tsrc_count\trep_count\tsrc_checksum\trep_checksum\n' > "$EVENTS"
}

trial() {
  local idx=$1 arm=$2 kind=$3 nt hb cr
  read -r nt hb cr <<< "$(arm_params "$arm")"
  log "── 판 $idx ($kind) 팔 $arm: net_timeout=$nt heartbeat=$hb retry=$cr"
  net_heal
  echo "STOP REPLICA; SET GLOBAL replica_net_timeout = $nt;
        CHANGE REPLICATION SOURCE TO SOURCE_HEARTBEAT_PERIOD = $hb, SOURCE_CONNECT_RETRY = $cr; START REPLICA;" | qr
  wait_io_yes || log "!! 판 시작 복제 이상"
  local cfg
  cfg=$(echo "SELECT @@replica_net_timeout, HEARTBEAT_INTERVAL, CONNECTION_RETRY_INTERVAL FROM performance_schema.replication_connection_configuration;" | qr)
  read -r nt hb cr <<< "$cfg"

  local id0; id0=$(echo 'SELECT COALESCE(MAX(id),0) FROM probe.t;' | qs)
  echo 'UPDATE probe.ctl SET run = 1 WHERE id = 1;' | qs
  ( echo 'CALL probe.writer();' | qs_long ) &
  local wpid=$!
  ( echo 'CALL probe.beat();' | qs_long ) &
  local bpid=$!
  local t_load; t_load=$(now)
  sleep 5   # 쓰기가 자리 잡을 때까지 (표본에 넣지 않는다)

  run_phase "$idx" "$arm" pre "$(add "$(now)" "$PRE_S")"
  net_cut; local t_cut; t_cut=$(now); log "단절 $t_cut"
  run_phase "$idx" "$arm" part "$(add "$t_cut" "$PART_S")"
  net_heal; local t_heal; t_heal=$(now); log "해제 $t_heal"
  run_phase "$idx" "$arm" post "$(add "$t_heal" "$POST_S")"

  echo 'UPDATE probe.ctl SET run = 0 WHERE id = 1;' | qs
  wait "$wpid" "$bpid" 2>/dev/null
  local t_stop; t_stop=$(now)
  local id1 final; id1=$(echo 'SELECT COALESCE(MAX(id),0) FROM probe.t;' | qs)
  final=$(echo "SELECT REPLACE(@@gtid_executed, '\n', '');" | qs)

  # 따라잡기 — 쓰기를 멈춘 시점의 소스 GTID 전부가 리플리카에 들어왔나
  local drained=no t_drained=NA cap; cap=$(add "$(now)" "$DRAIN_CAP_S")
  while ! gt "$(now)" "$cap"; do
    sample "$idx" "$arm" drain
    if [ "$(echo "SELECT GTID_SUBSET('$final', @@gtid_executed);" | qr)" = 1 ]; then
      drained=yes; t_drained=$(now); break
    fi
    sleep 1
  done

  local sc rc sk rk
  sc=$(echo 'SELECT COUNT(*) FROM probe.t;' | qs_long)
  rc=$(echo 'SELECT COUNT(*) FROM probe.t;' | qr_long)
  sk=$(echo 'CHECKSUM TABLE probe.t;' | qs_long | cut -f2)
  rk=$(echo 'CHECKSUM TABLE probe.t;' | qr_long | cut -f2)
  log "판 $idx 끝: 따라잡기=$drained 행 $sc/$rc 체크섬 $sk/$rk"
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' \
    "$idx" "$kind" "$arm" "$nt" "$hb" "$cr" "$t_load" "$t_cut" "$t_heal" "$t_stop" "$t_drained" "$drained" \
    "$((id1 - id0))" "$final" "$sc" "$rc" "$sk" "$rk" >> "$EVENTS"
}

main() {
  setup || exit 1
  local i=0 arm kind
  for arm in $TRIALS; do
    i=$((i + 1))
    kind=$([ "$i" = 1 ] && echo 버림 || echo 본판)
    trial "$i" "$arm" "$kind"
  done
  net_heal
  log "완료 → $OUT"
}

main "$@"
