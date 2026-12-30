# decisions/ 인덱스

파일을 옮기지 않고 카테고리별로 찾아볼 수 있게 정리한 색인입니다. 새 decision 문서를 추가하면 여기에도 한 줄을 추가합니다.

**상태 표기 기준**: 문서에 실제로 적힌 결론을 보고 정했습니다. 근거를 찾지 못한 문서는 추측하지 않고 **미상**으로 남겼습니다.
- **확정**: 결정하고 적용까지 끝남(구현·머지·사용자 확인 완료)
- **반증**: 측정해 보니 가설이 틀렸거나 변경을 되돌림(revert)
- **진행중**: 일부는 정했고 일부는 아직 정하지 않음
- **보류**: 설계만 하고 할지 정하지 않음
- **미상**: 문서 끝부분만 보고는 결론을 알 수 없음(다시 분류할 때 본문 확인 필요)

## AI 성능·동시성

- [ai-channel-pool-hardening.md](./ai-channel-pool-hardening.md) — AI 채널 풀 보강: 장애 복구와 풀 크기·포트 매핑 (확정 — 문제 ①·② 구현 완료, 부하 중 장애 빈도는 측정하지 못함)
- [ai-coresidency-capacity.md](./ai-coresidency-capacity.md) — 다른 서비스와 함께 띄웠을 때의 AI 용량 측정(156세션은 단독으로 띄웠을 때의 값) (진행중 — 다음 측정 등록, 채택은 미결정)
- [ai-cross-vm-affinity-probe.md](./ai-cross-vm-affinity-probe.md) — VM 간 세션 어피니티 축소 검증 (확정 — 2026-08-28 EC2에서 실행, 정확성·장애 격리 통과)
- [ai-horizontal-scaling.md](./ai-horizontal-scaling.md) — AI 수평 확장: 세션 상태를 누가 가질 것인가 (보류 — 라우팅을 넣고 2대로 측정하지 않음, §8에 미측정 항목 다수)
- [ai-load-budget.md](./ai-load-budget.md) — AI 서버가 감당할 부하와 기준값 측정 (진행중 — 계획 5개 중 4개 측정, 종료 후 메모리 복귀는 미측정)
- [ai-multiprocess-deployment-review.md](./ai-multiprocess-deployment-review.md) — AI 다중 프로세스 배포 코드 리뷰 (확정 — 지적 7건 모두 해소, fork+COW는 시작하지 않음)
- [ai-multiprocess-frame-routing.md](./ai-multiprocess-frame-routing.md) — 프로세스 분리 후 프레임 라우팅 버그 3종 (진행중 — 버그는 고쳤고, N=3으로 다른 서비스와 함께 띄운 측정이 남음)
- [ai-process-ceiling-cause.md](./ai-process-ceiling-cause.md) — 프로세스당 처리 한계의 원인: GIL·이벤트루프·스레드풀 (보류 — 문서 끝부분 기준으로 측정 시작 전)
- [ai-receive-path-scaling.md](./ai-receive-path-scaling.md) — 16코어 중 9.5만 쓰는 원인의 마지막 후보 확인 (보류 — 어디서 막히는지만 확인, 이유는 다음 측정에서)
- [ai-sticky-routing.md](./ai-sticky-routing.md) — AI 수평 확장: 스티키 라우팅 채택 여부 (진행중 — 추천 갱신, 먼저 풀 이슈와 미측정 항목 남음)
- [ai-sticky-routing-probe.md](./ai-sticky-routing-probe.md) — 스티키 라우팅 축소 측정 (확정 — 재실행 완료, "이미 갈라진 부하"라는 단서도 해결)
- [ai-worker-load-soak-experiment.md](./ai-worker-load-soak-experiment.md) — AI 워커 soak: 부하 중 저절로 죽는 빈도 (보류 — 처음 질문에 답하지 못하고 종료, 원인 후보 3개 모두 미확정)
- [detector-pool-ceiling-formula.md](./detector-pool-ceiling-formula.md) — 검출기 풀 상한 공식을 측정값에 맞추기 (확정 — 2026-09-02 상수 교체 반영, 절편 708의 원인은 모름)
- [per-process-ceiling-cause.md](./per-process-ceiling-cause.md) — 프로세스 하나의 처리 한계는 무엇 때문인가: 원인 후보 세 가지를 가르는 실험 (확정 — 원인은 GIL, 프로세스 3개로 운영)
- [per-process-ceiling-variance.md](./per-process-ceiling-variance.md) — 처리 한계가 11% 달라지는 이유(응답모드×GIL) (보류 — 설계 초안, 실행 여부 미결정)

## DB·스토리지

