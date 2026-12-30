# ADR-0015: Spring↔AI 통신을 gRPC 에서 RestClient + nginx 라우팅으로 바꾼다

작성일: 2026-12-30
상태: Accepted
근거 문서: [`../decisions/grpc-vs-webclient.md`](../decisions/grpc-vs-webclient.md)

## Context

Spring 과 AI 서버는 gRPC 로 통신하고, 워커 고정 라우팅을 위해 백엔드가 채널 풀을 직접 관리한다. 같은 워커 라우팅이 프레임 경로에는 `ai-nginx` 의 `X-AI-Worker` 로 이미 있어, AI 서버는 HTTP 와 gRPC 를 둘 다 연다.

## Decision

양방향 모두 HTTP 로 바꾼다. Spring → AI 는 `RestClient` 로 `ai-nginx` 의 `X-AI-Worker` 라우팅을 쓰고, AI → Spring 콜백은 `httpx` 로 `/internal/ai/*` 를 부른다. 본문은 지금 쓰는 protobuf 메시지를 그대로 싣는다. 두 방향을 한 번에 바꾼다.

## Consequences

- 좋아지는 점: 라우팅 방식이 하나가 되고, 백엔드의 gRPC 채널 풀이 필요 없어진다.
- 감수하는 점: `proto` 의 `service` 정의(경로와 호출 형태의 계약)가 없어지고 두 서버가 손으로 맞춘다. 메시지 형식은 남는다. 백엔드와 AI 를 함께 배포해야 한다. 전환 전후 [부하 비교](../../loadtest/results/rest-transition-load-2026-12-30/README.md)(2026-12-30)에서 REST 는 포화 전 CPU 를 8~13% 더 썼고, 168세션 프레임 p95 가 427ms 에서 471ms 로 길었다. 내부 경로를 HTTP 로 열게 되어 앞단 차단이 필요하다.
- 영향을 받는 결정: [ADR-0001](0001-use-transactional-outbox-for-session-end-notification.md)(아웃박스는 유지, 보내는 방식만 바뀜), [ADR-0003](0003-split-circuit-breaker-per-ai-worker.md)(워커별 서킷의 연결 지점이 바뀜).

## Alternatives considered

- JSON 본문 — 형식 계약이 없어지고 AI 서버의 CPU 가 더 든다([측정](../../loadtest/results/pose-batch-encode-cpu-aws-2026-12-30/README.md)).
- gRPC 유지 — 이미 동작하고 지연이 더 작다. 새로 설계할 때의 단순함을 택했다.
- WebClient — 백엔드가 Spring MVC(동기)라 논블로킹 이점을 쓸 자리가 적다.
