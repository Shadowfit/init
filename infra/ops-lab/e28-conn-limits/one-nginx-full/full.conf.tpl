load_module modules/ngx_http_acme_module.so;
user nginx; worker_processes auto; pid /run/nginx.pid; error_log /dev/stderr notice;
events { worker_connections 16384; }
http {
  server_tokens off; include /etc/nginx/mime.types; default_type application/octet-stream;
  # 이름을 계속 다시 찾는다 — 배포 때 백엔드가 새 주소로 바뀐다(infra/host/rollout/backend-surge.sh)
  resolver 127.0.0.11 valid=2s ipv6=off;
  upstream backend { zone backend 64k; server shadowfit-backend:8080 resolve max_fails=0; keepalive 32; }
  upstream admin   { zone admin 64k;   server admin-web:8090 resolve max_fails=0; }
  map $http_upgrade $conn_up { default upgrade; "" ""; }
  map "$request_method:$uri" $root_api { default 0; "POST:/api/member/login" 1; "~^DELETE:/api/member/[^/]+$" 1; }
  proxy_connect_timeout 1s;  # 배포 때 막 내려간 주소로 가면 기다리지 말고 다른 주소로
  proxy_hide_header Via;  # 뒤의 관리자 웹이 Caddy 라 붙여 보낸다
  proxy_http_version 1.1; proxy_buffering off; proxy_request_buffering off; proxy_read_timeout 1h; proxy_send_timeout 1h;
  proxy_set_header Host $host; proxy_set_header X-Forwarded-For $remote_addr; proxy_set_header X-Forwarded-Proto $scheme;
  proxy_set_header X-Forwarded-Host $host; proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection $conn_up;
  ssl_protocols TLSv1.2 TLSv1.3;

  acme_issuer le { uri $ACME_URI; state_path /data/acme; accept_terms_of_service; $ACME_TRUST }

  server { listen 80 default_server; include /full/common.inc; access_log off; location / { return 308 https://$host$request_uri; } }
  server { listen 443 ssl default_server; ssl_reject_handshake on; }

  server {
    listen 443 ssl; http2 on; server_name $SITE_DOMAIN;
    acme_certificate le; ssl_certificate $acme_certificate; ssl_certificate_key $acme_certificate_key; ssl_certificate_cache max=2;
    include /full/common.inc; access_log off; root /run/full/site;
    location /api/ { if ($root_api = 0) { return 404; } rewrite ^/api(/.*)$ $1 break; proxy_pass http://backend; }
    location / {
      add_header Content-Security-Policy "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'" always;
      add_header X-Content-Type-Options nosniff always; add_header Referrer-Policy no-referrer always; charset utf-8;
      try_files $uri $uri.html $uri/index.html =404;
    }
  }
  server {
    listen 443 ssl; http2 on; server_name api.$SITE_DOMAIN;
    acme_certificate le; ssl_certificate $acme_certificate; ssl_certificate_key $acme_certificate_key; ssl_certificate_cache max=2;
    include /full/common.inc; access_log off; client_max_body_size 50m;
    gzip on; gzip_types application/json; gzip_min_length 1024; gzip_proxied any; gzip_comp_level 5;
    location ~* "^/admin(/|;|$)" { return 404; }
    location = /service-status.json { root /srv/status; add_header Cache-Control no-store; add_header Access-Control-Allow-Origin *; }
    location = /app-version.json { root /srv/status; add_header Cache-Control no-store; }
    location / { proxy_pass http://backend; }
  }
  server {
    listen 443 ssl; http2 on; server_name admin.$SITE_DOMAIN;
    acme_certificate le; ssl_certificate $acme_certificate; ssl_certificate_key $acme_certificate_key; ssl_certificate_cache max=2;
    include /full/common.inc; access_log off; client_max_body_size 0;
    location / { $ADMIN_RULES deny all; proxy_pass http://admin; }
  }
  include /run/full/ai.conf;
}
