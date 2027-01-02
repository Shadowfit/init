# 백엔드 무중단 교체 — deploy.sh 가 source 한다. 단독으로 실행하지 않는다.
#
# compose 는 컨테이너를 «멈추고 → 새로 만들고 → 기동을 기다리는» 순서로 바꿔서, 그동안(기동 1분 안팎) API 가 죽는다.
# 그래서 바꾸기 전에 새 이미지로 여벌(shadowfit-backend-surge)을 하나 더 띄운다. 여벌은 compose 네트워크에서
# shadowfit-backend 라는 이름을 같이 쓰므로, 본체가 멈춰 있는 동안 edge(nginx)·admin-web(Caddy)·AI(gRPC)의 새 연결이 여벌로 간다.
#   여벌 기동 → healthy → 본체 교체 → healthy → 여벌 종료(요청 마무리 후)
#
# 여벌을 못 띄우는 조건이면 예전처럼 바로 바꾼다(짧게 끊긴다). 조건은 backend_surge_reason 에 모여 있다.
#
# 부르는 쪽이 줄 것: 함수 dc·log · 변수 SCHEMA_UNCHANGED(새 마이그레이션이 없으면 1) · ENV_FILE

BACKEND=shadowfit-backend
SURGE=shadowfit-backend-surge
MYSQL=shadowfit-mysql
MEMINFO="${MEMINFO:-/proc/meminfo}"
# Claude 선택(사용자 미확정): 180초 — 기동이 1분 안팎이고, SSM 제한 900초 안에 실패 → 롤백까지 끝나야 한다.
SURGE_WAIT_SEC="${SURGE_WAIT_SEC:-180}"

container_health() { docker inspect -f '{{.State.Health.Status}}' "$1" 2>/dev/null || echo none; }

# compose 의 메모리 표기(1024m·2g)를 MiB 로. 모르는 표기면 실패.
mem_mib() {
  case "$1" in
    *[!0-9]*[bB]) mem_mib "${1%[bB]}" ;;
    *[mM]) printf '%d' "${1%[mM]}" 2>/dev/null ;;
    *[gG]) printf '%d' "$(( ${1%[gG]} * 1024 ))" 2>/dev/null ;;
    *) return 1 ;;
  esac
}

# 지금 떠 있는 MySQL 이 새 compose 가 정한 네트워크에 이미 붙어 있나. 네트워크 구성이 바뀌는 배포에서는 여벌만 새 네트워크에 떠서
# DB 를 못 찾고, 그러면 «새 이미지가 못 뜬다» 로 배포가 멈춘다. 알아내지 못해도 실패로 본다(바로 교체하는 쪽이 안전하다).
backend_db_reachable() {
  local want have n
  want="$(dc config --format json 2>/dev/null | jq -r '. as $c | $c.services.mysql.networks | keys[] | $c.networks[.].name' 2>/dev/null)"
  have=" $(docker inspect -f '{{range $n, $_ := .NetworkSettings.Networks}}{{$n}} {{end}}' "$MYSQL" 2>/dev/null)"
  [ -n "$want" ] || return 1
  for n in $want; do [[ "$have" == *" $n "* ]] || return 1; done
}

