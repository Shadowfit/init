#!/usr/bin/env bash
# 정기 작업(systemd 유닛)을 격리 설정이 걸린 채로 실제로 한 번씩 돌려 본다.
#
#   bash infra/host/systemd/test-units.sh
#
# 운영과 같은 것: Amazon Linux 2023 의 systemd · deploy.sh 의 설치 함수(그대로 떼어 온다) · 운영 버전 MySQL · 진짜 aws CLI.
# 가짜: AWS(요청을 받아 적기만 하는 서버) · 백엔드(지표 파일만 내주는 nginx). 이 PC·러너의 Docker 컨테이너는 건드리지 않는다.
# 못 보는 것: EC2 메타데이터로 자격 증명 받기, 재부팅 때 커널 모듈이 없는 상태에서 imds-guard 가 도는 것.
set -uo pipefail

if [ "${1:-}" != "--inside" ]; then
  export MSYS_NO_PATHCONV=1
  cd "$(dirname "${BASH_SOURCE[0]}")/../../.." || exit 1
  MYSQL="$(sed -n 's/^ *image: *\(mysql:[0-9.]*\)@.*/\1/p' docker-compose.prod.yml)"
  NGINX="$(sed -n 's/^ *image: *\(nginx:[^@]*\)@.*/\1/p' docker-compose.prod.yml)"
  NAME="unit-test-$$"
  trap 'docker rm -fv "$NAME" >/dev/null 2>&1' EXIT
  docker build -q -t shadowfit-unit-test - >/dev/null <<'DOCKERFILE' || exit 1
FROM amazonlinux:2023
RUN dnf install -yq --setopt=install_weak_deps=False systemd docker awscli-2 jq iptables-nft findutils procps-ng util-linux tar gzip diffutils python3 && dnf clean all
CMD ["/usr/sbin/init"]
DOCKERFILE
  for i in "$MYSQL" "$NGINX"; do docker image inspect "$i" >/dev/null 2>&1 || docker pull -q "$i" || exit 1; done
  docker run -d --privileged --name "$NAME" --tmpfs /run --tmpfs /tmp -v /var/lib/docker -v /mnt/shadowfit shadowfit-unit-test >/dev/null || exit 1
  tar -cf - mysql scripts infra/host docker-compose.prod.yml | docker exec -i "$NAME" sh -c 'mkdir -p /repo && tar -C /repo -xf -' || exit 1
  docker exec "$NAME" sh -c 'find /repo -type f \( -name "*.sh" -o -name "*.py" -o -name "*.service" -o -name "*.timer" -o -name "*.cnf" \) -exec sed -i "s/\r$//" {} +'
  for _ in $(seq 60); do docker exec "$NAME" docker info >/dev/null 2>&1 && break; docker exec "$NAME" systemctl start docker >/dev/null 2>&1; sleep 1; done
  docker save "$MYSQL" "$NGINX" | docker exec -i "$NAME" docker load -q >/dev/null || exit 1
  docker exec -e MYSQL_IMAGE="$MYSQL" -e NGINX_IMAGE="$NGINX" "$NAME" bash /repo/infra/host/systemd/test-units.sh --inside
  exit $?
fi

# ── 여기부터 Amazon Linux 안 ─────────────────────────────────────────────────
PASS=0; FAIL=0
check() { if [ "$2" = "$3" ]; then PASS=$((PASS+1)); echo "  ✓ $1"; else FAIL=$((FAIL+1)); echo "  ✗ $1: 기대 «$3» 실제 «$2»"; fi; }
ROOT=/opt/shadowfit REL=/repo
log() { :; }

# ── 가짜 AWS
cat > /usr/local/bin/fake-aws.py <<'PY'
import http.server, re, urllib.parse
class H(http.server.BaseHTTPRequestHandler):
    def do(self):
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        kind = self.headers.get("Content-Type") or ""
        text = urllib.parse.unquote_plus(body.decode("utf-8", "replace"))
        names = " ".join(re.findall(r"[A-Z][A-Za-z0-9]*(?:Succeeded|Shipped|Percent|Failed|Restarts|Kills|Queries)\b|Action=\w+", text)) if self.command == "POST" else ""
        with open("/var/log/fake-aws.log", "a") as f: f.write(f"{self.command} {self.path} {len(body)} {names}\n")
        cbor = "cbor" in kind
        out = b"\xa0" if cbor else b"{}" if "json" in kind else b"" if self.command == "PUT" else (
            b"<R><GetCallerIdentityResult><Account>123456789012</Account></GetCallerIdentityResult>"
            b"<PublishResult><MessageId>1</MessageId></PublishResult></R>")
        self.send_response(200)
        if cbor: self.send_header("smithy-protocol", "rpc-v2-cbor")
        self.send_header("Content-Type", kind if cbor or "json" in kind else "text/xml")
        self.send_header("ETag", '"0"'); self.send_header("Content-Length", str(len(out))); self.end_headers(); self.wfile.write(out)
    do_GET = do_PUT = do_POST = do_HEAD = do
    def log_message(self, *a): pass
