# 학습용 AI 서버 + OpenTelemetry 파이썬 자동 계측. 앱 코드는 그대로고, `opentelemetry-instrument` 로 감싸 띄우면
# gRPC 서버(백엔드가 부르는 StartAnalysis 등)·FastAPI 요청이 스팬이 된다.
#
# ⚠️ Claude 선택(사용자 미확정, 2026-12-18)
#   · 패키지를 버전만 고정하고 해시는 고정하지 않았다(운영 requirements.txt 는 --require-hashes). 실습 전용 이미지라서다.
#     운영에 넣는다면 requirements.txt 에 해시와 함께 추가해야 한다
#   · opentelemetry-api 가 1.46.1 → 1.46.2 로 같이 올라간다(SDK 와 짝을 맞추려고)
#   · 내보내기는 OTLP 가 아니라 Zipkin JSON 이다. OTLP 익스포터는 opentelemetry-proto 를 거쳐 protobuf 5 이상을 요구하는데,
#     mediapipe 가 protobuf 4.25 에 묶여 있다 — 처음에 OTLP 로 만들었더니 protobuf 가 올라가 mediapipe 가 기동 중
#     "'FieldDescriptor' object has no attribute 'label'" 로 죽었다(2026-12-18). protobuf==4.25.9 를 같이 적어 pip 가 못 바꾸게 했다.
#     Jaeger 가 Zipkin(9411)도 받으므로 저장·조회는 같다. 운영에서 OTLP 가 필요하면 mediapipe 를 protobuf 5 호환판으로 올리는 게 먼저다
#
#   docker build -t shadowfit-lab/ai:otel -f infra/k8s-lab/tracing/ai-otel.Dockerfile infra/k8s-lab/tracing
FROM shadowfit-lab/ai:dev
USER 0
RUN pip install --no-cache-dir \
      opentelemetry-distro==0.67b2 \
      opentelemetry-exporter-zipkin-json==1.46.2 \
      protobuf==4.25.9 \
      opentelemetry-instrumentation-grpc==0.67b2 \
      opentelemetry-instrumentation-fastapi==0.67b2
USER 10001:10001
