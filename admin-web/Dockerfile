# 관리자 웹 이미지 (문서 38 G1). 빌드 컨텍스트는 **저장소 루트**다:
#   docker build -f admin-web/Dockerfile -t shadowfit-admin-web .
#
# 왜 루트인가: 3D 시범 장면(MannequinReferenceModal)이 앱과 같은 파일을 쓴다 —
# admin-web/src 가 ../../../frontend/components/exercise/mannequin 을 import 한다. 그 폴더는 three.js 등을
# 문자열로 내장한 자체 완결형이라 frontend 의 node_modules 없이 그 폴더만 있으면 빌드된다.

FROM node:22-alpine AS build
WORKDIR /repo/admin-web
COPY admin-web/package.json admin-web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY admin-web/ ./
COPY frontend/components/exercise/mannequin/ /repo/frontend/components/exercise/mannequin/
# typecheck(tsc -b) + vite build
RUN npm run build

FROM caddy:2.11-alpine
COPY admin-web/Caddyfile /etc/caddy/Caddyfile
# 설정 문법을 이미지 빌드에서 검사한다 — 틀리면 운영에서 뜰 때가 아니라 CI 에서 깨진다.
RUN caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
COPY --from=build /repo/admin-web/dist /srv
EXPOSE 8090
# root 로 돌지 않는다(2026-12-11, 보안 점검) — 앱이 뚫려도 컨테이너 안 root 권한·호스트 볼륨 전체 쓰기를 얻지 못하게.
# UID/GID 10001 은 세 이미지(backend·ai-server·admin-web) 공통이다. 쓰기가 필요한 호스트 폴더(피드 사진·기준 영상)는
# infra/host/deploy.sh 가 이 번호로 소유자를 맞춘다 — 번호를 바꾸면 거기도 같이 바꾼다.
# caddy 는 /data·/config 에 상태를 쓴다(자동 인증서는 끄지만 기동 때 폴더를 만든다). 8090 은 1024 위라 root 가 필요 없다.
RUN addgroup -S -g 10001 app && adduser -S -D -H -u 10001 -G app app && chown -R 10001:10001 /data /config
USER 10001:10001
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1:8090/ >/dev/null || exit 1
