#!/usr/bin/env bash
# AWS 가 «호출이 너무 많음» 을 돌려줄 때 백업·배포·알림이 어떻게 되는지 본다(#1521).   bash infra/host/test-aws-throttle.sh
# AWS·docker 없이 돈다. aws CLI 와 python 이 있으면 CLI 자체의 재시도 횟수도 센다(가짜 로컬 서버).
set -uo pipefail
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
WORK="$(mktemp -d)"
server=""
trap '[ -z "$server" ] || kill "$server" 2>/dev/null; rm -rf "$WORK"' EXIT
PASS=0; FAIL=0
ok()  { PASS=$((PASS + 1)); printf '  ✓ %s\n' "$1"; }
bad() { FAIL=$((FAIL + 1)); printf '  ✗ %s\n' "$1"; [ -f "$WORK/out" ] && tail -8 "$WORK/out" | sed 's/^/      /'; }
check() { local name="$1"; shift; if "$@" >/dev/null 2>&1; then ok "$name"; else bad "$name"; fi; }

echo "AWS CLI 자체의 재시도"
# Windows 의 python3 는 이름만 있고 안 돌 수 있어 돌려 보고 고른다.
py=""
for c in python3 python; do "$c" -c 'import http.server' >/dev/null 2>&1 && { py="$c"; break; }; done
if command -v aws >/dev/null 2>&1 && [ -n "$py" ]; then
  cat > "$WORK/throttle.py" <<'PY'
import http.server, sys
class H(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        self.rfile.read(int(self.headers.get("content-length", 0)))
        open(sys.argv[2], "a").write("x")
        body = b'{"__type":"ThrottlingException","message":"Rate exceeded"}'
        self.send_response(400)
        self.send_header("content-type", "application/x-amz-json-1.1")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def log_message(self, *a): pass
s = http.server.HTTPServer(("127.0.0.1", 0), H)
open(sys.argv[1], "w").write(str(s.server_port))
s.serve_forever()
PY
  (cd "$WORK" && exec "$py" -I throttle.py port hits) & server=$!
  for _ in $(seq 1 50); do [ -s "$WORK/port" ] && break; sleep 0.1; done
  # 사용자 설정과 진짜 자격을 쓰지 않는다
  env -u AWS_PROFILE -u AWS_SESSION_TOKEN -u AWS_MAX_ATTEMPTS -u AWS_RETRY_MODE \
    AWS_CONFIG_FILE=/dev/null AWS_SHARED_CREDENTIALS_FILE=/dev/null \
    AWS_ACCESS_KEY_ID=fake AWS_SECRET_ACCESS_KEY=fake \
    aws ssm get-parameters-by-path --path /x --region ap-northeast-2 \
      --endpoint-url "http://127.0.0.1:$(cat "$WORK/port")" >"$WORK/out" 2>&1
  code=$?
  hits="$(wc -c < "$WORK/hits" | tr -d ' ')"
  check "CLI 는 $hits 번 불러 본 뒤 실패한다(한 번으로 끝나지 않는다)" test "$code" -ne 0 -a "$hits" -gt 1
  kill "$server" 2>/dev/null; server=""
else
  echo "  (건너뜀: aws 나 python 이 없다)"
fi

# 아래부터는 «CLI 의 재시도까지 다 쓴 뒤» 를 흉내 낸다. THROTTLE 에 적은 글자가 든 호출만 실패한다.
mkdir -p "$WORK/bin"
cat > "$WORK/bin/aws" <<'SH'
#!/usr/bin/env bash
echo "$*" >> "$FAKE/aws.log"
if [ -n "${THROTTLE:-}" ] && [[ "$*" == *"$THROTTLE"* ]]; then
  echo "An error occurred (ThrottlingException): Rate exceeded" >&2; exit 254
fi
case "$*" in
  "s3 cp s3://"*/tmp/bundle.tgz*) cp "$FAKE/bundle.tgz" /tmp/bundle.tgz ;;
