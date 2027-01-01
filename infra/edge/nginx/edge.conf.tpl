# 공개 앞단 (문서 38 C2). 인터넷에서 닿는 문은 이 컨테이너의 80·443 뿐이다.
#
#   <도메인>        안내 페이지(infra/edge/site). /api/ 는 로그인·탈퇴 둘만 백엔드로
#   api.<도메인>    백엔드
#   ai.<도메인>     AI 워커 — nginx-ai/default.conf 를 그대로 읽는다(워커 고정, 요청 제한, 접속 로그)
#   admin.<도메인>  관리자 웹
#
# start.sh 가 $SITE_DOMAIN 등을 채워 /run/edge/nginx.conf 로 만든다. 인증서는 nginx 가 스스로 받고 갱신한다(아래 acme_issuer).
# 2027-01-02 까지는 Caddy 와 ai-nginx 두 단이었다. 합친 까닭과 측정: docs/decisions/reverse-proxy-and-tls.md
# 시험: sh infra/edge/admin-check/run.sh (경로·차단) · sh infra/edge/cert-check/run.sh <폴더> (발급·갱신·재시작·배포 교체)
load_module modules/ngx_http_acme_module.so;
user nginx;
worker_processes auto;
pid /run/nginx.pid;
error_log /dev/stderr notice;   # 인증서 발급 기록이 notice 로 남는다

events {
  # 손님 하나가 둘(손님 쪽·뒷단 쪽)을 쓴다. 메모리(mem_limit 256m)가 모자라 죽기 전에 여기서 멈추게 둔 값이다.
  # Claude 선택(사용자 미확정): 4096 — 1024 에서는 한꺼번에 몰린 연결이 502 로 떨어졌다(loadtest/results/ops-lab-e28-conn-limits-2027-01-01).
  worker_connections 4096;
}