http.server.ThreadingHTTPServer(("127.0.0.1", 4566), H).serve_forever()
PY
systemd-run -q --unit fake-aws python3 /usr/local/bin/fake-aws.py
sent() { grep -cE "$1" /var/log/fake-aws.log 2>/dev/null || true; }

# ── 운영과 같은 폴더·설정
mkdir -p "$ROOT" /mnt/shadowfit/mysql
cat > "$ROOT/host.env" <<'ENV'
AWS_REGION=ap-northeast-2
BACKUP_S3_URI=s3://test-backup/mysql
BACKUP_DIR=/var/backups/shadowfit
FEED_PHOTO_HOST_DIR=/mnt/shadowfit/feed-photos
REFERENCE_VIDEO_HOST_DIR=/mnt/shadowfit/reference-videos
AWS_ENDPOINT_URL=http://127.0.0.1:4566
AWS_ACCESS_KEY_ID=test
AWS_SECRET_ACCESS_KEY=test
ENV
chmod 600 "$ROOT/host.env"
umask 077   # deploy.sh 와 같다
eval "$(sed -n '/^FEED_PHOTO_HOST_DIR=\/mnt/p' "$ROOT/host.env"; sed -n '/^REFERENCE_VIDEO_HOST_DIR=\/mnt/p' "$ROOT/host.env")"
eval "$(sed -n '/^for d in "\$FEED_PHOTO_HOST_DIR"/,/^done/p' $REL/infra/host/deploy.sh)"
for d in feed-photos reference-videos; do   # 백엔드 컨테이너(10001, umask 022)가 쓴 것처럼
  setpriv --reuid 10001 --regid 10001 --clear-groups sh -c "umask 022; echo $d > /mnt/shadowfit/$d/a.jpg"; touch -d '5 minutes ago' "/mnt/shadowfit/$d/a.jpg"
done

# ── MySQL·백엔드
chmod 644 $REL/mysql/my.cnf; chmod 755 $REL $REL/mysql
docker run -d --name shadowfit-mysql -e MYSQL_ROOT_PASSWORD=test -e MYSQL_DATABASE=shadowfit -v /mnt/shadowfit/mysql:/var/lib/mysql \
  -v $REL/mysql/my.cnf:/etc/mysql/conf.d/charset.cnf:ro "$MYSQL_IMAGE" --innodb-buffer-pool-size=64M --performance-schema=ON >/dev/null || exit 1
printf 'shadowfit_outbox_failed 0.0\nshadowfit_data_rule_violations 0.0\nhttp_server_requests_seconds_count{status="200"} 5\n' > /srv/metrics; chmod 644 /srv/metrics
docker run -d --name shadowfit-backend -v /srv/metrics:/usr/share/nginx/html/actuator/prometheus:ro "$NGINX_IMAGE" \
  sh -c 'printf "server { listen 9090; listen [::]:9090; root /usr/share/nginx/html; }" > /etc/nginx/conf.d/default.conf; exec nginx -g "daemon off;"' >/dev/null || exit 1
# AI 자리 — host-metric 이 이 컨테이너의 로그에서 워커 재기동을 센다
docker run -d --name shadowfit-ai "$NGINX_IMAGE" sleep infinity >/dev/null || exit 1
# 로그의 문구가 아니라 실제 접속으로 본다. 초기화용 임시 서버는 TCP 를 안 여니 TCP 가 되면 진짜 서버이고, 작업들은 소켓으로 붙으니 소켓도 본다.
sql() { docker exec -i -e MYSQL_PWD=test shadowfit-mysql mysql "$@" -uroot -N shadowfit; }
up="" tcp=""
for _ in $(seq 240); do
  if sql -h127.0.0.1 -e "SELECT 1" >/dev/null 2>&1; then
    sql -e "SELECT 1" >/dev/null 2>&1 && { up=1; break; }
    [ -n "$tcp" ] || { tcp=1; echo "TCP 는 되는데 소켓이 아직 안 된다:"; docker exec shadowfit-mysql ls -la /var/run/mysqld/; docker logs --tail 12 shadowfit-mysql; }
  fi
  sleep 1
