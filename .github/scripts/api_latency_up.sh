#!/usr/bin/env bash
# api_latency.py 가 잴 백엔드 하나와 그 전용 MySQL 을 띄운다.
#   api_latency_up.sh <base|head> <app.jar> <MySQL 포트> <API 포트> <관리 포트>
# DB 를 따로 두는 이유: 두 커밋의 마이그레이션이 다를 수 있다. 러너가 끝나면 함께 사라진다.
set -euo pipefail
side="$1" jar="$2" db_port="$3" port="$4" mgmt="$5"
image="$(grep -om1 'mysql:8[^ ]*@sha256:[0-9a-f]*' docker-compose.prod.yml)"   # 운영과 같은 판
work="${RUNNER_TEMP:-/tmp}/latency-$side"
mkdir -p "$work"

docker run -d --name "latency-mysql-$side" -e MYSQL_ROOT_PASSWORD=latency -e MYSQL_DATABASE=shadowfit -e TZ=Asia/Seoul \
  -p "127.0.0.1:$db_port:3306" "$image" \
  --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci --innodb-buffer-pool-size=1G >/dev/null
for _ in $(seq 1 60); do
  # -h127.0.0.1: 초기화 중에 잠깐 뜨는 임시 서버는 TCP 를 받지 않는다
  docker exec -e MYSQL_PWD=latency "latency-mysql-$side" mysqladmin ping -h127.0.0.1 -uroot --silent >/dev/null 2>&1 && break
  sleep 2
done

# 프로파일 없이(SQL 로그 꺼짐) 띄운다. 요청 제한은 측정이 걸리므로 끈다.
DB_HOST=127.0.0.1 DB_PORT="$db_port" DB_USERNAME=root DB_PASSWORD=latency FLYWAY_USERNAME=root FLYWAY_PASSWORD=latency \
JWT_SECRET=latency-only-secret-latency-only-secret-latency-only-secret-0000 JWT_EXPIRATION_TIME=7200 \
INTERNAL_API_TOKEN=latency-internal-token HEALTH_DATA_KEY="$(openssl rand -base64 32)" AUTH_RATE_LIMIT_ENABLED=false \
SERVER_PORT="$port" MANAGEMENT_SERVER_PORT="$mgmt" SPRING_GRPC_SERVER_PORT="$((port + 1000))" \
FEED_PHOTO_DIR="$work/photos" REFERENCE_VIDEO_DIR="$work/videos" \
  nohup java -Xms1g -Xmx1g -Duser.timezone=Asia/Seoul -jar "$jar" > "$work/app.log" 2>&1 &

for _ in $(seq 1 90); do
  curl -fs "http://127.0.0.1:$mgmt/actuator/health" >/dev/null 2>&1 && { echo "$side 준비됨"; exit 0; }
  sleep 2
done
echo "::error::$side 백엔드가 3분 안에 뜨지 않았다"; tail -60 "$work/app.log"; exit 1
