#!/usr/bin/env bash
# deploy.sh 가 만드는 덮어쓰기 파일을 운영 compose 와 합쳐, MySQL 데이터 폴더가 «없으면 만들지 않는» 연결인지 본다.
# 짧은 표기(경로:경로)로 돌아가면 데이터 디스크가 안 붙은 부팅에서 MySQL 이 빈 DB 로 뜬다. 컨테이너는 띄우지 않는다.
#   bash infra/host/test-mysql-data-mount.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
ROOT="$(mktemp -d)"; trap 'rm -rf "$ROOT"' EXIT
IMAGE_REPO=example MYSQL_CNF=/c/my.cnf AI_NGINX_CONF=/c/ai.conf EDGE_CADDYFILE=/c/Caddyfile EDGE_SITE=/c/site
eval "$(sed -n '/^write_override() {/,/^}/p' infra/host/deploy.sh)"
write_override b a
# 필수 변수(${이름:?…})는 아무 값으로나 채운다. 폴더 변수는 경로여야 이름 붙은 볼륨으로 읽히지 않는다.
grep -oE '\$\{[A-Z_0-9]+:\?' docker-compose.prod.yml | tr -d '${:?' | sort -u | sed -E 's/(.*_DIR)$/\1=\/d/; /=/!s/$/=1/' > "$ROOT/env"
docker compose --env-file "$ROOT/env" -f docker-compose.prod.yml -f "$ROOT/override.yml" config --format json > "$ROOT/out.json"
python - "$ROOT/out.json" <<'PY'
import json, sys
mounts = [v for v in json.load(open(sys.argv[1], encoding="utf-8"))["services"]["mysql"]["volumes"] if v["target"] == "/var/lib/mysql"]
assert len(mounts) == 1, f"데이터 폴더 연결이 하나가 아니다: {mounts}"
m = mounts[0]
assert m["type"] == "bind" and m["source"].endswith("/mnt/shadowfit/mysql"), f"데이터 디스크 폴더가 아니다: {m}"
assert not m.get("bind", {}).get("create_host_path"), f"폴더가 없으면 빈 폴더를 만든다: {m}"
print("통과 — 데이터 디스크가 없으면 MySQL 은 시작하지 않는다")
PY
