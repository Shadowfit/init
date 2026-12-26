#!/usr/bin/env bash
# files-backup.sh · files-restore.sh · pre-migration-backup.sh · verify-latest-dump.sh 시험.
#   bash scripts/backup/test-backup-bundle.sh      필요한 것: docker(mysql:8.4.13)·python. 끝나면 컨테이너·이미지·임시 폴더를 지운다.
# 실제 MySQL 과 가짜 aws(로컬 폴더에 복사)로 돈다. 보지 못하는 것: 실제 S3 권한·수명 주기, systemd 타이머.
set -euo pipefail
export MSYS_NO_PATHCONV=1
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
C="bundle-test-$$"; V="bundle-verify-$$"; IMG="bundle-test-img-$$"
WORK="$(mktemp -d)"
PASS=0; FAIL=0
cleanup() { docker rm -f -v "$C" "$V" >/dev/null 2>&1 || true; docker rmi -f "$IMG:new" "$IMG:same" "$IMG:empty" "$IMG:oldsame" "$IMG:oldnew" >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT
ok()  { PASS=$((PASS + 1)); printf '  ✓ %s\n' "$1"; }
bad() { FAIL=$((FAIL + 1)); printf '  ✗ %s\n' "$1"; }
check() { local n="$1"; shift; if "$@" >/dev/null 2>&1; then ok "$n"; else bad "$n"; fi; }
q() { docker exec -i "$C" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot -N -B "$@"' sh "$@"; }
PY="$(command -v python3 || true)"; "${PY:-false}" -c '' 2>/dev/null || PY="$(command -v python)"

# MySQL 은 뒤에서 뜨게 두고, 그동안 DB 가 필요 없는 파일 반출부터 본다
docker run -d --name "$C" -e MYSQL_ROOT_PASSWORD=testpw -e MYSQL_DATABASE=shadowfit mysql:8.4.13 >/dev/null

mkdir -p "$WORK/bin" "$WORK/s3" "$WORK/photos" "$WORK/videos/7"
cat > "$WORK/bin/aws" <<'EOT'
#!/usr/bin/env bash
# aws s3 cp <로컬> s3://버킷/경로 [--recursive …] → $FAKE_DIR/s3/버킷/경로
[ "$1 $2" = "s3 cp" ] || exit 2
[ -f "$FAKE_DIR/aws_fail" ] && exit 1
dst="$FAKE_DIR/s3/${4#s3://}"
case " $* " in
  *" --recursive "*) mkdir -p "$dst"; cp -rL "$3." "$dst"; (cd "$3" && find . ! -type d | sed "s|^\./||") >> "$FAKE_DIR/aws.log" ;;
  *) mkdir -p "$(dirname "$dst")"; cp "$3" "$dst"; echo "$4" >> "$FAKE_DIR/aws.log" ;;
esac
EOT
chmod +x "$WORK/bin/aws"
export FAKE_DIR="$WORK"
P1=11111111-1111-4111-8111-111111111111.jpg; P2=22222222-2222-4222-8222-222222222222.png
P3=33333333-3333-4333-8333-333333333333.jpg; V1=7/44444444-4444-4444-8444-444444444444.mp4
T0=1800000000; DAY=86400
put() { printf '%s' "$2" > "$1"; touch -d "@$3" "$1"; }
ship() { # ship <시각>
  : > "$WORK/aws.log"
  PATH="$WORK/bin:$PATH" BACKUP_S3_URI=s3://bk/mysql FEED_PHOTO_HOST_DIR="${PHOTOS:-$WORK/photos}" REFERENCE_VIDEO_HOST_DIR="$WORK/videos" \
    STATE_DIR="$WORK/state" NOW="$1" bash "$HERE/files-backup.sh" > "$WORK/ship.out" 2>&1
}
sent() { sort "$WORK/aws.log" | tr '\n' ' ' | sed 's/ $//'; }
S3F="$WORK/s3/bk/mysql/files"

