#!/usr/bin/env bash
# 배포할 백엔드 이미지에 아직 적용 안 된 Flyway 마이그레이션이 있으면, 배포 직전에 백업을 뜬다 — deploy.sh 가 부른다.
#
#   pre-migration-backup.sh <backend 이미지>
#
# 왜: deploy.sh 의 롤백은 이미지만 되돌린다. 마이그레이션이 데이터를 망가뜨리면 되돌릴 곳은 백업뿐인데, 일일 덤프(03:10)만으로는
#     binlog 재생에 기대야 한다. 직전 덤프가 있으면 그 지점으로 바로 돌아간다.
# 어떻게: 레포의 파일 목록이 아니라 **배포할 이미지의 app.jar** 를 연다 — 번들은 main 에서 만들어 이미지보다 앞설 수 있다.
#     목록을 못 읽으면 «없다» 고 보지 않고 백업을 뜬다.
# DB 가 아직 없으면(첫 배포·MySQL 이 안 떠 있음) 뜰 것이 없어 건너뛴다. MySQL 이 죽어 있는 호스트를 살리는 배포를 막지 않기 위해서다.
#
# Claude 선택(사용자 미확정): 백업이 실패하면 1 로 끝나 배포를 멈춘다(아직 아무것도 안 바뀐 때다). S3 전송만 실패한 것(코드 3)은
#     통과시킨다 — 마이그레이션 사고에 쓸 것은 호스트의 덤프이고, 호스트를 잃는 경우는 일일 덤프·binlog 가 맡는다.
#
# SCHEMA_UNCHANGED_FILE 을 주면 «새 마이그레이션이 없다» 고 확인했을 때만 그 파일에 1 을 쓴다(백엔드를 겹쳐 띄워도 되는지, deploy.sh).
#
# 환경변수: MYSQL_CONTAINER · MYSQL_DATABASE · BACKUP_* (mysql-backup.sh 와 같다)
# 종료 코드: 0 백업했거나 필요 없다 · 1 필요한데 못 떴다
set -euo pipefail
export MSYS_NO_PATHCONV=1

IMAGE="${1:?backend 이미지가 필요하다}"
CONTAINER="${MYSQL_CONTAINER:-shadowfit-mysql}"
DB="${MYSQL_DATABASE:-shadowfit}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PYTHON="${PYTHON:-python3}"
log() { echo "[pre-migration] $*"; }
case "$DB" in *[!A-Za-z0-9_]*|'') log "MYSQL_DATABASE 에는 영문·숫자·_ 만 쓸 수 있다(=$DB)" >&2; exit 1;; esac

sql() { docker exec "$CONTAINER" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot -N -B -e "$1"' sh "$1"; }

if [ "$(docker inspect -f '{{.State.Running}}' "$CONTAINER" 2>/dev/null || true)" != "true" ]; then
  log "⚠️ $CONTAINER 가 떠 있지 않다 — 백업 없이 진행한다"
  exit 0
fi

WORK="$(mktemp -d)"
cid=""
cleanup() { [ -z "$cid" ] || docker rm -f "$cid" >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT

backup() {
  local rc=0
  bash "$HERE/mysql-backup.sh" || rc=$?
  case "$rc" in
    0) log "배포 직전 백업 완료" ;;
    3) log "⚠️ 배포 직전 백업은 호스트에만 있다(S3 전송 실패) — 진행한다" ;;
    *) log "배포 직전 백업 실패(코드 $rc) — 마이그레이션을 적용하지 않도록 배포를 멈춘다" >&2; exit 1 ;;
  esac
}

if ! has="$(sql "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$DB' AND table_name='flyway_schema_history'")"; then
  log "MySQL 에 물어보지 못했다 — 필요한지 알 수 없어 백업부터 뜬다"
  backup; exit 0
fi
if [ "$has" != "1" ]; then
  log "'$DB' 에 적용된 마이그레이션이 없다(첫 배포) — 뜰 것이 없다"
  exit 0
fi

pending=""
if cid="$(docker create "$IMAGE" 2>"$WORK/err")" \
   && docker cp "$cid:/app/app.jar" - > "$WORK/jar.tar" 2>>"$WORK/err" \
   && sql "SELECT version, type FROM $DB.flyway_schema_history WHERE success=1 AND version IS NOT NULL" > "$WORK/applied" \
   && pending="$(cd "$WORK" && "$PYTHON" - jar.tar applied 2>>"$WORK/err" <<'PY'
import io, re, sys, tarfile, zipfile
key = lambda v: tuple(int(x) for x in re.split(r"[._]", v))
def norm(v):  # 1 == 1.0 (Flyway 와 같게 뒤의 0 을 뗀다)
    k = key(v)
    while len(k) > 1 and k[-1] == 0: k = k[:-1]
    return k
with tarfile.open(sys.argv[1]) as t:
    jar = zipfile.ZipFile(io.BytesIO(t.extractfile("app.jar").read()))
found = {}
for n in jar.namelist():
    # 옛 이미지의 jar 는 BOOT-INF/classes/ 아래, 라이브러리를 나눈 지금 이미지의 jar 는 맨 위에 둔다(backend/Dockerfile). 롤백 때는 옛 것도 온다.
    m = re.search(r"(?:^|/)db/migration/V([0-9]+(?:[._][0-9]+)*)__[^/]*\.sql$", n)
    if m: found[norm(m.group(1))] = m.group(1)
if not found: sys.exit("이미지에서 마이그레이션을 하나도 못 찾았다")
applied, base = set(), None
for line in open(sys.argv[2], encoding="utf-8"):
    v, typ = line.split()
    applied.add(norm(v))
    if typ == "BASELINE": base = norm(v)
print(" ".join("V" + found[k] for k in sorted(found) if k not in applied and (base is None or k > base)))
PY
)"; then
  if [ -z "$pending" ]; then
    log "새 마이그레이션 없음 — 백업을 뜨지 않는다"
    [ -z "${SCHEMA_UNCHANGED_FILE:-}" ] || echo 1 > "$SCHEMA_UNCHANGED_FILE"
    exit 0
  fi
  log "적용될 마이그레이션: $pending — 먼저 백업한다"
else
  log "이미지의 마이그레이션 목록을 읽지 못했다($(tail -1 "$WORK/err" | cut -c1-200)) — 있다고 보고 백업한다"
fi
backup
