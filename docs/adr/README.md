# ADR (Architecture Decision Record)

확정한 설계 결정을 한 건에 한 장씩 정리합니다. 비교한 방법과 실험 과정은 [`docs/decisions/`](../decisions/)에 있고, ADR에는 결론과 이유만 적습니다.

작성일: 2026-09-01

## 목록

| 번호 | 결정 |
|---|---|
| [0001](./0001-use-transactional-outbox-for-session-end-notification.md) | 세션 종료 알림을 아웃박스로 전송 |
| [0002](./0002-split-ai-server-into-3-processes.md) | AI 서버를 프로세스 3개로 실행 |
| [0003](./0003-split-circuit-breaker-per-ai-worker.md) | AI 프로세스마다 서킷브레이커 분리 |
| [0004](./0004-rep-unit-self-healing-feedback-retransmission.md) | 전송하지 못한 자세 피드백을 다음 회차에 재전송 |
| [0005](./0005-adopt-querydsl-for-admin-list-queries.md) | 관리자 목록 검색에 QueryDSL 사용 |
| [0006](./0006-partition-pose-data-with-fk-removal-and-async-deletion.md) | `pose_data`의 FK를 빼고 월별 파티션으로 분할 |
| [0007](./0007-rule-based-next-session-recommendation.md) | 다음 운동을 정해진 규칙으로 추천 |
| [0008](./0008-defer-redis-introduction.md) | Redis 도입 보류 |
| [0009](./0009-adopt-flyway-for-schema-migration-tracking.md) | 스키마 변경 이력을 Flyway로 관리 |
| [0010](./0010-single-dispatcher-session-end-trigger.md) | 세션 종료 요청은 Spring만 받음 |
| [0011](./0011-consolidate-exercise-sessions-member-indexes.md) | `exercise_sessions`의 회원 인덱스 통합 |
| [0012](./0012-liveness-based-session-timeout.md) | 마지막 활동 시각으로 세션 타임아웃 판정 |
| [0013](./0013-rep-resolution-worst-section.md) | 가장 낮은 점수를 회차 단위로 계산 |
| [0014](./0014-detect-pose-on-device-keep-analysis-on-server.md) | 관절은 휴대폰에서 찾고 판정은 서버에서 처리 |
| [0015](./0015-replace-grpc-with-restclient.md) | Spring↔AI 통신을 gRPC에서 RestClient + nginx 라우팅으로 전환(0016 으로 대체) |
| [0016](./0016-restore-grpc-between-spring-and-ai.md) | Spring↔AI 통신을 gRPC 로 되돌림 |

전제가 아직 맞는지는 [전제 점검(2026-12-30)](./premise-review-2026-12-30.md)에 있습니다.

## `decisions/`와 다른 점

| | `docs/decisions/` | `docs/adr/` |
|---|---|---|
| 내용 | 비교, 실험, 재검증 과정 | 확정한 결론과 이유 |
| 상태 | 아직 정하지 않은 내용도 있음 | 정한 내용만 있음 |
| 결정이 바뀌면 | 같은 문서에 내용을 추가 | 새 ADR을 쓰고 이전 ADR에 대체됐다고 표시 |

ADR은 2026년 9월 1일부터 쓰기 시작했습니다. 그 전에 내린 결정 중 중요한 것은 같은 형식으로 옮겼고, 작성일에는 결정한 날짜를 적었습니다.

## 작성 규칙

- 파일 이름은 `0001-영문-제목.md` 형식입니다. `0000`은 템플릿입니다.
- 번호는 다시 쓰지 않습니다.
- 제목에는 할 일이 아니라 결정한 내용을 적습니다.
- 팀에서 결정을 확정한 뒤에 작성합니다. 비교 중인 내용은 `decisions/`에 둡니다.
- 근거 문서는 링크하고 내용을 복사하지 않습니다.
- 구현이 나중에 바뀌었으면 본문은 그대로 두고 끝에 «이후 변경»을 추가합니다.

| 상태 | 뜻 |
|---|---|
| `Proposed` | 제안한 상태. 확정한 뒤에 합치므로 되도록 쓰지 않음 |
| `Accepted` | 지금 적용 중 |
| `Superseded by ADR-000N` | 다른 ADR로 대체 |
| `Deprecated` | 대체 없이 폐기 |

템플릿: [`0000-template.md`](./0000-template.md)