echo "1. 파일 반출"
put "$WORK/photos/$P1" one $((T0 - 1000)); put "$WORK/photos/$P2" two $((T0 - 10)); put "$WORK/videos/$V1" vid $((T0 - 1000))
ship $T0 || bad "반출 실패: $(cat "$WORK/ship.out")"
[ "$(sent)" = "$P1 $V1" ] && ok "사진·영상을 올리고, 방금(60초 안) 쓴 파일은 미룬다" || bad "올린 것: $(sent)"
check "내용이 같다(하위 폴더 포함)" cmp "$WORK/videos/$V1" "$S3F/reference-videos/$V1"
ship $((T0 + 300)); [ "$(sent)" = "$P2" ] && ok "미룬 파일만 다음에 올린다" || bad "올린 것: $(sent)"
ship $((T0 + 600)); [ -z "$(sent)" ] && ok "바뀐 게 없으면 올리지 않는다" || bad "또 올렸다: $(sent)"
put "$WORK/photos/$P1" ONE-changed $((T0 + 700)); ship $((T0 + 900))
[ "$(sent)" = "$P1" ] && ok "바뀐 파일은 다시 올린다" || bad "올린 것: $(sent)"
ship $((T0 + 300 + 15 * DAY - 1)); [ "$(sent)" = "$V1" ] && ok "15일이 된 것만 다시 올린다(버킷 30일 만료 전)" || bad "올린 것: $(sent)"
rm "$WORK/photos/$P2"; ship $((T0 + 16 * DAY))
[ "$(sent)" = "$P1" ] && ok "지운 파일은 다시 올리지 않는다(S3 에서 저절로 만료)" || bad "올린 것: $(sent)"
check "지운 파일은 기록에서도 빠진다" sh -c "! grep -q $P2 '$WORK/state/files-backup.feed-photos'"
put "$WORK/photos/$P3" three $((T0 + 16 * DAY)); touch "$WORK/aws_fail"
if ship $((T0 + 16 * DAY + 300)); then bad "업로드 실패인데 성공"; else ok "업로드 실패면 종료 코드 1"; fi
rm "$WORK/aws_fail"; ship $((T0 + 16 * DAY + 600))
[ "$(sent)" = "$P3" ] && ok "실패한 것은 다음에 다시 올린다" || bad "올린 것: $(sent)"
if PHOTOS="$WORK/none" ship $((T0 + 17 * DAY)); then bad "폴더가 없는데 성공"; else ok "폴더가 없으면(볼륨 안 붙음) 실패"; fi

echo "MySQL 기다림..."
for _ in $(seq 1 90); do docker logs "$C" 2>&1 | grep -qE "ready for connections.*port: 3306" && break; sleep 2; done
q shadowfit -e "
CREATE TABLE users (id BIGINT PRIMARY KEY, created_at TIMESTAMP NULL);
INSERT INTO users VALUES (1, NOW() - INTERVAL 2 DAY), (2, NOW() - INTERVAL 1 DAY);
CREATE TABLE exercises (id BIGINT PRIMARY KEY, reference_video_path VARCHAR(500) NULL);
INSERT INTO exercises VALUES (7, '$V1'), (8, NULL), (9, '../../etc/passwd');
CREATE TABLE group_events (id BIGINT PRIMARY KEY, payload TEXT NOT NULL);
INSERT INTO group_events VALUES (1, '{\"photoUrl\":\"/feed-photos/$P1\"}'), (2, '{\"photoUrl\":null}'), (3, 'broken'),
  (4, '{\"photoUrl\":\"/feed-photos/55555555-5555-4555-8555-555555555555.jpg\"}'), (5, '{\"caption\":\"/feed-photos/$P3\"}');
CREATE TABLE flyway_schema_history (installed_rank INT PRIMARY KEY, version VARCHAR(50), type VARCHAR(20), description VARCHAR(200), success TINYINT(1));
INSERT INTO flyway_schema_history VALUES (1,'1','SQL','baseline',1),(2,'2','SQL','two',1);"
export MYSQL_CONTAINER="$C"