# 여벌을 띄우지 않을 이유. 빈 문자열이면 띄운다.
backend_surge_reason() {
  if [ "$(container_health "$BACKEND")" != "healthy" ]; then
    echo "지금 백엔드가 정상이 아니다 — 지킬 서비스가 없다"; return
  fi
  local want have
  want="$(dc config --hash "$BACKEND" 2>/dev/null | awk '{print $NF}')"
  have="$(docker inspect -f '{{index .Config.Labels "com.docker.compose.config-hash"}}' "$BACKEND" 2>/dev/null || true)"
  if [ -n "$want" ] && [ "$want" = "$have" ]; then
    echo "백엔드가 바뀌지 않는다"; return
  fi
  # 옛 백엔드는 새 스키마를 모른다. 컬럼을 지우거나 바꾸는 마이그레이션이면 둘이 함께 떠 있는 동안 옛 쪽이 깨진다.
  # Claude 선택(사용자 미확정): 호환되는 마이그레이션인지 자동으로 가릴 수 없어, 하나라도 있으면 겹쳐 띄우지 않는다.
  if [ "${SCHEMA_UNCHANGED:-}" != 1 ]; then
    echo "새 DB 마이그레이션이 있다(또는 확인하지 못했다)"; return
  fi
  if ! backend_db_reachable; then
    echo "컨테이너 네트워크 구성이 바뀐다(또는 확인하지 못했다) — 여벌이 지금 DB 에 닿지 못한다"; return
  fi
  local limit need avail
  limit="$(sed -n 's/^BACKEND_MEM_LIMIT=//p' "$ENV_FILE" | tail -1)"
  if ! need="$(mem_mib "$limit")"; then
    echo "BACKEND_MEM_LIMIT 를 읽지 못했다(=$limit)"; return
  fi
  # 상한까지 차도 들어가야 한다 — 모자라면 커널이 가장 큰 프로세스(보통 MySQL)를 죽인다.
  avail="$(awk '$1 == "MemAvailable:" { printf "%d", $2 / 1024 }' "$MEMINFO")"
  if [ "${avail:-0}" -lt "$need" ]; then
    echo "남은 메모리 ${avail:-?}MiB < 백엔드 상한 ${need}MiB"; return
  fi
}

# 여벌이 요청에 답하나. 호스트 포트를 열지 않으므로 컨테이너 IP 로 묻는다(deploy.sh 의 중단 시간 재기).
backend_surge_answers() {
  local ip
  # 네트워크가 여럿이라 주소도 여럿이다 — 호스트에서는 어느 쪽으로든 닿으므로 첫 번째를 쓴다.
  ip="$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' "$SURGE" 2>/dev/null)" && ip="${ip%% *}" && [ -n "$ip" ] \
    && curl -s -o /dev/null --max-time 2 "http://$ip:8080/"
}

backend_surge_down() {
  docker inspect "$SURGE" >/dev/null 2>&1 || return 0
  dc --profile surge stop "$SURGE" && dc --profile surge rm -f "$SURGE" \
    || log "⚠️ 여벌 백엔드를 못 지웠다 — 'docker rm -f $SURGE' 로 지울 것(메모리를 계속 쓴다)"
}

# 0 = 여벌이 떴거나 띄울 필요가 없다. 1 = 새 이미지가 못 뜬다(본체는 그대로 서비스 중 — 배포를 멈춰야 한다).
backend_surge_up() {
  local reason
  # 앞선 배포가 중간에 끊겨 남은 여벌. 본체가 죽어 있으면 그 여벌이 서비스 중이므로 본체 교체가 끝난 뒤 지운다.
  [ "$(container_health "$BACKEND")" != "healthy" ] || backend_surge_down
  reason="$(backend_surge_reason)"
  if [ -n "$reason" ]; then
    log "백엔드를 바로 교체한다 — $reason"
    return 0
  fi
  log "여벌 백엔드를 띄운다 — 본체를 바꾸는 동안 요청을 받는다"
  if dc --profile surge up -d --no-deps "$SURGE"; then
    local deadline=$((SECONDS + SURGE_WAIT_SEC))
    while [ $SECONDS -lt $deadline ]; do
      if [ "$(container_health "$SURGE")" = "healthy" ]; then
        log "여벌 백엔드 healthy"
        return 0
      fi
      sleep 3
    done
  fi
  log "여벌 백엔드가 ${SURGE_WAIT_SEC}초 안에 healthy 가 안 됐다 — 본체는 건드리지 않았다. 여벌 로그 마지막 줄:"
  docker logs --tail 40 "$SURGE" 2>&1 || true
  backend_surge_down
  return 1
}
