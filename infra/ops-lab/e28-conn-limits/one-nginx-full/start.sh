#!/bin/sh
# nginx 하나로 앞단 전체(운영 infra/edge/Caddyfile + nginx-ai/default.conf)를 맡는 시험 구성의 시작 스크립트. 운영에는 쓰지 않는다.
# 환경변수는 Caddy 와 같다: SITE_DOMAIN, ADMIN_ALLOWED_IPS, SUPPORT_EMAIL. ACME_URI·ACME_CA 는 시험용 인증 기관을 가리킬 때만.
set -eu
O=/run/full; mkdir -p $O/site
export SITE_DOMAIN ACME_URI="${ACME_URI:-https://acme-v02.api.letsencrypt.org/directory}"
export ACME_TRUST="${ACME_CA:+ssl_trusted_certificate $ACME_CA;}"
# 허용 목록: 공백으로 나눈 CIDR → allow 줄들, 나머지는 막는다
ADMIN_RULES=; for c in ${ADMIN_ALLOWED_IPS:-0.0.0.0/0 ::/0}; do ADMIN_RULES="$ADMIN_RULES allow $c;"; done; export ADMIN_RULES
envsubst '$SITE_DOMAIN $ACME_URI $ACME_TRUST $ADMIN_RULES' < /full/full.conf.tpl > $O/nginx.conf
# AI 쪽은 운영 파일을 그대로 쓴다. 앞에 아무도 없으므로 «앞단이 알려 준 주소를 믿는» 줄만 뺀다(남기면 사설망에서 주소를 꾸밀 수 있다)
sed -e '/^set_real_ip_from/d; /^real_ip_/d' -e "s#^    listen 8000;#    listen 8000;\n    include $O/ai-tls.inc;#" /ai.conf > $O/ai.conf
cat > $O/ai-tls.inc <<X
listen 443 ssl; http2 on; server_name ai.$SITE_DOMAIN;
acme_certificate le; ssl_certificate \$acme_certificate; ssl_certificate_key \$acme_certificate_key; ssl_certificate_cache max=2;
include /full/common.inc;
location ~* "^/metrics(/|\$)" { return 404; }
X
# 안내 페이지의 «메일로 요청» 절: Caddy 템플릿({{ if }}) 자리를 시작할 때 한 번 채운다
cp -r /srv/site/. $O/site/
find $O/site -name '*.html' | while read -r f; do awk -v m="${SUPPORT_EMAIL:-}" '
  /\{\{-? *\$support :=/ {next} /\{\{-? *if \$support/ {skip=(m==""); next} /\{\{-? *end/ {skip=0; next}
  !skip {gsub(/\{\{ *\$support *\}\}/, m); print}' "$f" > $O/t && cat $O/t > "$f"; done
! grep -rn '{{' $O/site || { echo "안내 페이지에 못 채운 자리가 있다"; exit 1; }
nginx -t -c $O/nginx.conf
exec nginx -c $O/nginx.conf -g 'daemon off;'