echo "2. 파일 되돌리기"
mkdir -p "$WORK/rp" "$WORK/rv"
rest() { FILES_OWNER="" FEED_PHOTO_HOST_DIR="$WORK/rp" REFERENCE_VIDEO_HOST_DIR="$WORK/rv" bash "$HERE/files-restore.sh" "$S3F" > "$WORK/rest.out" 2>&1; }
rest || bad "되돌리기 실패: $(cat "$WORK/rest.out")"
check "글이 가리키는 사진을 되돌린다" cmp "$WORK/photos/$P1" "$WORK/rp/$P1"
check "기준 영상을 되돌린다" cmp "$WORK/videos/$V1" "$WORK/rv/$V1"
[ "$(ls "$WORK/rp")" = "$P1" ] && ok "가리키는 글이 없는 사진은 되돌리지 않는다(지운 글·탈퇴 회원, 캡션 속 경로)" || bad "되돌린 것: $(ls "$WORK/rp")"
check "사본에 없는 사진은 이름을 알린다" grep -q "사본에 없다 — 55555555" "$WORK/rest.out"
check "형식이 다른 경로(../)는 건너뛴다" grep -q "형식이 다른 경로" "$WORK/rest.out"
echo keep > "$WORK/rp/$P1"; rest; [ "$(cat "$WORK/rp/$P1")" = keep ] && ok "이미 있는 파일은 덮지 않는다" || bad "덮어썼다"

