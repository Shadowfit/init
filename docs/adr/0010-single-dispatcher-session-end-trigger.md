# ADR-0010: 앱은 세션 종료를 Spring에만 요청한다

작성일: 2026-05-26
상태: Accepted
근거 문서: [`../decisions/session-end-trigger.md`](../decisions/session-end-trigger.md)

## Context

처음에는 앱이 Spring과 AI 서버에 종료 요청을 각각 보내기로 했다. 이후 AI 서버가 피드백을 REST 대신 gRPC로 보내도록 바뀌면서, 앱이 AI 서버에 직접 종료를 알려야 할 이유가 줄었다. 앱에는 아직 종료 기능이 없어 방식을 바꾸기도 쉬웠다.

코드에는 종료 API가 두 개 있었다. `PATCH /sessions/{id}/end`는 AI 서버에 알리지 않았고, `PUT /exercises/sessions/{id}/stop`은 AI 서버에 gRPC로 알렸다.

## Decision

앱은 `PATCH /sessions/{id}/end`만 호출한다. Spring이 종료 시각을 저장하고, 트랜잭션이 커밋된 뒤 AI 서버에 `StopAnalysis`를 보낸다. `PUT /exercises/sessions/{id}/stop`은 삭제한다.

## Consequences

- 앱은 API 하나만 호출하고, 한쪽 요청만 실패한 경우를 처리하지 않아도 된다.
- 서버 사이의 통신을 모두 gRPC로 맞췄다.
- AI 서버에 이미 `StopAnalysis`가 있어 새로 만들 코드가 없다.
- Spring이 멈추면 AI 서버도 종료 요청을 받지 못한다. 남은 세션은 타임아웃 스케줄러가 정리한다.
- DB 트랜잭션 안에서 gRPC를 호출하지 않도록 커밋한 뒤에 보내야 한다.

## Alternatives considered

- **앱이 Spring과 AI 서버에 동시에 요청** — Spring이 멈춰도 AI 서버가 종료를 알 수 있다. 하지만 AI 서버에 새 API가 필요하고, 앱이 요청 두 개의 실패를 처리해야 한다.

## 이후 변경

커밋한 뒤 보내는 gRPC 요청이 실패하면 알림이 사라지는 문제가 남았다. 2026년 7월에 아웃박스로 바꿨다([ADR-0001](./0001-use-transactional-outbox-for-session-end-notification.md)).