done
[ -n "$up" ] || { echo "MySQL 이 240번 안에 안 떴다"; docker exec shadowfit-mysql ls -la /var/run/mysqld/; docker logs --tail 30 shadowfit-mysql; exit 1; }
sql <<'SQL' || exit 1
CREATE TABLE users (id BIGINT PRIMARY KEY, created_at DATETIME, note VARCHAR(2000));
CREATE TABLE member_erasures (member_id BIGINT PRIMARY KEY, member_created_at DATETIME, erased_at DATETIME);
CREATE TABLE health_consent_withdrawals (member_id BIGINT PRIMARY KEY, withdrawn_at DATETIME);
CREATE TABLE flyway_schema_history (installed_rank INT PRIMARY KEY, version VARCHAR(50), success TINYINT);
CREATE TABLE outbox_events (aggregate_id BIGINT, event_type VARCHAR(50), status VARCHAR(20), created_at DATETIME);
CREATE TABLE exercise_sessions (member_id BIGINT, start_time DATETIME, status VARCHAR(20));
CREATE TABLE content_reports (created_at DATETIME, status VARCHAR(20));
CREATE TABLE job_runs (job_name VARCHAR(64), target_date DATE, status VARCHAR(20));
INSERT INTO users VALUES (1, '2026-01-01', REPEAT(SHA2('a', 512), 10)), (2, '2026-01-02', REPEAT(SHA2('b', 512), 10));
INSERT INTO member_erasures VALUES (9, '2026-01-01', '2026-02-01');
INSERT INTO health_consent_withdrawals VALUES (1, '2026-02-01');
INSERT INTO flyway_schema_history VALUES (1, '54', 1);
SELECT SLEEP(0.7);
SQL

# ── 설치 — deploy.sh 의 함수를 그대로 부른다
eval "$(sed -n '/^install_[a-z_]*() {/,/^}/p' $REL/infra/host/deploy.sh)"
for f in $(declare -F | awk '$3 ~ /^install_/ { print $3 }'); do
  # 먼저 도는 것이 폴더를 만들어 주는 데 기대지 않게, imds 는 규칙까지 넣어야 끝난다
  "$f" >/tmp/install.log 2>&1; check "설치: $f" $? 0 || cat /tmp/install.log
done
systemctl stop 'shadowfit-*.timer'; sleep 1
while [ -n "$(systemctl list-units --state=activating --no-legend 'shadowfit-*.service')" ]; do sleep 1; done
rm -rf /var/lib/shadowfit /var/lib/shadowfit-files /var/lib/private/shadowfit-files; : > /var/log/fake-aws.log   # 새 서버처럼

echo "── 격리한 채로 한 번씩 돌린다"
run() { # 유닛 이름, 가짜 AWS 가 받아야 할 요청(정규식)
  local before rc; before="$(sent "${2:-.}")"
  systemctl start "shadowfit-$1.service" 2>/dev/null; rc=$?
  check "$1 성공" $rc 0
  [ $rc = 0 ] || journalctl -u "shadowfit-$1.service" -n 15 --no-pager -o cat | sed 's/^/      /'
  [ -z "$2" ] || check "$1 가 AWS 로 보냈다 ($2)" "$([ "$(sent "$2")" -gt "$before" ] && echo 예)" 예
}
run backup            'PUT /test-backup/mysql/shadowfit-.*sql.gz'
check "덤프는 root 만 읽는다" "$(stat -c '%a %U' /var/backups/shadowfit/*.sql.gz)" "600 root"
run backup            'BackupSucceeded'
run binlog-ship       'PUT /test-backup/mysql/binlog/'
run erasure-export    'PUT /test-backup/mysql/erasures/member_erasures.tsv'
check "건강정보 동의 철회도 보냈다" "$(sent 'PUT /test-backup/mysql/erasures/health_withdrawals.tsv')" 1
run files-backup      'PUT /test-backup/mysql/files/feed-photos/a.jpg'
check "기준 영상도 보냈다" "$(sent 'PUT /test-backup/mysql/files/reference-videos/a.jpg')" 1
run files-backup      'FilesBackupSucceeded'
check "두 번째에는 같은 파일을 다시 안 보낸다(상태가 남는다)" "$(sent 'PUT /test-backup/mysql/files/')" 2
run restore-verify    ''
check "복원 확인 시각이 남는다" "$(grep -cE '^[0-9]+$' /var/lib/shadowfit/restore-verified.at)" 1
run host-metric       'DiskUsedPercent'
docker exec shadowfit-ai sh -c 'echo "워커 1 종료 — 이 워커만 다시 띄운다" > /proc/1/fd/1'; sleep 2   # 지표는 초 단위로 끊어 읽는다
run host-metric       'SlowQueries'
check "AI 워커 재기동을 센다" "$(journalctl -u shadowfit-host-metric.service -o cat --no-pager | grep -cE ' ai-workers=1( |$)')" 1
check "지표를 건너뛴 것이 없다" "$(journalctl -u shadowfit-host-metric.service -o cat --no-pager | grep -c 건너뛴다)" 0
check "OOM 지표(커널 기록 읽기)" "$(journalctl -u shadowfit-host-metric.service -o cat --no-pager | grep -cE ' oom=0( |$)' | awk '{print ($1 > 0)}')" 1
run outbox-metric     'OutboxFailed'
run slow-query-report 'Action=Publish'
run weekly-ops-report 'Action=Publish'
run slowlog-rotate    ''
check "느린 쿼리 기록을 돌렸다" "$(ls /mnt/shadowfit/mysql/slow.log.1 2>/dev/null | wc -l)" 1
run imds-guard        ''
check "방화벽 규칙이 있다" "$(iptables -S DOCKER-USER | grep -c SHADOWFIT-IMDS)" 1