echo "3. 마이그레이션 직전 백업"
image() { # image <태그> <마이그레이션 파일 이름…>   JAR_ROOT: jar 안의 클래스 위치(지금 이미지는 맨 위, 옛 이미지는 BOOT-INF/classes/)
  local tag="$1"; shift; mkdir -p "$WORK/img"
  (cd "$WORK/img" && "$PY" - app.jar "${JAR_ROOT:-}" "$@") <<'PYEOF'
import sys, zipfile
with zipfile.ZipFile(sys.argv[1], "w") as z:
    z.writestr(sys.argv[2] + "application.yml", "")
    for n in sys.argv[3:]: z.writestr(sys.argv[2] + "db/migration/" + n, "select 1;")
PYEOF
  printf 'FROM mysql:8.4.13\nCOPY app.jar /app/app.jar\n' > "$WORK/img/Dockerfile"
  (cd "$WORK/img" && docker build -q -t "$IMG:$tag" . >/dev/null)
}
image same V1__baseline.sql V2__two.sql; image new V1__baseline.sql V2__two.sql V3__three.sql V10__ten.sql; image empty
JAR_ROOT=BOOT-INF/classes/ image oldsame V1__baseline.sql V2__two.sql; JAR_ROOT=BOOT-INF/classes/ image oldnew V1__baseline.sql V2__two.sql V3__three.sql
pre() { rm -rf "$WORK/bk"; PYTHON="$PY" BACKUP_DIR="$WORK/bk" BACKUP_MIN_BYTES=100 bash "$HERE/pre-migration-backup.sh" "$@" > "$WORK/pre.out" 2>&1; }
dumps() { ls "$WORK/bk"/*.sql.gz 2>/dev/null | wc -l | tr -d ' '; }
pre "$IMG:same" && [ "$(dumps)" = 0 ] && ok "새 마이그레이션이 없으면 뜨지 않는다" || bad "$(cat "$WORK/pre.out")"
pre "$IMG:new" && [ "$(dumps)" = 1 ] && grep -q "V3 V10 " "$WORK/pre.out" && ok "있으면 먼저 뜨고 무엇인지 남긴다" || bad "$(cat "$WORK/pre.out")"
pre "$IMG:oldsame" && [ "$(dumps)" = 0 ] && ok "라이브러리를 나누기 전 이미지(BOOT-INF)도 읽는다 — 새것 없음" || bad "$(cat "$WORK/pre.out")"
pre "$IMG:oldnew" && [ "$(dumps)" = 1 ] && grep -q "마이그레이션: V3 " "$WORK/pre.out" && ok "라이브러리를 나누기 전 이미지도 읽는다 — 새것 있음" || bad "$(cat "$WORK/pre.out")"
pre "$IMG:empty" && [ "$(dumps)" = 1 ] && ok "목록을 못 읽으면 뜬다" || bad "$(cat "$WORK/pre.out")"
if BACKUP_KEEP=abc pre "$IMG:new"; then bad "백업이 실패했는데 통과"; else ok "백업이 실패하면 종료 코드 1(배포 중단)"; fi
touch "$WORK/aws_fail"
PATH="$WORK/bin:$PATH" BACKUP_S3_URI=s3://bk/mysql pre "$IMG:new" && grep -q "호스트에만 있다" "$WORK/pre.out" && ok "S3 전송만 실패하면 알리고 통과" || bad "$(cat "$WORK/pre.out")"
rm "$WORK/aws_fail"
MYSQL_CONTAINER=no-such-container-xyz pre "$IMG:new" && [ "$(dumps)" = 0 ] && ok "MySQL 이 없으면(첫 배포) 막지 않는다" || bad "$(cat "$WORK/pre.out")"
MYSQL_DATABASE=nodb pre "$IMG:new" && [ "$(dumps)" = 0 ] && ok "Flyway 기록이 없는 DB(첫 배포)는 건너뛴다" || bad "$(cat "$WORK/pre.out")"
[ -z "$(docker ps -aq --filter "ancestor=$IMG:new")" ] && ok "목록을 읽으려 만든 컨테이너를 지운다" || bad "컨테이너가 남았다"

echo "4. 덤프 복원 확인"
pre "$IMG:new"   # 덤프 하나를 만든다
verify() { rm -f "$WORK/vstate/restore-verified.at"; BACKUP_DIR="${1:-$WORK/bk}" STATE_DIR="$WORK/vstate" VERIFY_CONTAINER="$V" VERIFY_CPUS=2 bash "$HERE/verify-latest-dump.sh" > "$WORK/v.out" 2>&1; }
verify && [ -s "$WORK/vstate/restore-verified.at" ] && ok "부어지면 확인 시각을 남긴다: $(tail -1 "$WORK/v.out")" || bad "$(tail -5 "$WORK/v.out")"
[ -z "$(docker ps -aq --filter "name=$V")" ] && ok "일회용 MySQL 을 지운다" || bad "일회용 컨테이너가 남았다"
check "운영 DB 에 임시 DB 를 만들지 않는다" test "$(q -e "SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name LIKE 'restore_verify_%'")" = 0
# 덤프에 없는 «옛 회원» 과 테이블 = 덤프가 불완전한 모양
q shadowfit -e "INSERT INTO users VALUES (3, NOW() - INTERVAL 3 DAY)"
if verify; then bad "회원이 빠진 덤프를 통과시켰다"; else grep -q "덤프가 불완전하다" "$WORK/v.out" && [ ! -e "$WORK/vstate/restore-verified.at" ] && ok "덤프 전에 가입한 회원이 빠지면 실패" || bad "$(tail -3 "$WORK/v.out")"; fi
q shadowfit -e "DELETE FROM users WHERE id=3; CREATE TABLE extra (id INT PRIMARY KEY)"
if verify; then bad "테이블이 빠진 덤프를 통과시켰다"; else grep -q "덤프에 없다: extra" "$WORK/v.out" && ok "운영에 있는 테이블이 빠지면 실패" || bad "$(tail -3 "$WORK/v.out")"; fi
if verify "$WORK/none"; then bad "덤프가 없는데 성공"; else ok "덤프가 없으면 실패"; fi

echo; echo "통과 $PASS, 실패 $FAIL"; [ "$FAIL" -eq 0 ]
