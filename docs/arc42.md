# ShadowFit 아키텍처 (arc42)

arc42의 12개 항목에 맞춰 관련 문서를 모았습니다. 내용은 여러 곳에 복사하지 않고 각 문서로 연결합니다. 백엔드와 AI 서버의 연결 구조는 [아키텍처 문서](./architecture/README.md)에서 더 자세히 다룹니다.

작성일: 2026-09-01, 갱신일: 2026-12-30

## 1. 소개 및 목표

ShadowFit은 휴대폰 카메라로 운동 자세를 분석하는 앱입니다. 시범 자세와 얼마나 비슷한지 싱크로율로 보여 주고, 운동 중에는 음성으로, 운동 후에는 리포트로 결과를 알려 줍니다.

- [프로젝트 개요](./01-project-overview.md)
- [PRD](./PRD.md)
- [요구사항](./REQUIREMENTS.md)

## 2. 제약사항

- Spring Boot는 4.2.1을 씁니다. 3.5에서 옮긴 이유는 [Spring Boot 4 이전](./decisions/spring-boot-4-migration-feasibility.md)에 있습니다.
- 사용자에게 보이는 문구는 한국어로만 제공합니다.
- 로컬 부하 테스트는 2코어 PC 한 대에서 DB, 백엔드, 부하 생성기를 함께 실행했습니다. 초당 처리량 자체보다 변경 전후의 차이를 봅니다.
- 관절 찾기와 카메라 처리에 네이티브 코드가 필요해 Expo Go를 쓸 수 없습니다.

## 3. 시스템 범위와 컨텍스트

- 사용자와 외부 서비스: [C4 Level 1](./c4/README.md)
- 포트, 네트워크, 통신 방식: [백엔드·AI 연동](./architecture/ai-backend-integration.md) §1·§2

## 4. 솔루션 전략

| 선택 | 이유와 비교한 방법 |
|---|---|
| 관절은 앱에서 찾고 판정은 서버에서 처리 | [ADR-0014](./adr/0014-detect-pose-on-device-keep-analysis-on-server.md) |
| 앱이 관절 좌표를 AI 서버에 직접 전송 | [C4 Level 2](./c4/README.md) |
| 백엔드와 AI 서버는 HTTP로 통신(본문은 protobuf) | [ADR-0015](./adr/0015-replace-grpc-with-restclient.md) |
| 세션 종료 알림은 아웃박스로 전송 | [ADR-0001](./adr/0001-use-transactional-outbox-for-session-end-notification.md) |
| AI 서버는 프로세스 3개로 실행 | [ADR-0002](./adr/0002-split-ai-server-into-3-processes.md), [원인 분석](./decisions/per-process-ceiling-cause.md) |
| DB는 MySQL 하나만 사용 | [ADR-0008](./adr/0008-defer-redis-introduction.md), [Redis 재검토](./decisions/redis-adoption.md), [PostgreSQL 비교](./decisions/mysql-vs-postgresql.md) |

## 5. 빌드 블록 뷰

- 서버와 DB 구성: [C4 Level 2](./c4/README.md)
- 폴더 구조: [폴더 구조](./02-folder-structure.md)
- 서버 사이의 메시지: [백엔드·AI 연동](./architecture/ai-backend-integration.md) §3

## 6. 런타임 뷰

- 운동 시작부터 종료까지: [백엔드·AI 연동](./architecture/ai-backend-integration.md) §4
- AI 서버가 다시 시작됐을 때: [세션 이어하기](./decisions/session-resume-and-ai-state.md)
- 타임아웃과 중복 종료: [세션 수명 주기](./decisions/session-lifecycle-checklist.md)
- 모임의 실시간 전달: [실시간 모임](./decisions/multiuser-realtime-sync.md), [WebSocket 연결 확인](./decisions/group-websocket-heartbeat.md)

## 7. 배포 뷰

- 배포와 롤백: [배포](./19-deployment.md)
- 백업과 복구: [백업·복구](./21-backup-and-restore.md), [복구 시간 측정](./decisions/backup-restore-rto-rpo.md)
- 프록시와 HTTPS: [리버스 프록시](./decisions/reverse-proxy-and-tls.md)
- 모니터링: [모니터링](../monitoring/README.md)

## 8. 횡단 관심사

| 항목 | 문서 |
|---|---|
| 요청 번호로 로그 연결 | [Correlation ID](./decisions/observability-correlation-id.md) |
| 타임아웃과 서킷브레이커 | [백엔드·AI 연동](./architecture/ai-backend-integration.md) §6 |
| 로그인 토큰 | [토큰 수명](./decisions/token-lifecycle.md) |
| 동시 수정 | [백엔드·AI 연동](./architecture/ai-backend-integration.md) §6 |
| 세션 타임아웃 | [세션 타임아웃](./15-session-timeout-guide.md) |

## 9. 아키텍처 결정

- 확정한 결정: [ADR](./adr/README.md), [전제 점검](./adr/premise-review-2026-12-30.md)
- 비교한 방법, 실험, 아직 정하지 않은 내용: [`decisions/`](./decisions/)

## 10. 품질 요구사항

- 중요한 상황 8개와 판정: [상황별 평가](./50-architecture-scenarios.md)
- 하나가 멈췄을 때 남는 기능: [영향 표](./49-dependency-outage.md)
- 응답 시간 기준: [SLO 기준](./decisions/slo-baseline.md)
- 부하 테스트 방법: [부하 테스트 전략](./decisions/load-test-strategy.md)
- 운영 준비 점검: [운영 점검 목록](./decisions/production-signal-checklist.md)

## 11. 리스크와 기술 부채

- 분석 중인 상태가 AI 서버 메모리에 있어 서버가 다시 시작되면 사라집니다. DB에 저장한 횟수로 이어서 할 수 있지만, 진행 중이던 한 회의 좌표는 되살릴 수 없습니다.
- 모임 WebSocket은 백엔드가 한 대일 때를 기준으로 만들었습니다.
- DB를 직접 수정하면 Flyway가 알 수 없습니다.
- 아직 정하지 않은 연결 방식은 [백엔드·AI 결합 방식](./decisions/ai-backend-coupling.md)에 있습니다.
- 2026년 8월의 점검 결과는 [아키텍처 리뷰](./decisions/architecture-review-2026-08-11.md)에 있습니다.

## 12. 용어집

| 용어 | 뜻 |
|---|---|
| 싱크로율 | 사용자의 자세와 시범 자세가 비슷한 정도(0~100) |
| 회차(rep) | 앉았다 일어나는 동작 한 번 |
| 아웃박스(outbox) | 보낼 메시지를 DB에 먼저 저장하고 별도 작업이 전송하는 방식 |
| 세션 고정 라우팅 | 한 세션의 좌표를 항상 같은 AI 프로세스로 보내는 방식 |
| 재부착(reattach) | AI 서버에서 사라진 분석 상태를 DB 값으로 다시 만드는 작업 |

부하 테스트 용어는 [별도 문서](./decisions/load-test-glossary.md)에 있습니다.