esac
exit 0
SH
cat > "$WORK/bin/docker" <<'SH'
#!/usr/bin/env bash
echo "$*" >> "$FAKE/docker.log"
case "$1" in
  inspect) echo true ;;
  exec) printf -- '-- fake dump\nSELECT 1;\n-- Dump completed\n' ;;
esac
SH
printf '#!/bin/sh\nexit 0\n' > "$WORK/bin/flock"
printf '#!/bin/sh\nexit 0\n' > "$WORK/bin/mountpoint"
chmod +x "$WORK/bin/"*
export FAKE="$WORK" PATH="$WORK/bin:$PATH"
tar -czf "$WORK/bundle.tgz" -T /dev/null   # 빈 번들 — 풀리기만 하면 된다

echo "백업"
B="$WORK/backups"
THROTTLE="s3 cp" BACKUP_DIR="$B" BACKUP_MIN_BYTES=1 BACKUP_S3_URI=s3://example/x \
  bash "$REPO/scripts/backup/mysql-backup.sh" >"$WORK/out" 2>&1
check "S3 올리기가 막히면 종료 코드 3 — 유닛이 실패로 남아 다시 돈다" test $? -eq 3
check "덤프는 서버에 남는다" test -n "$(ls "$B"/shadowfit-*.sql.gz 2>/dev/null)"
sleep 1
BACKUP_DIR="$B" BACKUP_MIN_BYTES=1 BACKUP_S3_URI=s3://example/x \
  bash "$REPO/scripts/backup/mysql-backup.sh" >"$WORK/out" 2>&1
check "풀린 뒤 다시 돌면 성공한다" test $? -eq 0
check "백업 유닛은 실패하면 다시 시도한다" grep -qx 'Restart=on-failure' "$HERE/systemd/shadowfit-backup.service"

echo "배포"
# deploy.sh 는 /opt/shadowfit 이 고정이라 사본의 ROOT 만 바꿔 돌린다.
R="$WORK/root"; mkdir -p "$R"
sed "s|^ROOT=/opt/shadowfit$|ROOT=$R|" "$HERE/deploy.sh" > "$WORK/deploy.sh"
check "ROOT 를 바꿨다(안 바뀌면 이 시험은 무효)" grep -qx "ROOT=$R" "$WORK/deploy.sh"
printf 'AWS_REGION=ap-northeast-2\nDEPLOY_BUCKET=example\nSSM_PREFIX=/x\n' > "$R/host.env"
printf 'CUR_BACKEND_TAG=sha-old\nCUR_AI_TAG=sha-old\n' > "$R/state.env"
echo 'OLD=1' > "$R/.env"
before="$(cat "$R/state.env" "$R/.env")"
deploy() { : > "$WORK/docker.log"; THROTTLE="$1" bash "$WORK/deploy.sh" releases/t.tgz sha-new sha-new >"$WORK/out" 2>&1; }
untouched() { [ ! -s "$WORK/docker.log" ] && [ "$(cat "$R/state.env" "$R/.env")" = "$before" ]; }
for call in "s3 cp" "ssm get-parameters-by-path"; do
  : > "$WORK/aws.log"
  deploy "$call"; code=$?
  check "«$call» 이 막히면 배포가 실패로 끝난다" test "$code" -ne 0
  check "  그때 컨테이너·태그·.env 는 그대로다" untouched
  check "  배포 스크립트는 스스로 다시 부르지 않는다" test "$(grep -c -- "$call" "$WORK/aws.log")" -eq 1
done
rm -f /tmp/bundle.tgz

echo "정기 작업 실패 알림"
THROTTLE="sns publish" AWS_REGION=ap-northeast-2 ALERT_TOPIC_ARN=arn:aws:sns:x:0:t STATE_DIR="$WORK/state" \
  bash "$HERE/alarm/notify-job-failed.sh" shadowfit-backup >"$WORK/out" 2>&1
check "알림 보내기가 막히면 실패로 끝난다" test $? -ne 0
check "«보냈음» 으로 적지 않는다" test ! -e "$WORK/state/job-failed/shadowfit-backup.sent"

echo
echo "$PASS 통과, $FAIL 실패"
[ "$FAIL" -eq 0 ]
