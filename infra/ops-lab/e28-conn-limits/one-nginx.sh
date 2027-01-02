#!/usr/bin/env bash
# 시험 서버에서 root 로. 프록시 구조만 바꿔 띄운다: one-nginx.sh prepare | up <two|one> <앞단 메모리>
#   two  지금 구조: Caddy(TLS) → ai-nginx          one  nginx 하나가 TLS 부터 백엔드·AI 까지
# 같게 둔 것: 인증서(Caddy 내부 CA 가 낸 P-256 을 그대로 복사), 앞단 메모리 한도, nginx worker_connections, AI 라우팅·요청 제한 규칙
# one 에 옮기지 않은 것: 안내 페이지(루트 도메인), admin. 과 IP 허용 목록, 인증서 자동 발급 — 시험 요청이 지나지 않는 길이다
# Claude 선택(사용자 미확정): worker_connections 16384(연결 8,000개 × 앞뒤 2개를 워커 둘이 나눠도 남게), 백엔드 keepalive 32
set -euo pipefail
W=/root/e28/one; HERE=$(cd "$(dirname "$0")" && pwd); . /root/lab/stack/stack.sh; mkdir -p $W/tls
case $1 in
prepare)
  for h in api ai; do for x in crt key; do docker exec shadowfit-edge cat /data/caddy/certificates/local/$h.$DOM/$h.$DOM.$x > $W/tls/$h.$x; [ -s $W/tls/$h.$x ]; done; done
  docker run --rm --entrypoint cat "$(docker inspect -f '{{.Config.Image}}' shadowfit-ai-nginx)" /etc/nginx/nginx.conf > $W/base.conf
  sed 's/worker_connections *1024/worker_connections 16384/' $W/base.conf > $W/nginx.conf; grep worker_connections $W/nginx.conf
  # AI 쪽은 운영 default.conf 를 그대로 쓰고 듣는 포트만 TLS 로 바꾼다
  sed "s#^    listen 8000;#    listen 443 ssl; http2 on; server_name ai.$DOM;\n    ssl_certificate /tls/ai.crt; ssl_certificate_key /tls/ai.key;\n    location ~ \"^/(metrics|internal)(/|;|\$)\" { return 404; }#" $REPO/nginx-ai/default.conf > $W/one.conf
  cat >> $W/one.conf <<X

# Caddy 가 고르는 것과 같은 암호를 쓰게 한다(기본은 AES-256 이라 CPU 비교가 어긋난다)
ssl_prefer_server_ciphers on; ssl_conf_command Ciphersuites TLS_AES_128_GCM_SHA256:TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256;
upstream backend { server shadowfit-backend:8080; keepalive 32; }
map \$http_upgrade \$conn_up { default upgrade; "" ""; }
server { listen 80; return 308 https://\$host\$request_uri; }
server {
    listen 443 ssl; http2 on; server_name api.$DOM;
    ssl_certificate /tls/api.crt; ssl_certificate_key /tls/api.key;
    server_tokens off; access_log off; client_max_body_size 50m;
    location ~ "^/(admin|internal)(/|;|\$)" { return 404; }
    location / {
        proxy_pass http://backend; proxy_http_version 1.1; proxy_buffering off; proxy_read_timeout 1h;
        proxy_set_header Host \$host; proxy_set_header X-Forwarded-For \$remote_addr; proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-Host \$host; proxy_set_header Upgrade \$http_upgrade; proxy_set_header Connection \$conn_up;
    }
}
X
  docker run --rm --network init_front --tmpfs /run -v $W/nginx.conf:/etc/nginx/nginx.conf:ro -v $W/one.conf:/etc/nginx/conf.d/default.conf:ro -v $W/tls:/tls:ro "$(docker inspect -f '{{.Config.Image}}' shadowfit-ai-nginx)" nginx -t 2>&1 | grep -v docker-entrypoint ;;
up)
  printf 'services: {edge: {mem_limit: %s}}\n' "$3" > $W/mem.yml; EXTRA="$W/mem.yml $HERE/one-nginx-$2.yml"
  docker rm -f shadowfit-edge shadowfit-ai-nginx >/dev/null 2>&1 || true
  if [ $2 = one ]; then dc up -d --no-deps edge; else dc up -d --no-deps ai-nginx edge; fi >/dev/null 2>$ST/up.err || { cat $ST/up.err; exit 1; }
  ready
  # 구조와 한도가 뜻대로인지 눈이 아니라 값으로 본다
  docker inspect -f '{{.Name}} {{.Config.Image}} {{.HostConfig.Memory}}' $(docker ps -q --filter name=edge --filter name=ai-nginx) | cut -c1-90
  docker exec $([ $2 = one ] && echo shadowfit-edge || echo shadowfit-ai-nginx) grep -q 'worker_connections 16384;' /etc/nginx/nginx.conf
  [ $2 = one ] && ! docker ps --format '{{.Names}}' | grep -q ai-nginx || [ $2 = two ];;
esac