# 진짜 dnf 로 돈다. 재부팅만 가짜 — 이 컨테이너가 꺼지면 시험도 끝난다.
mkdir -p /run/systemd/system/shadowfit-os-patch.service.d
printf '[Service]\nEnvironment="REBOOT=touch /run/rebooted"\n' > /run/systemd/system/shadowfit-os-patch.service.d/test.conf
chmod -R a+rX /run/systemd/system/shadowfit-os-patch.service.d; systemctl daemon-reload
rm -f /var/lib/shadowfit/os-patched.at
run os-patch          ''
check "OS 패치 시각이 남는다" "$(grep -cE '^[0-9]+$' /var/lib/shadowfit/os-patched.at)" 1

echo "── 실패하면 알린다"
nap() { systemctl show -p NRestarts --value "shadowfit-$1.service"; }
break_unit() { # 유닛 이름, [Service] 에 넣을 줄 — 실제 명령만 바꾸고 나머지 설정은 그대로 둔다
  local d="/run/systemd/system/shadowfit-$1.service.d"; mkdir -p "$d"; chmod 755 "$d"
  printf '[Service]\nExecStart=\nExecStartPost=\n%b\n' "$2" > "$d/break.conf"; chmod 644 "$d/break.conf"
  systemctl daemon-reload; systemctl stop "shadowfit-$1.service"; systemctl reset-failed "shadowfit-$1.service" 2>/dev/null
}
notified() { sent 'Action=Publish'; }
settle() { # 알림 유닛이 끝날 때까지
  sleep 1
  for _ in $(seq 30); do [ -n "$(systemctl list-units --state=activating --no-legend 'shadowfit-job-failed@*')" ] || return; sleep 1; done
}
rm -rf /var/lib/shadowfit/job-failed
JOBS="$(cd $REL/infra/host/systemd && ls shadowfit-*.service | grep -v '@' | sed 's/^shadowfit-//; s/\.service$//')"
for u in $JOBS; do
  break_unit "$u" 'ExecStart=/bin/false\nRestartSec=100ms'
  before="$(notified)"
  # 5분마다 도는 작업은 세 번째부터 알린다
  times=1; case "$u" in erasure-export|host-metric) times=3 ;; esac
  for _ in $(seq $times); do systemctl start "shadowfit-$u.service" 2>/dev/null; settle; done
  # 다시 하는 작업(Restart=on-failure)은 다섯 번을 다 쓴 뒤에 실패가 된다
  for _ in $(seq 20); do [ "$(systemctl is-failed "shadowfit-$u.service")" = failed ] && break; sleep 0.5; done; settle
  case "$u" in
    backup|binlog-ship|files-backup|restore-verify|os-patch|outbox-metric) want=0 ;;   # CloudWatch 알람이 맡는다
    *) want=1 ;;
  esac
  check "$u 실패 → 알림 $want 번 (다시 한 횟수 $(nap "$u"))" "$(( $(notified) - before ))" "$want"
