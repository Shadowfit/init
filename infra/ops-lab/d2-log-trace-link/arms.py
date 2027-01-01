"""arms.py <stage2|tracing 폴더의 상위> <팔> — 팔에 맞춘 백엔드·AI 매니페스트를 찍는다.
off 추적 없음 / on 추적만(요청 ID 와 안 이어짐) / link 추적 + 연결. 이미지와 나머지 설정은 셋이 같다.
연결은 앱 코드를 안 고치고 자바 에이전트 설정만 쓴다: 응답 헤더와 gRPC 메타데이터의 요청 ID 를 스팬 속성으로, traceId 를 로그(MDC)로."""
import re, sys
from pathlib import Path

k, arm = Path(sys.argv[1]), sys.argv[2]
env = lambda n, v: f'\n            - {{ name: {n}, value: "{v}" }}'
be, ai = ((k / "tracing" / f).read_text(encoding="utf-8") for f in ("40-backend.yaml", "30-ai.yaml"))


def sub(t, a, b, n=1):
    assert t.count(a) == n, (a, t.count(a))
    return t.replace(a, b)


pin = lambda t, n: sub(t, "\n    spec:\n      containers:", f"\n    spec:\n      nodeSelector: {{ lab: {n} }}\n      containers:")
be = sub(be, "SPRING_PROFILES_ACTIVE, value: dev }", "SPRING_PROFILES_ACTIVE, value: prod }" + env("DB_NAME", "shadowfit") + env("CORS_ALLOWED_ORIGINS", "http://localhost") + env("AUTH_RATE_LIMIT_ENABLED", "false"))
be = sub(be, 'value: "shadowfit-ai-{i}.shadowfit-ai"', "value: ai-slow")  # 답을 늦추는 중계. 세 팔 모두 거친다
if arm == "off":
    be = re.sub(r"\n +- \{ name: (JAVA_TOOL_OPTIONS|OTEL_)[^\n]*", "", be)
    ai = sub(ai, '"opentelemetry-instrument", ', "")
    ai = re.sub(r"\n +- \{ name: OTEL_[^\n]*", "", ai)
    assert "javaagent:" not in re.sub(r"#[^\n]*", "", be) and "OTEL" not in re.sub(r"#[^\n]*", "", be + ai)
else:
    # 운영 프로파일의 JSON 로그는 MDC 를 모두 찍어 에이전트가 넣는 trace_id 가 저절로 나온다. on 에서는 그것도 끈다.
    x = env("OTEL_INSTRUMENTATION_LOGBACK_MDC_ENABLED", "false") if arm == "on" else (
        env("OTEL_INSTRUMENTATION_HTTP_SERVER_CAPTURE_RESPONSE_HEADERS", "x-request-id") + env("OTEL_INSTRUMENTATION_GRPC_CAPTURE_METADATA_CLIENT_REQUEST", "x-request-id"))
    be = sub(be, "\n            - { name: OTEL_SERVICE_NAME, value: shadowfit-backend }", "\n            - { name: OTEL_SERVICE_NAME, value: shadowfit-backend }" + x)
print(pin(be, "core") + "\n---\n" + pin(ai, "ai"))
