# ADR-0016: Spring↔AI 통신을 gRPC 로 되돌린다

작성일: 2027-01-01
상태: Accepted
근거 문서: [`../decisions/grpc-vs-webclient.md`](../decisions/grpc-vs-webclient.md)

## Context

[ADR-0015](0015-replace-grpc-with-restclient.md) 로 HTTP(protobuf 본문)로 바꿨다. 전환 전후 [부하 비교](../../loadtest/results/rest-transition-load-2026-12-30/README.md)에서 REST 는 포화 전 CPU 를 8~13% 더 썼고 168세션 프레임 p95 가 길었다. AI 서버는 CPU 가 먼저 찬다.

## Decision

구조의 단순함보다 성능을 우선한다. 전환 커밋(`21dcc2b3`)을 되돌려 gRPC 를 쓰고, 워커 라우팅은 백엔드의 워커별 채널 풀이 한다. 폰 → AI 좌표 경로는 지금처럼 HTTP(`ai-nginx`)다.

## Consequences

- 좋아지는 점: 위 측정만큼의 CPU 와 지연이 돌아올 것으로 **추정**한다(되돌린 코드로 다시 재지 않았다). `proto` 의 `service` 가 두 서버의 호출 계약이 된다.
- 감수하는 점: 워커 라우팅이 두 곳(`ai-nginx`, 채널 풀)이 된다. AI 서버가 HTTP 와 gRPC 를 둘 다 연다. 백엔드와 AI 를 함께 배포해야 한다. HTTP 구현에서 만든 장애 주입 결과는 다시 확인해야 한다.

## Alternatives considered

- REST 유지 — 라우팅이 하나라 단순하다. 성능을 우선해 택하지 않았다.
- gRPC 를 `ai-nginx` 로 중계 — 라우팅은 하나가 되지만 홉이 하나 늘고 이 구성은 재 본 적이 없다.
