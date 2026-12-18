# 학습용 백엔드 + OpenTelemetry 자바 에이전트. 앱 코드는 그대로고, JVM 시작 옵션(-javaagent)으로 HTTP·JDBC·gRPC·@Async 를 자동 계측한다.
#
# ⚠️ Claude 선택(사용자 미확정, 2026-12-18)
#   · 에이전트를 이미지에 굽는다(initContainer 로 받지 않음) — 클러스터를 지웠다 다시 만들어도 인터넷·해시 검증을 다시 안 해도 된다
#   · 버전 v2.34.0, sha256 da44154cea128257779c8a782b9651fd7c0c6aa177cd3810f9a867ac8509555d (GitHub 릴리스 자산 해시와 대조)
#
#   curl -sSLo /path/otel/opentelemetry-javaagent.jar \
#     https://github.com/open-telemetry/opentelemetry-java-instrumentation/releases/download/v2.34.0/opentelemetry-javaagent.jar
#   sha256sum /path/otel/opentelemetry-javaagent.jar   # 위 해시와 같아야 한다
#   docker build -t shadowfit-lab/backend:otel -f infra/k8s-lab/tracing/backend-otel.Dockerfile /path/otel
FROM shadowfit-lab/backend:dev
COPY opentelemetry-javaagent.jar /otel/opentelemetry-javaagent.jar