- [covering-index-write-throughput.md](./covering-index-write-throughput.md) — 커버링 인덱스의 쓰기 처리량(ms) 측정 (확정 — 측정 완료. 문장마다 커밋하면 처리량 차이 ~2%, 커밋을 묶으면 −9.9%. 인덱스 채택 여부는 미결정)
- [durability-relaxation-inversion.md](./durability-relaxation-inversion.md) — 내구성 설정을 낮췄는데 더 느려지는 이유 (반증 — AWS에서 다시 재니 더 느려지는 현상이 재현되지 않음)
- [mysql-vs-postgresql.md](./mysql-vs-postgresql.md) — MySQL vs PostgreSQL (확정 — MySQL 유지 권고, 측정 결과와 운영 여력을 근거로 다시 정리)
- [online-ddl-vs-blocking-alter.md](./online-ddl-vs-blocking-alter.md) — 무중단 스키마 변경: 96분 걸린 차단 ALTER를 도구로 다시 실행하기 (완료 — 같은 환경에서 pt-osc가 gh-ost보다 나았음, 쓰기 부하·복제 조건은 미측정)
- [large-table-ddl-in-deploy.md](./large-table-ddl-in-deploy.md) — 큰 테이블 DDL과 배포(부팅 중 Flyway·5분 헬스 대기·자동 롤백): INSTANT만 배포에 포함, Flyway 락 대기 10초 (적용·확정)
- [erasure-survives-restore.md](./erasure-survives-restore.md) — 백업을 복원해도 탈퇴한 회원이 되살아나지 않게 하기: 파기 기록(V44)·S3 반출·복원 때 재삭제 (적용·확정)
- [slow-query-log.md](./slow-query-log.md) — 운영 MySQL 느린 쿼리 기록(0.5초)·SlowQueries 지표·3일 회전, 배포마다 MySQL이 다시 뜨는 것 발견 (적용·확정)
- [db-socket-timeout.md](./db-socket-timeout.md) — DB가 응답하지 않을 때 기다리는 최대 시간(소켓 60초·연결 5초), Flyway 연결 분리 (적용·확정)
- [binlog-shipping.md](./binlog-shipping.md) — 운영 binlog 5분 반출 + 시각 지정 복구(--binlogs --until), 잃는 데이터 하루 → 약 5분, 반출 멈춤 알람 (적용·확정)
- [partition-hole-drop-significance-retest.md](./partition-hole-drop-significance-retest.md) — 구멍 난 파티션의 DROP이 13% 느린 것이 의미 있는 차이인지 재측정 (완료 — 2026-09-06, 영향 없음에 가까움)
- [pool-cliff-vs-concurrency.md](./pool-cliff-vs-concurrency.md) — 커넥션 풀이 모자라 무너지는 지점이 동시성에 따라 달라지는가 (진행중 — 측정 완료, 커밋 내구성·rep 간격 등은 미결정)
- [pose-batch-idempotency-implementation.md](./pose-batch-idempotency-implementation.md) — `pose_data` 멱등 적재를 구현할 때 정한 것 (확정 — 세션 시작 시각 + 유니크 키로 구현, 부하 측정 페이로드 수정만 남음)
- [pose-batch-idempotency-vs-partition.md](./pose-batch-idempotency-vs-partition.md) — pose_data 적재 멱등성과 파티션 충돌(#188) (확정 — 이벤트 시각 + 유니크 키로 구현 2026-08-17)
- [pose-data-partition-fk-tradeoff.md](./pose-data-partition-fk-tradeoff.md) — pose_data 파티셔닝과 FK 제거 비교 (확정 — A2/B5 확정, 구현 완료)
- [pose-ingest-downsampling.md](./pose-ingest-downsampling.md) — pose_data 적재 다운샘플링("1초 평균") (확정 — PR #53 구현 완료, 이후 여러 차례 재측정도 완료)
- [projection-end-to-end-remeasure.md](./projection-end-to-end-remeasure.md) — projection "−98.7%"가 API에서는 얼마인지 재측정 설계 (보류 — 실행 전, 미결정 5건)
- [querydsl-adoption.md](./querydsl-adoption.md) — 동적 쿼리 도구(QueryDSL / Criteria API) 도입 여부 (확정 — QueryDSL 채택·구현 완료, Criteria 직접 사용·Specification 병용은 하지 않음)
- [representative-frame-copy-and-raw-retention.md](./representative-frame-copy-and-raw-retention.md) — 리포트의 대표 자세 좌표를 원본 보존 기간과 상관없이 따로 저장하기 (확정 — V45로 구현, 원본 보존 기간 단축은 미결정)
- [report-read-path.md](./report-read-path.md) — 리포트 조회 경로 점검: 병목과 빠진 부분, 해결 순서 (확정 — projection·인덱스·precompute·보존 정책 적용, 캐싱·페이징은 보류)
- [resolution-tiers.md](./resolution-tiers.md) — 해상도별 다단계 롤업 설계 (보류 — 설계만 함, 만들지는 사용자 확인 후 결정)
- [row-shape-partition-interaction.md](./row-shape-partition-interaction.md) — pose_data 행 모양과 파티션이 서로 주는 영향 (확정 — Q1·Q2 측정 완료, 영향 없음에 가까움)
- [schema-migration-tracking.md](./schema-migration-tracking.md) — 스키마 마이그레이션 적용 이력 추적 방법 (확정 — Flyway 적용)
- [skewed-distribution-optimizer-estimates.md](./skewed-distribution-optimizer-estimates.md) — 데이터가 한쪽으로 몰리면 옵티마이저 추정·계획이 바뀌는가: 대상 쿼리(주간 JSON_TABLE·대시보드 skip scan)·몰리게 할 컬럼·통계 조건·시드 설계 (완료 — 2026-09-23 측정, 데이터가 몰려도 계획은 바뀌지 않음)
- [session-index-composition.md](./session-index-composition.md) — exercise_sessions 인덱스 구성: 나누지 않고 합치기 (확정 — 2026-08-07 사용자 확인, 마이그레이션 반영)

## 부하테스트 방법론·실험 설계

- [async-pool-backpressure-experiment.md](./async-pool-backpressure-experiment.md) — `@Async` 풀과 서킷브레이커: AI가 멈추면 Spring에는 무엇이 쌓이는가 (완료 — 큐가 아니라 스레드가 무제한으로 늘던 문제였고 수정함)
- [async-pool-queue-instrumentation.md](./async-pool-queue-instrumentation.md) — `applicationTaskExecutor` 큐 길이를 수집하는 방법 (해결 — #667로 지표 수집, 2026-09-07 재측정 완료)
- [commit-count-and-mysql-metrics.md](./commit-count-and-mysql-metrics.md) — 커밋 횟수를 줄이면 빨라지는가, 그리고 MySQL 지표 수집: 4차 측정 (완료 — 커밋을 줄이면 오히려 처리량이 27~32% 떨어짐)
- [e2e-regression-detector-seam.md](./e2e-regression-detector-seam.md) — E1 회귀 시험을 저장소 안에서 돌리기 위해 검출기를 바꿔 끼우는 설계 (확정 — 방향 B와 세부 셋 사용자 확인)
- [experiment-inventory.md](./experiment-inventory.md) — 남은 실험 목록: Spring·MySQL·AI (진행중 — 계속 갱신)
- [four-axes-depth-experiments.md](./four-axes-depth-experiments.md) — DB 외 네 분야 실험 설계 (보류 — 실행 전, 종료 조건에는 필요 없다고 명시)
- [h3-neighbor-starvation-conditions.md](./h3-neighbor-starvation-conditions.md) — H3(같이 띄운 다른 서비스가 자원을 못 받는 조건)는 이 서버에서 시험할 수 없음 (반증 — H3는 틀린 것이 아니라 시험하지 못한 것이고, 이 서버에서는 조건이 성립하지 않음)
- [load-test-glossary.md](./load-test-glossary.md) — 부하테스트 용어집 (확정 — 참고 자료)
- [load-test-strategy.md](./load-test-strategy.md) — 3-tier(프론트·AI·백엔드) 부하테스트 전략 (확정 — 다른 실험 문서의 기준)
- [loadtest-payload-uniqueness.md](./loadtest-payload-uniqueness.md) — 부하 페이로드를 매번 다르게 만드는 방법(멱등키 충돌) (확정 — 메시지 1개 + 템플릿, 2026-08-17 확인)
- [observability-overhead-under-ai-load.md](./observability-overhead-under-ai-load.md) — 관측 스택을 함께 띄울 때의 비용(Q5) (보류 — 설계만, 따로 하기보다 다음 從 측정과 함께 하기를 추천)
- [outbox-batch-throughput-ceiling.md](./outbox-batch-throughput-ceiling.md) — outbox 처리량의 한계(#573 3차) (종료 알림 묶음 커밋은 2026-12-24 채택, 3차 측정은 실행 전)
- [pool-sizing-10-20-experiment-design.md](./pool-sizing-10-20-experiment-design.md) — 커넥션 풀 크기 재실험 설계: 10~20 사이 좁히기 (완료 — 3대·2대 구성으로 측정, 운영값은 15 그대로)
- [r10-loadgen-topology.md](./r10-loadgen-topology.md) — R10 실험 환경: 부하 생성기를 대상 서버에 함께 둘 것인가 (완료 — R10-a·R10-b 모두 측정, 한계의 정확한 원인은 미확정)
- [read-path-spike-test.md](./read-path-spike-test.md) — 읽기 경로 스파이크 테스트 (확정 — 사용자 확인 후 EC2 2대에서 무인 측정 완료)
- [round-to-round-nonreproducibility.md](./round-to-round-nonreproducibility.md) — 측정할 때마다 절대값이 다른 이유(+17.7%)를 찾는 설계 (진행중 — 축 B 실측으로 «서버 문제»로 판정, 보정값을 함께 적는 인용 규칙 ㉠ 채택. 축 A K=3은 미실행)
- [session-spread-sweep.md](./session-spread-sweep.md) — 부하를 나눌 세션 수를 바꿔 가며 측정(100세션은 측정해서 정한 값이 아님) (완료 — 2026-08-18 측정, 1세션은 최고 처리량의 25%)
- [slo-baseline.md](./slo-baseline.md) — SLO와 판정 기준: 얼마면 나쁜 것인가 (확정 — baseline/threshold 원칙 확정, 개별 값은 대부분 일부러 비워 둠)

## 세션·도메인 로직

- [2026-05-27-channel-and-youtube-review.md](./2026-05-27-channel-and-youtube-review.md) — 실시간 채널(REST/WS) 비교와 유튜브 관절 좌표 분석 가능성 검토 기록 (분석 — 새 결정 없음)
- [counted-reps-vs-scored-attempts.md](./counted-reps-vs-scored-attempts.md) — 인정한 반복만 채점하면 리포트 점수가 실제보다 좋게 나오는 문제: 인정 반복과 채점 시도 분리 (확정 — 2026-10-21 «2번»: 횟수는 원래 규칙대로 세고, 인정하지 않은 시도도 세어 화면·리포트에 반영. «1번»은 사람 판정과 달라 되돌림)
- [feedback-238-review-triage.md](./feedback-238-review-triage.md) — PR #238 리뷰 지적 11건 분류·처리 (확정 — 2026-08-17, A·B와 C-1 방향 반영. 나머지는 각 문서의 열린 질문과 이슈로 넘김)
- [feedback-argmax-rules.md](./feedback-argmax-rules.md) — argmax 귀속 계산 규칙(#228) (진행중 — 정규화·동점 미결정, 지금 코드는 argmax를 쓰지 않음)
- [feedback-batch-retransmission.md](./feedback-batch-retransmission.md) — 피드백 배치 재전송 설계(#193) (확정 — 2026-08-28, rep 단위 버퍼로 재전송 §7)
- [feedback-type-detector.md](./feedback-type-detector.md) — 자세 문제 유형 감지기: 무엇을 근거로 결함을 판단할지(#193 2단계) (진행중 — 추천안 미확정. `BACK_BENT`는 다른 방식으로 구현, 깊이는 운동 중 안내로 처리)
- [pattern-analysis-implementation.md](./pattern-analysis-implementation.md) — 패턴 분석 API 구현 계획(BE-07) (확정 — 9개 항목 구현 완료, 포트폴리오 카드 연결)
- [pose-frame-base64-cost.md](./pose-frame-base64-cost.md) — `POST /pose` 프레임을 base64로 보내는 비용 측정 (완료 — 사진 경로가 없어져 해상도 제한은 정할 필요 없음)
- [recommendation-algorithm.md](./recommendation-algorithm.md) — 운동 추천 알고리즘(BE-08): 다음 세션의 강도와 볼륨 (확정 — 강도·볼륨 추천 구현, §11 깊이 단계는 결정 전)
- [streak-card-api.md](./streak-card-api.md) — 메인 화면 스트릭 카드 API: 최장 기록 계산 방식·응답 계약 (확정 — 4항목 사용자 확인·구현·EXPLAIN 측정 완료 2026-09-18)
- [reference-freeze.md](./reference-freeze.md) — 정답지를 한 번 뽑고 고정하기(추출할 때마다 결과가 다른 문제) (방향 확정 — 한 번 뽑고 고정, 구현 방법은 미결정)
- [reference-score-min-knee-variance.md](./reference-score-min-knee-variance.md) — 정답지 min_knee가 측정마다 다른 문제("지터 3.5°"가 맞는지, #256) (진행중 — 측정 방법은 구현했고 입력 영상 확보가 남음)
- [reference-style-and-caching.md](./reference-style-and-caching.md) — 선택한 스타일의 기준 추출·전송·캐싱 설계 (보류 — 스타일 식별자가 없어 진행할 수 없음, 미구현)
- [reference-style-identity.md](./reference-style-identity.md) — 스타일 식별자: 고른 스타일이 채점에 반영되지 않는 문제 (보류 — 설계 초안, 실행 전, 미결정 6건)
- [rep-timing-fps-contract.md](./rep-timing-fps-contract.md) — rep 판정에서 시간을 무엇으로 잴 것인가(#143) (대체 — 300ms 상한을 채택했다가 2026-12-20 제거, 지금은 시간 기준으로 판정)
- [report-aggregation.md](./report-aggregation.md) — 리포트 집계 로직(BE-02, worst 구간·syncRateDetails 등) (확정 — 6개 결정 모두 채택)
- [report-generation-llm.md](./report-generation-llm.md) — 리포트 문장 생성: LLM을 어디에 쓸 것인가 (보류 — 스키마 초안만, "지금 적용 대상 아님"으로 명시)
- [session-detector-ownership.md](./session-detector-ownership.md) — 검출기를 세션마다 둘지 스레드마다 둘지(#164) (확정 — ㄴ안 채택·구현 뒤, 2026-12-23 사진 경로와 함께 제거)
- [session-end-trigger.md](./session-end-trigger.md) — 세션 종료 신호를 누가 보낼지 재검토(ET-A vs ET-B) (확정 — ET-H로 정정, 관련 문서 갱신 완료)
- [session-lifecycle-checklist.md](./session-lifecycle-checklist.md) — 세션 생명주기(상태 관리) 설계 체크리스트 (진행중 — 대부분 구현 완료, `CANCELLED` 상태를 남길지와 reports precompute가 남음)
- [session-liveness-vs-elapsed-time.md](./session-liveness-vs-elapsed-time.md) — 세션이 살아 있는지를 경과 시간으로 볼지 마지막 활동으로 볼지 (확정 — 마지막 활동 기준으로 구현, 남은 항목은 우선순위를 정할 때만 참고)
- [session-resume-and-ai-state.md](./session-resume-and-ai-state.md) — 세션 이어하기와 AI 분석 상태의 유실 (확정 — 구현·통합 검증 완료, AI 상태 저장은 당분간 하지 않음)
- [tts-design.md](./tts-design.md) — TTS 음성 안내 설계 (미상)
- [ux-mitigations-for-technical-limits.md](./ux-mitigations-for-technical-limits.md) — 기술로 해결하기 어려운 한계(프레임 수·촬영 각도·지연·정확도·서버 용량·종목 수)를 UX로 보완하기 (보류 — 후보·추천 순서까지, 템포 유도는 실기기에서 비교하기 전 가설)
- [camera-position-check.md](./camera-position-check.md) — 첫 운동 전 카메라 위치 확인: 전신·정면 판정과 자동 시작 (진행중 — 앱에 구현, 기준값 미확정·실기기 확인 전)
- [verdict-report.md](./verdict-report.md) — 판정 오류 신고: 리포트에서 회차를 신고하고 관리자가 정한 정답만 라벨로 내보내기 (진행중 — 구현, 이유 항목·동의 범위 미확정·실기기 확인 전)
- [judgement-rule-version.md](./judgement-rule-version.md) — 판정 규칙 버전: 세션에 어떤 규칙과 점수 기준으로 판정했는지 남기기 (진행중 — 구현, 이름 형식·저장 방식 미확정·실제 서버 확인 전)
- [session-delivery-counts.md](./session-delivery-counts.md) — 운동 데이터가 휴대폰·AI·백엔드·DB 중 어느 구간에서 빠졌는지 세기 (진행중 — 구현·로컬 유실 실험 완료, 방법 미확정·실기기 확인 전)
- [judgement-drift.md](./judgement-drift.md) — 운영 판정이 나빠진 것을 정답 없이 알아채기: 최근 7일을 앞 28일과 비교 (진행중 — 구현·망가뜨린 좌표로 측정, 기준 미확정·운영 데이터 확인 전)
- [withdrawal-with-active-session.md](./withdrawal-with-active-session.md) — 진행 중 세션이 있는 회원의 탈퇴 처리 (확정 — 완화책 구현·배포 완료, 판정 컬럼 교체 완료)
- [worst-section-rep-resolution.md](./worst-section-rep-resolution.md) — worst 구간을 rep과 초 중 어느 단위로 계산할 것인가(#78) (진행중 — 영향 규모는 측정했지만 실제 데이터로 재현하지 못함)
- [youtube-coordinate-harvest.md](./youtube-coordinate-harvest.md) — 유튜브 영상에서 좌표 확보(스쿼트 폼 평가 조정용) (보류 — 확인할 것이 많고 할지 정하지 않음)

## 아키텍처·서비스 통합

- [ai-auth-token-flow.md](./ai-auth-token-flow.md) — AI 인증 토큰 흐름(분기 I 재검토) (대체 — 공개 토큰을 없애고 세션 nonce 사용)
- [ai-backend-coupling.md](./ai-backend-coupling.md) — AI↔Backend 결합 방식(분기 A~I) (확정 — H2 프론트 직접 호출 등 다수 채택)
- [ai-session-ownership-verification.md](./ai-session-ownership-verification.md) — 세션 소유권 검증: 사용자 확인은 채널①에서만(#187) (확정 — 세션 비밀값 검사 구현 완료, 실행 재현은 하지 않음)
- [api-improvement-opportunities.md](./api-improvement-opportunities.md) — 지금까지 만든 API 점검 (확정 — 9개 항목 모두 커밋 반영 완료)
- [resource-ownership-403-vs-404.md](./resource-ownership-403-vs-404.md) — 다른 사람의 리소스에 403과 404 중 무엇을 반환할지 (확정 — 2026-09-23 C 채택: 개인 소유 404·그룹 403, 로그는 구분하지 않음)
- [architecture-review-2026-08-11.md](./architecture-review-2026-08-11.md) — 아키텍처 회고: 결함, 다시 설계한다면, 점수 (분석 — 새 결정 없음, 결함 ⑤·⑥은 철회)
- [circuit-breaker-worker-aggregation.md](./circuit-breaker-worker-aggregation.md) — 서킷브레이커가 워커 3개의 실패율을 합쳐 계산하는 문제(#556) (확정 — 워커별로 서킷을 나눠 구현, main 반영)
- [grpc-integration-checklist.md](./grpc-integration-checklist.md) — gRPC 좌표 송수신(AI↔Backend) 설계 체크리스트 (진행중 — 일부 완료, 관련 이슈 열려 있음)
- [grpc-vs-webclient.md](./grpc-vs-webclient.md) — gRPC vs WebClient·RestClient 통신 방식 (결정 — 2026-12-30 RestClient + nginx 전환, 구현 전)
- [grpc-webclient-empirical-comparison.md](./grpc-webclient-empirical-comparison.md) — gRPC vs WebClient 비교 측정 세 차례(EC2, 2026-09-10): nginx 홉 0.1~0.8ms, 대조군(k6)에서는 ghz와 반대 결론이 나옴. **채택 미결정, 코드는 브랜치에만 있음**
- [grpc-webclient-production-client-round.md](./grpc-webclient-production-client-round.md) — 2차: 운영에서 쓰는 클라이언트로 지연 재측정 (완료 — 2026-09-10, gRPC가 더 빠름. 채택은 미결정)
- [grpc-webclient-transport-cost-breakdown.md](./grpc-webclient-transport-cost-breakdown.md) — 3차: gRPC와 WebClient의 시간 차이 1.8ms가 어디서 오는지 측정 (완료 — 2026-09-10, 대부분 클라이언트 쪽. 채택은 미결정)
- [latency-perception.md](./latency-perception.md) — 지연 시간(ms·s)이 뜻하는 것과 ShadowFit 컴포넌트별 값 (분석 — 참고 문서, 값은 대부분 추정치)
- [observability-correlation-id.md](./observability-correlation-id.md) — 관측성 1차: correlation id 전파와 커스텀 메트릭 (확정 — PR #54, AI 구간 지표는 2026-11-23 추가)
- [measurement-status-contract.md](./measurement-status-contract.md) — 0회 세션의 «왜 0 인가»: 완료 통보에 측정 상태(NO_POSE·NOT_FULLY_VISIBLE·NO_REP)를 함께 보내기. 임계값 없이 AI 카운터로만 판정, 기본값 0=측정됨 (결정·구현됨)
- [outbox-retention-cleanup.md](./outbox-retention-cleanup.md) — outbox_events 보존 정리(#793): 보존 방식·DELETE 모양·인덱스·다중 인스턴스·관측, 정리 DELETE ↔ markSent 락 가설 (확정 — SENT 7일·FAILED 90일, PK 순서로 삭제, 구현됨. 락 측정은 남음)
- [outbox-reliable-messaging.md](./outbox-reliable-messaging.md) — 비동기 통보를 유실 없이 보내기(Outbox, 세션 종료 통보 유실 E1) (확정 — 설계·구현·측정·리뷰 반영 완료)
- [pose-batch-midflight-cancellation.md](./pose-batch-midflight-cancellation.md) — SavePoseDataBatch mid-flight 취소(#206 B-2)가 필요한지 판단 (보류 — 재측정은 끝났고 채택 여부 미결정)
- [production-signal-checklist.md](./production-signal-checklist.md) — 백엔드 운영 준비 체크리스트(8개 기법) (진행중 — 관찰 기록 위주, mid-flight 취소는 미결정)
- [r276-retry-followup.md](./r276-retry-followup.md) — #276 재시도 후속: 남은 실험 목록에 적힌 것보다 남은 일이 적음 (진행중 — 백오프도 이미 측정돼 있음, 남은 실험은 할지 미결정)
- [redis-adoption.md](./redis-adoption.md) — Redis를 도입할지, 도입한다면 어디에 쓸지 (반증 — 1순위로 추천한 JWT 블랙리스트가 필요 없어진 것 확인)
- [redis-introduction.md](./redis-introduction.md) — Redis 도입: MySQL로 부족한지 확인 (확정 — 쓰지 않기로 결론, 면접 자료로 활용)

## 인증·계정·보안

- [admin-page-scope.md](./admin-page-scope.md) — 관리자 페이지 범위·필터 항목 (확정 — 별도 웹+페이지 번호 등 다수 확정)
- [admin-role-provisioning.md](./admin-role-provisioning.md) — 관리자 권한을 주는 방법(가입 시 스스로 지정하던 방식 대체) (확정 — 2026-10-09 신청 기능 없이 수동 SQL로만)
- [attack-surface-review-2026-12-09.md](./attack-surface-review-2026-12-09.md) — 공격받을 수 있는 지점 점검: 입구 셋(api·ai·admin)과 부족한 방어, 코드 밖 보안 자동화 (진행중 — 점검 완료, AI 프레임 요청 제한 등 일부 조치 완료)
- [ipv6-support.md](./ipv6-support.md) — IPv6 만 있는 망 지원: 변환에 맡길지 서버도 IPv6 를 받을지, 열면 깨지는 요청 제한 (보류 — 가 추천, 시험 망 확인 전)
- [external-integration-candidates.md](./external-integration-candidates.md) — 외부 통합 후보 비교(OAuth2/S3/푸시/결제/검색) (보류 — 추천만, 이후 S3·푸시는 다른 기능에서 사용)
- [hash-function-selection.md](./hash-function-selection.md) — 해시·체크섬 함수: 목적별 분류와 고르는 방법 (확정 — 참고용)
- [app-usage-events.md](./app-usage-events.md) — 앱에서 어디까지 하다 그만두는지: 이벤트 9개, 우리 서버와 외부 도구 비교, 끊김·중복 처리 (확정 — 선택 동의한 회원만, 우리 서버에 90일, #1452)
- [oauth-implementation-considerations.md](./oauth-implementation-considerations.md) — OAuth2 소셜 로그인을 넣기 전에 정할 것 (보류 — OAuth를 할지(D1)부터 미결정, 구현 없음)
- [token-lifecycle.md](./token-lifecycle.md) — 토큰 수명 설계: #135·#137·#136 (확정 — 1인 1세션·재사용 탐지·블랙리스트 제거·access 30분, 구현 완료)

## 인프라·운영

- [backup-restore-rto-rpo.md](./backup-restore-rto-rpo.md) — 백업·복구에 걸리는 시간 측정 (완료 — #202 측정 완료, 병렬 덤프 등은 다루지 않음)
- [binlog-shipper-ops.md](./binlog-shipper-ops.md) — 운영용 binlog 반출기: 측정용 스크립트를 운영에서 쓸 수 있게 만들기 (완료 — 2026-12-17 `binlog-shipping.md`로 적용, D1·D3·D4·D6은 추천과 다름)
- [automation-and-data-pipeline-candidates.md](./automation-and-data-pipeline-candidates.md) — 자동화·데이터 파이프라인 보강 후보: 운영·인프라·모니터링·배포·로그·의존성·Spring·API·FastAPI·데이터·DB·캐시·프론트·QA·테스트·성능·문서에서 아직 사람이 하는 일과 문제가 생겨도 알 수 없는 곳 (보류 — 후보·추천 순서까지, 운영 피드 사진 볼륨 누락은 결함)
- [major-version-upgrade-policy.md](./major-version-upgrade-policy.md) — 메이저 버전업 2건(springdoc 3.x·Gradle 9) (대체됨 — 2026-12-24 Boot 4.2.1 이전)
- [spring-boot-4-migration-feasibility.md](./spring-boot-4-migration-feasibility.md) — Spring Boot 3.5.16 → 4.2.1 이전: 조사 결과와 옮기면서 확인한 것, Jackson 3 전환(§10)
- [replication-lag-and-semisync.md](./replication-lag-and-semisync.md) — 복제: 한 대가 죽어도 서비스할 수 있는지와 그 비용 (진행중 — 조건부 결론, 다른 AZ는 측정하지 않음)
- [two-server-architecture.md](./two-server-architecture.md) — 서버를 두 대로 늘릴 때의 구성·월 비용·옮기는 순서 (확정 — 지금 구성 유지, 옮길 때는 로드밸런서+앱 2대. 설계만, 옮기는 기준값은 미정)
- [rpo-rto-targets.md](./rpo-rto-targets.md) — RPO·RTO 목표 정하기 (확정 — 백업+binlog는 서버 밖에 저장, 리플리카 보류, 반동기 미채택, 목표 RTO 확정. 반출 주기는 60초로 정했다가 운영에서 5분으로 적용(binlog-shipping.md))
- [reverse-proxy-and-tls.md](./reverse-proxy-and-tls.md) — 리버스 프록시·TLS 종료: nginx를 넣어야 하나 (확정 — 앞단 Caddy로 구현, 본문은 배포 서버가 없던 때의 검토)

## 포트폴리오·전략·서사

- [db-portfolio-roadmap.md](./db-portfolio-roadmap.md) — 백엔드 DB 포트폴리오 로드맵 (진행중 — 1~3순위와 «1초 평균 집계» 위치는 정리됨, 4순위 이하는 다시 검토 필요)
- [portfolio-benchmark.md](./portfolio-benchmark.md) — 비슷한 포트폴리오 비교: 채울 키워드와 강조할 차별점 (확정 — 정정 내용을 반영한 참고 자료)
- [professor-vision-backend-impact.md](./professor-vision-backend-impact.md) — 교수님 피드백 3가지가 백엔드에 주는 영향 (분석 — 모임·트레이너 연계 일부는 다른 문서에서 채택)
- [product-direction-trainer-homework.md](./product-direction-trainer-homework.md) — 제품 방향: 강사 숙제형 + 단계 진행 + 영상 없는 기준 동작(3D 애니메이션·시범 캡처) (보류 — 방향 합의, 시작 시점 미정)
- [project-destination-and-exit-criteria.md](./project-destination-and-exit-criteria.md) — 프로젝트의 목표와 종료 조건 (확정 — 종료 조건 E1~E4 확정, 일부 세부만 미결정)

## 색인에 늦게 오른 문서

2026-12-10 문서 검사(`.github/scripts/docs_link_check.py`, §6-15)에서 색인에 없는 것을 찾아 추가한 문서입니다. 본문을 다시 읽고
정하기 전까지 상태는 위 기준대로 **미상**으로 둡니다. 제목은 각 문서의 첫 제목을 그대로 옮겼습니다. 카테고리를 정하면 위 절로 옮깁니다.

- [ai-frame-path-backpressure.md](./ai-frame-path-backpressure.md) — 프레임 경로 백프레셔 설계: 재시도·순서 보장·유실 감지가 없는 문제를 어떻게 할까 (확정 — 사진 경로는 그대로 두기로 했고 이후 제거, 좌표 경로는 다시 보내기)
- [ai-glue-code-orjson.md](./ai-glue-code-orjson.md) — 글루 코드 경량화: orjson으로 바꾸면 프로세스 1개의 처리량이 오르나 (반증 — 효과는 확인했지만 2026-12-24에 보안 경고로 제거)
- [ai-reference-extraction-process.md](./ai-reference-extraction-process.md) — 기준 영상 추출을 실시간 워커에서 떼어 내기 (구현함, 배포 전)
- [ai-result-spool.md](./ai-result-spool.md) — AI 서버가 재시작해도 운동 결과를 잃지 않기: 파일 보관 (구현함, 배포 전 — 2026-12-27)
- [ai-worker-routing-load-imbalance.md](./ai-worker-routing-load-imbalance.md) — AI 워커 라우팅 부하 불균형: 그룹이 동시에 운동하면 실제로 문제가 되는가 (보류 — 분석만, 함께 시작하는 UX를 만들 때 다시 검토)
- [architecture-improvement-candidates.md](./architecture-improvement-candidates.md) — 아키텍처·설계 개선 후보: 서버 한 대 구조와 코드 설계에서 무엇을 언제 바꿀지 (보류 — 항목별 결정, 일부 구현. RDS는 쓰지 않기로 확정)
- [complete-callback-late-retry.md](./complete-callback-late-retry.md) — CompleteAnalysis 콜백 유실 — «느린 재시도» (#799), 회차 좌표의 늦은 재시도 (확정 — 구현됨)
- [failover-app-reconnect.md](./failover-app-reconnect.md) — DB 페일오버 때 앱이 새 DB에 다시 연결하는 방법: 후보와 측정 (측정 완료 — 2026-11-08, 운영에 쓸 방법은 미결정)
- [friend-status-streak-fanout-experiment-design.md](./friend-status-streak-fanout-experiment-design.md) — 친구 현황의 연속 출석(streak) 쿼리 N+1 측정 설계: `GET /friends` · `GET /groups/{id}/members/status` (진행중 — 로컬 1차 측정 완료, EC2 측정과 채택은 미정)
- [goal-domain-design.md](./goal-domain-design.md) — 운동 목표(Goal) 도메인 설계 (BE-06) (확정 — 2026-08-30, 최근 7일 rolling window)
- [group-full-user-journey-scenario.md](./group-full-user-journey-scenario.md) — 그룹 사용자의 전체 흐름(가입~이벤트 발행) 부하 측정 (완료 — 300연결에서 실패 0, 로컬 실패는 개발 서버의 한계)
- [group-websocket-capacity-deep-dive.md](./group-websocket-capacity-deep-dive.md) — 그룹 WebSocket 캐파시티 깊이 파기 — 지금 짠 코드가 실제로 어떻게 동작하나 (미상)
- [group-websocket-heartbeat.md](./group-websocket-heartbeat.md) — 그룹 WebSocket에 heartbeat(ping/pong)를 도입할지 (확정 — 2026-08-31 도입하지 않음, 끊김 감지가 이미 1~2초)
- [lunge-and-set-backend.md](./lunge-and-set-backend.md) — 런지·세트·종목 선택: 백엔드에서 정해야 할 세 가지 (확정 — 종목 코드·세트 저장·런지 횟수 측정 구현)
- [lunge-repetition-counting.md](./lunge-repetition-counting.md) — 전방 런지 반복 횟수 측정 (확정 — 구현 완료, 완전 측면 촬영만 지원, 사람이 센 횟수와의 비교는 남음)
- [multiuser-realtime-sync.md](./multiuser-realtime-sync.md) — 다중사용자 실시간 동기화(파트너·그룹운동·대전) (확정 — 2026-08-30 채택)
- [mysql-8.4-upgrade.md](./mysql-8.4-upgrade.md) — MySQL 8.0.46 → 8.4.13 올리기 — 로컬 업그레이드 시험과 머지 전 백업 (제안)
- [on-device-landmarks-input-design.md](./on-device-landmarks-input-design.md) — 폰에서 찾은 관절 좌표를 ai-server가 받는 방법 상세 설계 (ADR-0014 1·3단계) (확정 — 구현 완료)
- [on-device-pose-detection.md](./on-device-pose-detection.md) — 자세 인식을 폰으로 옮길 것인가: 서버비와 정확도로 비교한 A안·B안 (확정 — 2026-12-07 A안(관절 인식만 폰으로))
- [per-process-ceiling-box-generalization.md](./per-process-ceiling-box-generalization.md) — GIL·N=3 결론이 다른 서버에서도 맞는가 (#589) (확정 — SMT를 끄면 N=2, SMT 조건이 같으면 vCPU 수에 비례. 일부 후속 측정은 미결정)
- [pool-sizing-10-20-topology-comparison.md](./pool-sizing-10-20-topology-comparison.md) — 커넥션 풀 10~20: 서버 2대와 3대 구성 비교 분석 (분석 완료 — 2026-09-04, 풀 크기는 미결정)
- [pool-sizing-topology-isolation-design.md](./pool-sizing-topology-isolation-design.md) — 풀 사이징: 커넥션 대기 시간이 10배 넘게 차이 난 원인 찾기 (완료 — 원인은 App 컨테이너 배포, 브리지 네트워크가 그 일부)
- [pose-json-backfill-query.md](./pose-json-backfill-query.md) — `pose_data.joint_coordinates`로 판정을 다시 검증하는 쿼리: 포트폴리오 사례로 만들 것인가, 무엇을 잴 것인가 (완료 — 측정 완료, 포트폴리오에서의 위치만 미정)
- [r276-lock-root-cause-fix.md](./r276-lock-root-cause-fix.md) — #276 근본 해결: 재시도가 아니라 «중복 하나가 파티션 끝을 잠그는» 원인 없애기 (확정 — READ COMMITTED 적용, 자연키 PK는 비용 측정 후 미결정)
- [redesign-from-scratch-2026-09-11.md](./redesign-from-scratch-2026-09-11.md) — 처음으로 돌아간다면: 재설계 후보 (2026-09-11) (분석 — 회고, 새 결정 없음)
- [social-cheer-and-group-feed.md](./social-cheer-and-group-feed.md) — Decision: 친구 현황·재촉하기·모임 피드·출석 캘린더 — 레퍼런스 화면을 어디까지, 어떤 구조로 (미상)
- [squat-repetition-counting.md](./squat-repetition-counting.md) — 스쿼트 반복 판정 근거와 검증 범위 (확정 — 구현 완료, 하프 스쿼트 기준값은 실촬영 검증 전)
- [sse-capacity-deep-dive.md](./sse-capacity-deep-dive.md) — SSE 캐파시티 깊이 파기 — 트레이너 모니터링이 실제로 어떻게 동작하나 (미상)
- [sse-vs-websocket-review-depth.md](./sse-vs-websocket-review-depth.md) — SSE vs WebSocket — 기술 리뷰(면접) 소재로 뭐가 나은가 (미상)
- [trainer-live-monitoring.md](./trainer-live-monitoring.md) — 실시간 트레이너 모니터링(SSE) (확정 — rep 단위 중계로 구현, 동시 연결 500개까지 측정 2026-08-30)
- [weekly-json-table-query-tuning.md](./weekly-json-table-query-tuning.md) — 주간 요약 B층 `JSON_TABLE` 쿼리 — 튜닝할 것인가, 무엇으로 할 것인가 (미상)
- [weekly-monthly-stat-preaggregation.md](./weekly-monthly-stat-preaggregation.md) — 주간/월간 통계를 미리 집계할지 검토 (보류 — 지금은 시작할 근거가 없음)

---
총 159개 파일(README 제외, 2026-12-26 기준). 처음 작성: 2026-09-04, 늦게 오른 문서 추가: 2026-12-10. 이제 PR마다 CI(`docs-check`)가 색인에 빠진 문서가 있는지 검사합니다.