http {
  include /etc/nginx/mime.types;
  default_type application/octet-stream;
  server_tokens off;
  access_log off;   # AI 쪽만 nginx-ai/default.conf 가 켠다

  # 이름을 계속 다시 찾는다 — 배포 때 백엔드의 주소가 바뀐다(infra/host/rollout/backend-surge.sh).
  resolver 127.0.0.11 valid=2s ipv6=off;
  upstream backend { zone backend 64k; server shadowfit-backend:8080 resolve max_fails=0; keepalive 32; }
  upstream admin   { zone admin 64k;   server admin-web:8090 resolve max_fails=0; }

  proxy_http_version 1.1;
  proxy_connect_timeout 1s;      # 배포 때 막 내려간 주소로 가면 오래 기다리지 말고 다른 주소로
  proxy_buffering off;           # 코칭 스트림(SSE)의 이벤트를 붙잡지 않는다
  proxy_request_buffering off;
  proxy_read_timeout 1h;
  proxy_send_timeout 1h;
  proxy_hide_header Via;         # 관리자 웹이 Caddy 라 붙여 보낸다
  map $http_upgrade $conn_up { default upgrade; "" ""; }
  proxy_set_header Host $host;
  # 🔴 덮어쓴다($proxy_add_x_forwarded_for 로 바꾸지 말 것). 백엔드는 이 값을 그대로 믿으므로(FORWARD_HEADERS_STRATEGY=framework)
  #    손님이 보낸 값을 이어 붙이면 로그인 IP 한도를 속일 수 있다.
  proxy_set_header X-Forwarded-For $remote_addr;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_set_header X-Forwarded-Host $host;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection $conn_up;

  ssl_protocols TLSv1.2 TLSv1.3;
  ssl_session_cache shared:tls:2m;
  # 인증서와 계정 키는 /data/acme (운영은 데이터 EBS). 시작하고 몇 초 안에 받고, 그 전의 https 요청은 실패한다.
  acme_issuer le { uri $ACME_URI; state_path /data/acme; accept_terms_of_service; $ACME_TRUST }

  # 80: 인증서 확인(HTTP-01)은 모듈이 먼저 처리하고, 나머지는 https 로 보낸다.
  server {
    listen 80 default_server;
    include /edge/common.inc;
    location / { return 308 https://$host$request_uri; }
  }
  # 모르는 이름으로 온 TLS 는 거절한다.
  server { listen 443 ssl default_server; ssl_reject_handshake on; }

  # 공개 안내 페이지 — 지금은 «계정 및 데이터 삭제»(/account/delete) 하나다.
  # 구글 플레이 Data safety 가 «앱 밖 웹에서 계정 삭제를 요청할 URL» 을 요구한다(문서 39 A-2).
  # 페이지는 같은 출처의 /api/ 로 로그인·탈퇴 두 요청만 보낸다 — 그래서 CORS(CORS_ALLOWED_ORIGINS)를 넓히지 않는다.
  # 그 둘 말고는 /api/ 아래 무엇도 백엔드로 넘기지 않는다(관리자·내부 경로가 이 주소로 새지 않게).
  map "$request_method:$uri" $root_api {
    default 0;
    "POST:/api/member/login" 1;
    "~^DELETE:/api/member/[^/]+$" 1;
  }
  server {
    listen 443 ssl; http2 on; server_name $SITE_DOMAIN;
    acme_certificate le; ssl_certificate $acme_certificate; ssl_certificate_key $acme_certificate_key; ssl_certificate_cache max=2;
    include /edge/common.inc;
    root /run/edge/site;
    location /api/ {
      if ($root_api = 0) { return 404; }
      rewrite ^/api(/.*)$ $1 break;
      proxy_pass http://backend;
    }
    location / {
      add_header Content-Security-Policy "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'" always;
      add_header X-Content-Type-Options nosniff always;
      add_header Referrer-Policy no-referrer always;
      charset utf-8;
      try_files $uri $uri.html $uri/index.html =404;
    }
  }

  server {
    listen 443 ssl; http2 on; server_name api.$SITE_DOMAIN;
    acme_certificate le; ssl_certificate $acme_certificate; ssl_certificate_key $acme_certificate_key; ssl_certificate_cache max=2;
    include /edge/common.inc;
    # 본문 상한(KISA WEB-08). 백엔드 multipart 상한(application.yml 50MB = 50MiB)과 같은 값 — JSON 본문에는 백엔드 상한이 없다.
    # Claude 선택(사용자 미확정): 50MiB.
    client_max_body_size 50m;
    # JSON 만 압축한다. 코칭 스트림은 SSE(text/event-stream)라 압축 버퍼가 이벤트를 붙잡으면 안 되고, 사진은 이미 압축돼 있다.
    # text/html 은 nginx 가 늘 더하지만 이 주소는 HTML 을 내지 않는다. Claude 선택(사용자 미확정): 1KiB 이상만.
    gzip on; gzip_types application/json; gzip_min_length 1024; gzip_proxied any; gzip_comp_level 5;

    # 관리자 API 는 이 주소로 내보내지 않는다 — 앱은 /admin 을 부르지 않고, 관리자 웹은 admin.<도메인> 의 /api/admin 으로 간다.
    # 여기가 열려 있으면 아래 admin. 의 IP 허용 목록이 우회된다(attack-surface-review-2026-12-09 §2).
    # `;` 꼴: Spring 이 경로 매개변수(/admin;x/…)를 떼고 맞추므로 앞단에서도 같은 경로로 본다.
    location ~* "^/admin(/|;|$)" { return 404; }
    # 점검 안내(#1470). 백엔드가 꺼져도 앱이 읽게 앞단이 직접 내보낸다. 파일이 없으면 404 이고, 그것이 평소다.
    # 쓰고 지우는 것은 infra/host/maintenance/maintenance.py. 웹 빌드도 읽게 출처를 막지 않는다(비밀이 아니다).
    location = /service-status.json { root /srv/status; add_header Cache-Control no-store; add_header Access-Control-Allow-Origin *; }
    # 앱 최소 버전. 점검 안내와 같은 폴더, 같은 방식이다. 쓰고 지우는 것은 infra/host/maintenance/app_version.py.
    location = /app-version.json { root /srv/status; add_header Cache-Control no-store; }
    location / { proxy_pass http://backend; }
  }

  server {
    listen 443 ssl; http2 on; server_name admin.$SITE_DOMAIN;
    acme_certificate le; ssl_certificate $acme_certificate; ssl_certificate_key $acme_certificate_key; ssl_certificate_cache max=2;
    include /edge/common.inc;
    client_max_body_size 0;   # 기준 영상 업로드. 상한은 백엔드가 건다
    # 허용 목록 — SSM 의 ADMIN_ALLOWED_IPS. 비어 있으면 전체 허용이다. 실제 접속 주소를 보므로 X-Forwarded-For 로 속일 수 없다.
    # Claude 선택(사용자 미확정): 기본값을 «전체 허용» 으로 둔 것 — 관리자 IP 가 정해지지 않은 채 막으면 관리자도 못 들어간다.
    location / { $ADMIN_RULES deny all; proxy_pass http://admin; }
  }

  include /etc/nginx/conf.d/default.conf;   # nginx-ai/default.conf
}
