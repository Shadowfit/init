#!/usr/bin/env bash
# A3 자동 롤백 (이슈 1196) — 시험용 EC2 한 대에서 root 로 돌린다. 운영 호스트에서 돌리면 안 된다(/opt/shadowfit 을 지운다).
#   rig.sh setup | run <팔> <판> | all <팔>...(팔마다 3판) | stop(띄운 것과 타이머를 치운다)
# 재는 것은 저장소의 infra/host/deploy.sh 를 **고치지 않은 그대로** 다. 바꾼 것은 둘레뿐이다:
#   aws → fake-aws.py · 이미지 저장소 → 서버 안 registry · compose 의 로그 드라이버 awslogs → json-file(권한이 없어서) · 도메인 localhost
# 팔(모두 정상 버전 good1 이 떠 있는 상태에서 배포한다)
#     good     정상 버전 good2 — 대조군
#     nostart  백엔드가 켜지자마자 끝난다
#     flow     백엔드 /actuator/health 는 정상인데 AI 주소가 틀려 운동 세션을 못 시작한다
#     ainostart  AI 서버가 켜지자마자 끝난다 (AI 는 겹쳐 띄우지 않는다)
#     migflow  flow + 새 마이그레이션 하나 (스키마는 되돌리지 않는다)
# Claude 선택(사용자 미확정): 이슈의 두 고장에 ainostart·migflow 를 더한 것, 3판, 앞뒤 관찰 20초.
set -euo pipefail; export PATH=/usr/local/bin:$PATH  # sudo 의 PATH 에는 /usr/local/bin 이 없다 — 대역 aws 가 먼저 잡혀야 한다
HERE=$(cd "$(dirname "$0")" && pwd); W=/root/a3; REPO=/root/init; OUT=${OUT:-$W/out}; R=localhost:5000/init
C="shadowfit-backend shadowfit-backend-surge shadowfit-ai shadowfit-mysql"
# 이 스크립트는 /mnt/shadowfit 을 지운다. 어느 서버인지 확실하지 않으면(조회 실패·빈 값·형식이 다름) 멈춘다.
: "${PROD_INSTANCE_ID:?운영 서버의 인스턴스 ID 를 넣는다 — 거기서 돌면 멈추려고}"
is_id(){ [[ $1 =~ ^i-[0-9a-f]{8,17}$ ]]; }
is_id "$PROD_INSTANCE_ID" || { echo "PROD_INSTANCE_ID 형식이 아니다 — 멈춘다"; exit 1; }
MY_ID=$(curl -fs -m 2 -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 60' | xargs -I{} curl -fs -m 2 -H 'X-aws-ec2-metadata-token: {}' http://169.254.169.254/latest/meta-data/instance-id) || MY_ID=
is_id "$MY_ID" || { echo "어느 서버인지 확인하지 못했다 — 멈춘다"; exit 1; }
[ "$MY_ID" != "$PROD_INSTANCE_ID" ] || { echo "운영 호스트다 — 멈춘다"; exit 1; }
mkdir -p "$W" "$OUT"

setup(){ local V=v2.29.7 P=/usr/local/lib/docker/cli-plugins U; U=https://github.com/docker/compose/releases/download/$V/docker-compose-linux-x86_64 # 운영과 같은 판
  mkdir -p $P; curl -fsSL $U -o $P/docker-compose; echo "$(curl -fsSL $U.sha256 | cut -d' ' -f1)  $P/docker-compose" | sha256sum -c -; chmod +x $P/docker-compose
  install -m 0755 "$HERE/fake-aws.py" /usr/local/bin/aws
  docker rm -f a3-registry >/dev/null 2>&1 || true; docker run -d --name a3-registry --restart always -p 127.0.0.1:5000:5000 registry:2 >/dev/null
  local b=$W/build; rm -rf $b; mkdir -p $b; cd $b
  docker run --rm --entrypoint cat a1-backend:rig /app/app.jar > mig.jar
  python3 -c "import zipfile; z=zipfile.ZipFile('mig.jar','a'); z.writestr('BOOT-INF/classes/db/migration/V9990__lab_a3.sql','CREATE TABLE lab_a3 (id INT PRIMARY KEY);')"
  local bad='ENV SPRING_APPLICATION_JSON={\"grpc\":{\"client\":{\"fastapi-client\":{\"address\":\"static://shadowfit-ai:9999\"}}}}'
  img(){ printf "$2" | docker build -q -t "$R/$1" -f - . >/dev/null; docker push -q "$R/$1" >/dev/null; }
  img backend:good1 'FROM a1-backend:rig\nLABEL lab=good1\n'; img backend:good2 'FROM a1-backend:rig\nLABEL lab=good2\n'
  img backend:nostart 'FROM a1-backend:rig\nENTRYPOINT ["sh","-c","echo lab: boot failure; exit 1"]\n'
  printf 'FROM a1-backend:rig\n%s\n' "$bad" > f1; printf 'FROM a1-backend:rig\nCOPY --chown=10001:10001 mig.jar app.jar\n%s\n' "$bad" > f2
  docker build -q -t $R/backend:flow -f f1 . >/dev/null; docker push -q $R/backend:flow >/dev/null; docker build -q -t $R/backend:migflow -f f2 . >/dev/null; docker push -q $R/backend:migflow >/dev/null
  img ai-server:good1 'FROM a2-ai:rig\nLABEL lab=good1\n'; img ai-server:nostart 'FROM a2-ai:rig\nCMD ["sh","-c","echo lab: boot failure; exit 1"]\n'
  # 번들은 deploy.yml 의 목록 그대로. 로그 드라이버만 바꾼다
  rm -rf bundle; mkdir -p bundle "$W/s3/deploy/bundles"
  (cd $REPO && tar c docker-compose.prod.yml mysql/my.cnf nginx-ai/default.conf scripts/backup infra/host/deploy.sh infra/edge/Caddyfile infra/edge/site infra/host/{alarm,erasure,db,conf,rollout,smoke,systemd}) | tar x -C bundle
  python3 - <<'PY'
import re
p = "bundle/docker-compose.prod.yml"; s = open(p, encoding="utf-8").read()
s, n = re.subn(r"(x-logging: &cloudwatch\n).*?(?=\n\w)", r"\1  driver: json-file\n", s, count=1, flags=re.S)
assert n == 1; open(p, "w", encoding="utf-8").write(s)
PY
  tar czf "$W/s3/deploy/bundles/lab.tgz" -C bundle .
  python3 - "$W/params.json" <<'PY'
import base64, json, os, secrets, sys
db = secrets.token_hex(12)
v = dict(MYSQL_ROOT_PASSWORD=secrets.token_hex(12), MYSQL_USER="app", MYSQL_PASSWORD=db, DB_USERNAME="app", DB_PASSWORD=db, INTERNAL_API_TOKEN=secrets.token_hex(16),
         JWT_SECRET=base64.b64encode(os.urandom(32)).decode(), CORS_ALLOWED_ORIGINS="http://localhost", SITE_DOMAIN="localhost")
json.dump([[f"/lab/{k}", x] for k, x in v.items()], open(sys.argv[1], "w"))
PY
  touch "$W/READY"; echo 준비됨; }

reset(){ local t; for t in $(systemctl list-unit-files 'shadowfit-*.timer' --no-legend | awk '{print $1}'); do systemctl disable --now "$t" >/dev/null 2>&1 || true; done
  docker ps -aq --filter label=com.docker.compose.project=shadowfit | xargs -r docker rm -f >/dev/null; docker network rm shadowfit_shadowfit-net >/dev/null 2>&1 || true
  mountpoint -q /mnt/shadowfit && umount /mnt/shadowfit
  rm -rf /opt/shadowfit /mnt/shadowfit "$W/s3/deploy/state" "$W/s3/deploy/caddy"; mkdir -p /opt/shadowfit /mnt/shadowfit/{mysql,reference-videos,feed-photos}
  mount --bind /mnt/shadowfit /mnt/shadowfit # deploy.sh 는 데이터 디스크가 붙어 있어야 진행한다(2026-12-26)
  cat > /opt/shadowfit/host.env <<'ENV'
AWS_REGION=ap-northeast-2
SSM_PREFIX=/lab
DEPLOY_BUCKET=deploy
AI_MEM_LIMIT=1630m
AI_WORKER_COUNT=2
AI_CPU_LIMIT=2
BACKEND_MEM_LIMIT=1024m
BACKEND_CPU_LIMIT=2
INNODB_BUFFER_POOL_SIZE=256M
REFERENCE_VIDEO_HOST_DIR=/mnt/shadowfit/reference-videos
FEED_PHOTO_HOST_DIR=/mnt/shadowfit/feed-photos
BACKUP_S3_URI=s3://backup/mysql
BACKUP_DIR=/var/backups/shadowfit
ENV
}
deploy(){ IMAGE_REPO=$R bash "$W/build/bundle/infra/host/deploy.sh" bundles/lab.tgz "$1" "$2" ""; } # deploy.yml 이 부르는 꼴
ev(){ echo -e "$(date +%s)\t$*" | tee -a "$D/events.tsv"; }
hit(){ curl -sk -o /dev/null -w '%{http_code}' -m 3 --resolve "$1.localhost:443:127.0.0.1" "https://$1.localhost/health" || true; }
# 열: 시각, 앞단을 거친 api /health, ai /health, 컨테이너마다 이름=이미지태그:상태:헬스:재시작
sampler(){ while :; do local t a b; t=$(date +%s); a=$(hit api); b=$(hit ai)
  echo -e "$t\t$a\t$b\t$(docker inspect -f '{{.Name}}={{.Config.Image}}:{{.State.Status}}:{{if .State.Health}}{{.State.Health.Status}}{{end}}:{{.RestartCount}}' $C 2>/dev/null | sed "s|/shadowfit-||; s|$R/||" | paste -sd' ')" >> "$D/samples.tsv" || true; sleep 1; done; }

run(){ local arm=$1 k=$2 b=good1 a="" rc=0; D="$OUT/$arm-$k"; [ -e "$D" ] && { echo "$D 가 이미 있다"; exit 1; }; mkdir -p "$D"
  case $arm in good) b=good2;; nostart|flow|migflow) b=$arm;; ainostart) b=""; a=nostart;; *) exit 1;; esac
  reset; deploy good1 good1 > "$D/first.log" 2>&1 || { tail -40 "$D/first.log"; echo "첫 배포 실패"; exit 1; }
  for _ in $(seq 30); do [ "$(hit api)$(hit ai)" = 200200 ] && break; sleep 1; done
  [ "$(hit api)$(hit ai)" = 200200 ] || { echo "첫 배포 뒤 앞단이 정상이 아니다 — 이 판을 버린다"; exit 1; }
  sampler & local s=$!; trap "kill $s 2>/dev/null || true" EXIT
  ev normal; sleep 20; ev deploy; deploy "$b" "$a" > "$D/stdout.log" 2> "$D/stderr.log" || rc=$?; ev "done $rc"; sleep 20; ev end
  kill $s 2>/dev/null || true; trap - EXIT
  cp /opt/shadowfit/state.env "$D/state.env"; docker inspect -f '{{.Name}} {{.Config.Image}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' $C > "$D/final.txt" 2>/dev/null || true
  (python3 "$REPO/infra/host/smoke/smoke_user_flow.py" --spring http://127.0.0.1:8080 --ai http://127.0.0.1:8000 && echo 통과 || echo 실패) > "$D/flow.txt" 2>&1
  docker exec shadowfit-mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot -N shadowfit -e "SELECT version,success FROM flyway_schema_history ORDER BY installed_rank DESC LIMIT 1"' > "$D/schema.txt"
  echo "판 끝 $arm-$k 종료 코드 $rc"; }
case ${1:?} in setup) setup;; stop) reset;; run) run "$2" "$3";; all) shift; for x in "$@"; do for k in 1 2 3; do run "$x" $k; done; done; touch "$OUT/DONE";; esac
