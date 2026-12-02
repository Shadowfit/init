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

FROM caddy:2.10-alpine
COPY admin-web/Caddyfile /etc/caddy/Caddyfile
# 설정 문법을 이미지 빌드에서 검사한다 — 틀리면 운영에서 뜰 때가 아니라 CI 에서 깨진다.
RUN caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
COPY --from=build /repo/admin-web/dist /srv
EXPOSE 8090
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1:8090/ >/dev/null || exit 1
