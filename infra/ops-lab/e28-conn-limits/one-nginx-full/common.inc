# 모든 서버에: nginx 가 만드는 오류는 본문 없이 낸다(Caddyfile 의 hide_server 와 같다). «Server: nginx» 는 이 이미지로 못 지운다 — njs 로도 안 됐다. 버전은 server_tokens off 로 숨긴다
error_page 400 403 404 405 413 429 500 502 503 504 /__empty;
location = /__empty { internal; return 200 ""; }