done
break_unit weekly-ops-report 'ExecStart=/bin/sleep 60\nTimeoutStartSec=1\nRestart=no'
rm -rf /var/lib/shadowfit/job-failed; before="$(notified)"
systemctl start shadowfit-weekly-ops-report.service 2>/dev/null; settle
check "멈춘 작업을 제한 시간에 끊고 알린다" "$(systemctl show -p Result --value shadowfit-weekly-ops-report.service) $(( $(notified) - before ))" "timeout 1"

echo "── 백업이 도는 동안에는 복원 확인·OS 패치가 기다린다"
break_unit backup 'ExecStart=/bin/sleep 4'
for u in restore-verify os-patch; do break_unit "$u" 'ExecStart=/bin/sh -c "systemctl show -p ActiveState --value shadowfit-backup.service"'; done
systemctl start --no-block shadowfit-backup.service; sleep 1
systemctl start shadowfit-restore-verify.service shadowfit-os-patch.service
for u in restore-verify os-patch; do check "$u" "$(journalctl -u "shadowfit-$u.service" -o cat --no-pager | grep -E '^(active|activating|inactive|failed)$' | tail -1)" inactive; done
rm -f /run/systemd/system/shadowfit-*.service.d/break.conf; systemctl daemon-reload; systemctl reset-failed

echo "── 격리 안에서 못 하는 것 (os-patch 는 격리하지 않아 뺀다)"
mkdir -p /root/secret && echo x > /root/secret/key
cat > /usr/local/bin/probe <<'PROBE'
#!/bin/bash
r() { "$@" >/dev/null 2>&1 && echo 됨 || echo 안됨; }
echo "PROBE uid0=$([ "$(id -u)" = 0 ] && echo 예 || echo 아니오) etc쓰기=$(r touch /etc/probe) 스크립트쓰기=$(r touch /opt/shadowfit/probe) 사진쓰기=$(r touch /mnt/shadowfit/feed-photos/probe) root폴더=$(r cat /root/secret/key) 비밀값=$(r cat /opt/shadowfit/host.env) 도커=$(r docker ps) cap=$(awk '/CapEff/{print $2}' /proc/self/status)"
PROBE
chmod 755 /usr/local/bin/probe
CONFINED="$(echo "$JOBS" | grep -v os-patch) job-failed@probe"   # 알림 유닛은 이름을 붙여야 뜬다
for u in $CONFINED; do
  d="/run/systemd/system/shadowfit-$u.service.d"; mkdir -p "$d"; chmod 755 "$d"
  printf '[Service]\nExecStart=\nExecStartPost=\nExecStart=/usr/local/bin/probe\n' > "$d/probe.conf"; chmod 644 "$d/probe.conf"
done
systemctl daemon-reload
for u in $CONFINED; do
  systemctl restart "shadowfit-$u.service"; sleep 0.3
  got="$(journalctl -u "shadowfit-$u.service" -o cat --no-pager | sed -n 's/^PROBE //p' | tail -1)"
  case "$u" in
    files-backup)   want="uid0=아니오 etc쓰기=안됨 스크립트쓰기=안됨 사진쓰기=안됨 root폴더=안됨 비밀값=안됨 도커=안됨 cap=0000000000000000" ;;
    binlog-ship)    want="uid0=예 etc쓰기=안됨 스크립트쓰기=안됨 사진쓰기=안됨 root폴더=안됨 비밀값=됨 도커=됨 cap=0000000000000004" ;;
    slowlog-rotate) want="uid0=예 etc쓰기=안됨 스크립트쓰기=안됨 사진쓰기=안됨 root폴더=안됨 비밀값=됨 도커=됨 cap=0000000000000002" ;;
    imds-guard)     want="uid0=예 etc쓰기=안됨 스크립트쓰기=안됨 사진쓰기=안됨 root폴더=안됨 비밀값=됨 도커=됨 cap=0000000000001000" ;;
    *)              want="uid0=예 etc쓰기=안됨 스크립트쓰기=안됨 사진쓰기=안됨 root폴더=안됨 비밀값=됨 도커=됨 cap=0000000000000000" ;;
  esac
  check "$u" "$got" "$want"
done

echo "── systemd-analyze security (낮을수록 좁다)"
systemd-analyze security --no-pager 'shadowfit-*.service' 2>/dev/null | grep shadowfit || for u in $REL/infra/host/systemd/shadowfit-*.service; do systemd-analyze security --no-pager "$(basename "$u")" | tail -1; done
echo "통과 $PASS · 실패 $FAIL"
[ "$FAIL" -eq 0 ]
