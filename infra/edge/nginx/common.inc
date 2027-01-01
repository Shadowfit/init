# 공개 서버 블록이 모두 읽는다. nginx 가 만드는 오류는 본문 없이 상태 코드만 낸다 — 기본 오류 화면에는 제품 이름이 크게 적힌다.
# 응답 머리글의 «Server: nginx» 는 이 이미지로 지울 수 없다(njs 로도 안 됐다). 버전은 server_tokens off 로 숨긴다(KISA WEB-16).
error_page 400 403 404 405 413 429 500 502 503 504 /__empty;
location = /__empty { internal; return 200 ""; }
