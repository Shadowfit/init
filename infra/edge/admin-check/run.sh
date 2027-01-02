#!/bin/sh
# 관리자 입구 확인. 하나라도 기대와 다르면 1 로 끝난다.
cd "$(dirname "$0")" || exit 1
export MSYS_NO_PATHCONV=1   # Windows Git Bash 에서 컨테이너 안 경로가 바뀌지 않게
P=admin-check
FAIL=0
trap 'docker compose -p $P down -v >/dev/null 2>&1; rm -rf .pebble' EXIT
NGINX_IMAGE="$(sed -n 's/^ *image: *\(nginx:[^ ]*\).*/\1/p' ../../../docker-compose.prod.yml | tr -d '\r')"; export NGINX_IMAGE
sh pebble.sh .pebble 7776000 || exit 1
up() {
  # 인증 기관이 응답한 뒤에 앞단을 띄운다. 앞단이 먼저 뜨면 첫 발급에 실패하고, 다시 시도할 때까지 아래 대기가 끝나 버린다(PR 1775 의 CI).
  docker compose -p $P up -d --force-recreate --scale edge=0 >/dev/null 2>&1 &&
  docker compose -p $P exec -T client sh -c 'for i in $(seq 30); do wget -q -O /dev/null --no-check-certificate https://pebble:14000/dir && exit 0; sleep 1; done; exit 1' </dev/null >/dev/null 2>&1 &&
  docker compose -p $P up -d edge >/dev/null 2>&1 || { echo "FAIL 검사 컨테이너를 띄우지 못했다"; docker compose -p $P logs --tail 20; exit 1; }
  # 네 주소가 모두 응답할 때까지 — 인증서가 주소마다 따로 온다(최대 30번). 고정 3초로는 바쁜 러너에서 뜨기 전에 확인해 헛실패했다.
  docker compose -p $P exec -T client sh -c '
    for i in $(seq 30); do
      wget -q -O /dev/null --no-check-certificate https://api.check.internal/member/login 2>/dev/null &&
      wget -q -O /dev/null --no-check-certificate https://admin.check.internal/api/member/login 2>/dev/null &&
      wget -q -O /dev/null --no-check-certificate https://ai.check.internal/health 2>/dev/null &&
      wget -q -O /dev/null --no-check-certificate https://check.internal/account/delete 2>/dev/null && exit 0
      sleep 1
    done; exit 0' </dev/null
}
# stdin: «이름|URL|응답에 있어야 할 글자» 줄들. 글자 앞에 ! 를 붙이면 200 이면서 그 글자가 없어야 한다. 요청은 컨테이너 안에서 한꺼번에 보낸다(exec 를 줄마다 하면 느리다).
check() {
  docker compose -p $P exec -T client sh -c '
    fail=0
    while IFS="|" read -r name url want; do
      out=$(wget -q -S -O - --no-check-certificate --header "X-Forwarded-For: 10.0.0.1" --header "Accept-Encoding: gzip" "$url" 2>&1 </dev/null)
      case "$want" in
        !*) printf "%s" "$out" | grep -qaF " 200" && ! printf "%s" "$out" | grep -qaiF -- "${want#!}" ;;
        *) printf "%s" "$out" | grep -qaF -- "$want" ;;
      esac
      if [ $? -eq 0 ]; then echo "OK   $name"
      else echo "FAIL $name — 기대: $want / 받음: $(printf "%s" "$out" | grep -aE "HTTP/|path=|Content-Encoding" | tr -s "\r\n " " ")"; fail=1; fi
    done
    exit $fail' || FAIL=1
}
A=https://api.check.internal
W=https://admin.check.internal
R=https://check.internal

up
check <<EOF
api. 일반 경로는 통과|$A/member/login|path=/member/login
api. /admin 차단|$A/admin| 404
api. /admin/members 차단|$A/admin/members| 404
api. 대소문자 섞기 차단|$A/ADMIN/members| 404
api. 퍼센트 인코딩 차단|$A/%61dmin/members| 404
api. 겹친 빗금 차단|$A//admin/members| 404
api. 점 경로 차단|$A/x/../admin/members| 404
api. 경로 매개변수 차단|$A/admin;x=1/members| 404
api. 비슷한 이름은 통과|$A/administrator|path=/administrator
api. 점검 안내는 백엔드를 거치지 않음|$A/service-status.json|"endsAt"
api. 앱 최소 버전은 백엔드를 거치지 않음|$A/app-version.json|"android"
api. 큰 JSON 은 압축|$A/big/json|Content-Encoding: gzip
api. 실시간 스트림은 압축 안 함|$A/big/sse|!Content-Encoding
api. 사진은 압축 안 함|$A/big/photo|!Content-Encoding
admin. 관리자 API 는 통과|$W/api/admin/members|path=/admin/members
안내 페이지: 메일이 없으면 그 절이 빠짐|$R/account/delete|!방법 3
안내 페이지: 보안 머리글|$R/account/delete|frame-ancestors
ai. AI 로 전달|https://ai.check.internal/health|ai path=/health
admin. 백엔드가 클라 주소를 받음|$W/api/member/login|xff=203.0.113.10
EOF
ADMIN_ALLOWED_IPS="198.51.100.7/32 198.51.100.8/32"; SUPPORT_EMAIL=help@example.com; export ADMIN_ALLOWED_IPS SUPPORT_EMAIL; up
check <<EOF
허용 목록 밖은 403(XFF 위조 포함)|$W/api/admin/members| 403
허용 목록은 api. 에 영향 없음|$A/member/login|path=/member/login
안내 페이지에 문의 메일이 채워짐|$R/account/delete|mailto:help@example.com?
EOF
ADMIN_ALLOWED_IPS="198.51.100.7/32 203.0.113.10/32"; up
check <<EOF
허용 목록 안은 통과|$W/api/admin/members|path=/admin/members
EOF

# 막아 둔 주소 목록(infra/edge/blocked-paths.txt) 가운데 앞단이 막는 것 (#1403)
docker compose -p $P exec -T exposure python3 /repo/scripts/ci/check_exposure.py --domain check.internal --edge-only || FAIL=1
[ $FAIL = 0 ] || docker compose -p $P logs --tail 30 edge pebble
exit $FAIL
