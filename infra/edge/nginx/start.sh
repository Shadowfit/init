#!/bin/sh
# 앞단(edge) 컨테이너의 시작 스크립트. 환경변수로 설정을 만들고 nginx 를 띄운다.
#   start.sh          만들고 띄운다
#   start.sh check    만들고 문법만 본다 — deploy.sh 가 컨테이너를 바꾸기 전에 부른다
#
# SITE_DOMAIN(필수) · ADMIN_ALLOWED_IPS(CIDR 을 공백으로, 비우면 전체 허용) · SUPPORT_EMAIL(비우면 «메일로 요청» 절이 빠진다)
# ACME_URI · ACME_CA 는 시험용 인증 기관을 가리킬 때만 준다(infra/edge/admin-check).
set -eu
SRC=/edge; OUT=/run/edge
rm -rf "$OUT"; mkdir -p "$OUT/site"

export SITE_DOMAIN ACME_URI="${ACME_URI:-https://acme-v02.api.letsencrypt.org/directory}"
export ACME_TRUST="${ACME_CA:+ssl_trusted_certificate $ACME_CA;}"
ADMIN_RULES=
for cidr in ${ADMIN_ALLOWED_IPS:-0.0.0.0/0 ::/0}; do ADMIN_RULES="$ADMIN_RULES allow $cidr;"; done
export ADMIN_RULES
envsubst '$SITE_DOMAIN $ACME_URI $ACME_TRUST $ADMIN_RULES' < "$SRC/edge.conf.tpl" > "$OUT/nginx.conf"

# nginx-ai/default.conf 는 개발 환경과 함께 쓰는 파일이라 8000(평문)만 연다. 운영의 ai.<도메인> 은 여기서 더한다 — 그 파일이 이것을 읽는다.
cat > "$OUT/ai-server.inc" <<X
listen 443 ssl;
http2 on;
server_name ai.$SITE_DOMAIN;
acme_certificate le;
ssl_certificate \$acme_certificate;
ssl_certificate_key \$acme_certificate_key;
ssl_certificate_cache max=2;
include $SRC/common.inc;
# 지표는 밖에 내보내지 않는다(문서 38 C2).
location ~* "^/metrics(/|\$)" { return 404; }
X

# 안내 페이지에 문의 메일을 채운다. 메일 주소로 볼 수 없는 값이면 없는 것으로 친다.
cp -r /srv/site/. "$OUT/site/"
mail="${SUPPORT_EMAIL:-}"
case "$mail" in *[!A-Za-z0-9@._+-]*) echo "⚠️ SUPPORT_EMAIL 이 메일 주소 모양이 아니라 쓰지 않는다" >&2; mail= ;; esac
find "$OUT/site" -name '*.html' | while read -r f; do
  if [ -n "$mail" ]; then sed "/<!-- support-email:/d; s/__SUPPORT_EMAIL__/$mail/g" "$f"
  else sed '/<!-- support-email:start/,/<!-- support-email:end/d' "$f"; fi > "$OUT/page"
  cat "$OUT/page" > "$f"
done
rm -f "$OUT/page"

nginx -t -c "$OUT/nginx.conf"
[ "${1:-}" = check ] && exit 0
exec nginx -c "$OUT/nginx.conf" -g 'daemon off;'
