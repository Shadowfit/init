# ADR-0015: Spring↔AI 통신을 gRPC 에서 RestClient + nginx 라우팅으로 바꾼다

작성일: 2026-12-30
상태: Accepted (구현 전)
근거 문서: [`../decisions/grpc-vs-webclient.md`](../decisions/grpc-vs-webclient.md)

## Context

Spring 과 AI 서버는 gRPC 로 통신하고, 워커 고정 라우팅을 위해 백엔드가 채널 풀을 직접 관리한다. 같은 워커 라우팅이 프레임 경로에는 `ai-nginx` 의 `X-AI-Worker` 로 이미 있어, AI 서버는 HTTP 와 gRPC 를 둘 다 연다.

## Decision

Spring → AI 호출을 `RestClient` 로 바꾸고 `ai-nginx` 의 `X-AI-Worker` 라우팅을 쓴다. AI → Spring 콜백까지 바꿀지는 아직 정하지 않았다.

## Consequences

- 좋아지는 점: 라우팅 방식이 하나가 되고, 백엔드의 gRPC 채널 풀이 필요 없어진다.
- 감수하는 점: `proto` 의 형식 계약이 없어진다. 지연 측정에서는 gRPC 가 WebClient 보다 빨랐다(RestClient 는 재지 않았다). 내부 경로를 HTTP 로 열게 되어 앞단 차단이 필요하다.
- 영향을 받는 결정: [ADR-0001](0001-use-transactional-outbox-for-session-end-notification.md)(아웃박스는 유지, 보내는 방식만 바뀜), [ADR-0003](0003-split-circuit-breaker-per-ai-worker.md)(워커별 서킷의 연결 지점이 바뀜).

## Alternatives considered

- gRPC 유지 — 이미 동작하고 지연이 더 작다. 새로 설계할 때의 단순함을 택했다.
- WebClient — 백엔드가 Spring MVC(동기)라 논블로킹 이점을 쓸 자리가 적다.
