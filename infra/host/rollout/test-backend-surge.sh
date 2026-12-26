#!/usr/bin/env bash
# backend-surge.sh 시험 — 가짜 docker·dc 로 «언제 여벌을 띄우고, 실패하면 무엇을 남기는가» 를 본다. 실제 컨테이너는 안 쓴다.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
PASS=0; FAIL=0
check() { if [ "$2" = "$3" ]; then PASS=$((PASS+1)); else FAIL=$((FAIL+1)); echo "  ✗ $1: 기대 «$3» 실제 «$2»"; fi; }

ENV_FILE="$WORK/env"; MEMINFO="$WORK/meminfo"; SURGE_WAIT_SEC=1
log() { echo "$*" >> "$WORK/log"; }
sleep() { SECONDS=$((SECONDS + 1)); }
dc() {
  echo "$*" >> "$WORK/calls"
  case "$*" in
    "config --format json") echo "$CONFIG_JSON" ;;
    "config --hash"*) echo "shadowfit-backend $WANT_HASH" ;;
    *" up "*) SURGE_EXISTS=1; return "$UP_RC" ;;
    *" rm "*) SURGE_EXISTS="" ;;
  esac
}
docker() {
  case "$*" in
    "inspect -f {{.State.Health.Status}} shadowfit-backend") echo "$MAIN_HEALTH" ;;
    "inspect -f {{.State.Health.Status}} shadowfit-backend-surge") echo "$SURGE_HEALTH" ;;
    *config-hash*) echo old ;;
    *'$n'*shadowfit-mysql) echo "$MYSQL_NETS " ;;
    *IPAddress*) [ -n "$SURGE_EXISTS" ] && echo "10.0.0.9 10.0.1.9 " ;;
    "inspect shadowfit-backend-surge") [ -n "$SURGE_EXISTS" ] ;;
    logs*) : ;;
    *) echo "예상 못 한 docker 호출: $*" >&2; return 1 ;;
  esac
}
curl() { [ "${*: -1}" = "http://10.0.0.9:8080/" ] && return "$CURL_RC"; }
source "$HERE/backend-surge.sh"

reset() {
  : > "$WORK/log"; : > "$WORK/calls"
  MAIN_HEALTH=healthy SURGE_HEALTH=healthy WANT_HASH=new SURGE_EXISTS="" UP_RC=0 SCHEMA_UNCHANGED=1
  MYSQL_NETS=shadowfit_internal-db
  CONFIG_JSON='{"services":{"mysql":{"networks":{"internal-db":null}}},"networks":{"internal-db":{"name":"shadowfit_internal-db"}}}'
  echo "BACKEND_MEM_LIMIT=1024m" > "$ENV_FILE"
  printf 'MemTotal: 4000000 kB\nMemAvailable: %d kB\n' $((1024 * 1024)) > "$MEMINFO"
}
ups() { grep -c ' up ' "$WORK/calls"; }

reset; backend_surge_up; check "조건이 맞으면 성공" $? 0; check "여벌을 띄운다" "$(ups)" 1; check "띄운 채로 둔다" "$SURGE_EXISTS" 1
backend_surge_down; check "끝나면 지운다" "$SURGE_EXISTS" ""

skip() { backend_surge_up; check "$1: 배포는 계속" $? 0; check "$1: 여벌 없음" "$(ups)" 0; grep -q "$2" "$WORK/log"; check "$1: 이유를 남긴다" $? 0; }
reset; MAIN_HEALTH=none;        skip "첫 배포"        "정상이 아니다"
reset; WANT_HASH=old;           skip "바뀐 것 없음"   "바뀌지 않는다"
reset; SCHEMA_UNCHANGED="";     skip "새 마이그레이션" "마이그레이션"
reset; MYSQL_NETS=shadowfit_shadowfit-net; skip "네트워크가 바뀜" "네트워크 구성이 바뀐다"
reset; MYSQL_NETS=shadowfit_internal-db2;   skip "이름이 비슷할 뿐" "네트워크 구성이 바뀐다"
reset; CONFIG_JSON="";                      skip "네트워크를 못 읽음" "네트워크 구성이 바뀐다"
reset; echo "BACKEND_MEM_LIMIT=1025m" > "$ENV_FILE"; skip "메모리 부족" "1024MiB < 백엔드 상한 1025MiB"
reset; echo "BACKEND_MEM_LIMIT=2g" > "$ENV_FILE";    skip "2g 표기"     "2048MiB"
reset; : > "$ENV_FILE";         skip "상한 값 없음"   "읽지 못했다"
reset; : > "$MEMINFO";          skip "메모리를 못 읽음" "남은 메모리"

reset; SURGE_HEALTH=starting; backend_surge_up; check "여벌이 못 뜨면 배포를 멈춘다" $? 1; check "못 뜬 여벌은 지운다" "$SURGE_EXISTS" ""
reset; UP_RC=1; backend_surge_up; check "기동 명령 실패도 멈춘다" $? 1; check "그때도 지운다" "$SURGE_EXISTS" ""

reset; SURGE_EXISTS=1; WANT_HASH=old; backend_surge_up; check "앞선 배포가 남긴 여벌을 치운다" "$SURGE_EXISTS" ""
reset; SURGE_EXISTS=1; MAIN_HEALTH=unhealthy; backend_surge_up; check "본체가 죽어 있으면 남은 여벌을 살려 둔다" "$SURGE_EXISTS" 1

reset; backend_surge_answers; check "여벌이 없으면 답이 없다" $? 1
reset; SURGE_EXISTS=1; CURL_RC=0; backend_surge_answers; check "여벌이 답한다" $? 0
CURL_RC=7; backend_surge_answers; check "여벌이 떠 있어도 답이 없으면 중단이다" $? 7

echo "통과 $PASS · 실패 $FAIL"
[ "$FAIL" -eq 0 ]
