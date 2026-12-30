#!/usr/bin/env bash
# B4 DB 비밀번호 바꾸기 (이슈 1205) — 시험용 EC2 한 대에서 root 로 돌린다. 운영 호스트에서 돌리면 안 된다(A3 의 rig.sh 가 확인하고 멈춘다).
#   PROD_INSTANCE_ID=<운영 ID> rig.sh setup | run <팔> <판>
# A3 의 구성을 그대로 쓴다: deploy.sh 는 고치지 않고, aws 와 이미지 저장소만 대역이다. 비밀번호는 판마다 새로 만든다.
# 팔
#   control   비밀번호는 그대로, 백엔드 이미지만 바꿔 배포 — 대조군
#   once      DB 비밀번호를 한 번에 바꾸고 → 설정의 DB_PASSWORD 를 바꿔 배포
#   dual      새 비밀번호를 옛것과 함께 두고(RETAIN CURRENT PASSWORD) → 배포 → 옛것을 버린다(DISCARD OLD PASSWORD)
#   dualboth  dual 과 같되 설정의 MYSQL_PASSWORD 도 함께 바꾼다
#   typo      DB 는 안 바꾸고 설정만 틀린 값으로 배포 → 설정을 되돌려 다시 배포
#   back      dual 로 새 비밀번호까지 배포한 뒤 옛 설정으로 되돌려 배포
#   poolonce·pooldual  DB 비밀번호만 바꾸고 배포하지 않은 채 40분 — 풀이 연결을 새로 맺을 때 무슨 일이 생기나
# Claude 선택(사용자 미확정): 초당 조회 5·수정 2, 앞뒤 관찰 20초, 3판, 40분(연결 수명 30분 + 여유).
export OUT=${OUT:-/root/b4/out}; mkdir -p "$OUT"
B4=$(cd "$(dirname "$0")" && pwd); ACT=$1; ARM=${2:-} K=${3:-}
source "$B4/../a3-rollback/rig.sh" none; HERE="$B4/../a3-rollback"  # setup 이 여기서 aws 대역을 찾는다
root(){ docker exec -i shadowfit-mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot -N shadowfit' ; }
param(){ python3 - "$W/params.json" "$@" <<'PY'
import json, sys
p, val, *keys = sys.argv[1:]; a = json.load(open(p))
json.dump([[k, val if k.split("/")[-1] in keys else v] for k, v in a], open(p, "w"))
PY
}
get(){ python3 -c "import json;print(dict(json.load(open('$W/params.json')))['/lab/$1'])"; }
# 1초마다: 시각, api /health, 앱 계정의 연결 수(안 되면 -), MySQL·백엔드·여벌의 시작 시각
watch4(){ while :; do local t n; t=$(date +%s); n=$(echo "SELECT COUNT(*) FROM information_schema.processlist WHERE user='app'" | root 2>/dev/null || echo -)
  echo -e "$t\t$(hit api)\t${n:--}\t$(docker inspect -f '{{.Name}}={{.State.StartedAt}}' shadowfit-mysql shadowfit-backend shadowfit-backend-surge 2>/dev/null | cut -c1-45 | paste -sd' ')" >> "$D/samples.tsv" || true; sleep 1; done; }
dep(){ local rc=0; ev "deploy $1"; deploy "$2" "" > "$D/deploy-$1.log" 2>&1 || rc=$?; ev "deployed $1 $rc"; }
alter(){ echo "ALTER USER 'app'@'%' $1;" | root; ev "alter ${2}"; }

run4(){ local old new; D="$OUT/$ARM-$K"; [ -e "$D" ] && { echo "$D 가 이미 있다"; exit 1; }; mkdir -p "$D"
  new=$(openssl rand -hex 12); old=$new; param "$old" DB_PASSWORD MYSQL_PASSWORD; new=$(openssl rand -hex 12)
  reset; deploy good1 good1 > "$D/first.log" 2>&1 || { tail -40 "$D/first.log"; exit 1; }
  for _ in $(seq 60); do [ "$(hit api)" = 200 ] && break; sleep 1; done; [ "$(hit api)" = 200 ]
  curl -fsS -H 'Content-Type: application/json' -d '{"username":"rigadmin","email":"rig@lab.invalid","password":"Rig-only-1234","sex":"MALE","birthDate":"2000-01-01"}' http://127.0.0.1:8080/member/signup >/dev/null
  echo "UPDATE users SET role='ADMIN' WHERE email='rig@lab.invalid'" | root
  python3 "$B4/probe.py" "$D/requests.tsv" & local p=$!; watch4 & local s=$!; trap "kill $p $s 2>/dev/null || true" EXIT
  sleep 5; kill -0 $p || { echo "부하가 시작하지 못했다"; exit 1; }; ev normal; sleep 20
  case $ARM in
    control) dep new good2;;
    once) alter "IDENTIFIED BY '$new'" once; param "$new" DB_PASSWORD; dep new good1;;
    dual|dualboth|back) alter "IDENTIFIED BY '$new' RETAIN CURRENT PASSWORD" dual
      if [ $ARM = dualboth ]; then param "$new" DB_PASSWORD MYSQL_PASSWORD; else param "$new" DB_PASSWORD; fi; dep new good1; sleep 20
      if [ $ARM = back ]; then param "$old" DB_PASSWORD; dep old good1; sleep 20; alter "IDENTIFIED BY '$old'" back; fi
      alter "DISCARD OLD PASSWORD" discard;;
    typo) param "$new" DB_PASSWORD; dep typo good1; sleep 20; param "$old" DB_PASSWORD; dep old good1;;
    poolonce) alter "IDENTIFIED BY '$new'" once; sleep "${POOL:-2400}";;
    pooldual) alter "IDENTIFIED BY '$new' RETAIN CURRENT PASSWORD" dual; sleep "${POOL:-2400}";;
    *) exit 1;; esac
  sleep 20; ev end; touch "$D/requests.tsv.stop"; wait $p || true; kill $s 2>/dev/null || true; trap - EXIT
  # 옛 비밀번호와 새 비밀번호로 정말 들어가지나
  for x in old new; do docker exec -e MYSQL_PWD="${!x}" shadowfit-mysql mysql -h127.0.0.1 --get-server-public-key -uapp -N -e 'select 1' >/dev/null 2>&1 && echo "$x 됨" || echo "$x 안 됨"; done > "$D/login.txt"
  docker logs shadowfit-backend 2>&1 | grep -E 'ERROR|WARN|Access denied|Exception' | cut -c1-300 | head -400 > "$D/backend.log" || true
  sed -i "s/$old/<옛 비밀번호>/g; s/$new/<새 비밀번호>/g" "$D"/*.log
  touch "$D/DONE"; echo "판 끝 $ARM-$K $(paste -sd, "$D/login.txt")"; }
case $ACT in setup) grep -q api.localhost /etc/hosts || echo "127.0.0.1 api.localhost" >> /etc/hosts; setup; { git -C $REPO rev-parse HEAD; free -m | sed -n 2p; } > "$OUT/manifest.txt";; run) run4;; *) exit 1;; esac
