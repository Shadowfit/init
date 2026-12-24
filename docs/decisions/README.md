# decisions/ 인덱스

이 폴더는 파일을 이동/재배치하지 않고 그대로 둔 채, 카테고리별 탐색만 회복하기 위한 인덱스다. 새 decision 문서를 추가하면 이 README에도 한 줄을 같이 추가할 것.

**상태 표기 기준** — 파일 안에 실제로 적힌 결론에 근거해 판정했다. 근거를 못 찾은 파일은 추측하지 않고 **미상**으로 남겼다.
- **확정**: 결정되어 적용됨(구현·머지·사용자 confirm 완료)
- **반증**: 가설이 실측으로 뒤집혔거나 revert됨
- **진행중**: 일부 확정·일부 미결, 다음 라운드로 이어짐
- **보류**: 설계만 하고 착수/실행 미결정
- **미상**: 파일 tail만으로 결론을 판단할 근거가 부족함(재분류 시 본문 확인 필요)

## AI 성능·동시성

- [ai-channel-pool-hardening.md](./ai-channel-pool-hardening.md) — AI 채널 풀 장애 재배치·강화 (보류 — 부하 중 장애 빈도 실측 2회 모두 답 못 냄, 인프라 이슈로 이관)
- [ai-coresidency-capacity.md](./ai-coresidency-capacity.md) — 동거 용량 실측("156세션은 혼자 살 때 값") (진행중 — 다음 라운드 등록, 채택은 미결)
- [ai-cross-vm-affinity-probe.md](./ai-cross-vm-affinity-probe.md) — VM간 세션 어피니티 축소 검증 (보류 — 설계만, AWS 실행 미착수)
- [ai-horizontal-scaling.md](./ai-horizontal-scaling.md) — AI 수평 확장 — 세션 상태를 누가 갖는가 (보류 — 2대 실측 없음, §8 미측정 다수)
- [ai-load-budget.md](./ai-load-budget.md) — AI 서버 부하 버짓/베이스라인 측정 (미상)
- [ai-multiprocess-deployment-review.md](./ai-multiprocess-deployment-review.md) — AI 다중 프로세스 배포 코드 리뷰 (확정 — fork+COW 착수 안 함으로 결론)
- [ai-multiprocess-frame-routing.md](./ai-multiprocess-frame-routing.md) — 프로세스 분리 후 프레임 라우팅 버그 3종 (진행중 — 버그는 고쳤으나 N=3+동거 실측 남음)
- [ai-process-ceiling-cause.md](./ai-process-ceiling-cause.md) — 프로세스당 천장 원인 — GIL·이벤트루프·스레드풀 (보류 — 문서 tail 기준 "판은 미착수")
- [ai-receive-path-scaling.md](./ai-receive-path-scaling.md) — 16코어 중 9.5만 쓰는 마지막 후보 확인 (보류 — 격자가 "어디"만 답하고 "왜"는 다음 판)
- [ai-sticky-routing.md](./ai-sticky-routing.md) — AI 수평확장 — 스티키 라우팅 채택 여부 (진행중 — 추천 갱신, 선결 이슈·미측정 남음)
- [ai-sticky-routing-probe.md](./ai-sticky-routing-probe.md) — 스티키 라우팅 축소 측정 (확정 — 재실행 완료, "이미 갈라진 부하" 캐비엇 완전히 닫힘)
- [ai-worker-load-soak-experiment.md](./ai-worker-load-soak-experiment.md) — AI 워커 soak — 부하 중 자발적 장애 빈도 (보류 — 원 질문 미답인 채 스레드 종결, 원인 후보 3개 다 미확정)
- [detector-pool-ceiling-formula.md](./detector-pool-ceiling-formula.md) — 검출기 풀 상한 공식 실측 (보류 — 절편 708 정체 미상, 한 기계·한 워크로드 값)
- [per-process-ceiling-cause.md](./per-process-ceiling-cause.md) — 프로세스당 천장 «원인» 판별 설계 (확정 — 제목에 "§8·§9 실행 완료 2026-08-24")
- [per-process-ceiling-variance.md](./per-process-ceiling-variance.md) — 천장이 11% 흔들리는 이유(응답모드×GIL) (보류 — 설계 초안, 착수 미결정)

## DB·스토리지

- [covering-index-write-throughput.md](./covering-index-write-throughput.md) — 커버링 인덱스 쓰기 처리량(ms) 실측 설계 (보류 — 설계 초안, 착수 미결정)
- [durability-relaxation-inversion.md](./durability-relaxation-inversion.md) — 내구성 완화했는데 더 느려지는 이유 (반증 — 그룹커밋 붕괴 가설(H1) 재반증, 이 조건에선 완화 이득 없음)
- [mysql-vs-postgresql.md](./mysql-vs-postgresql.md) — MySQL vs PostgreSQL (확정 — MySQL 유지 권고, 근거를 실측+운영여력으로 재정리)
- [online-ddl-vs-blocking-alter.md](./online-ddl-vs-blocking-alter.md) — 무중단 스키마 변경(pt-osc) 96분 차단 ALTER 재측정 (확정 — 실측 완료, 수치 오류 정정·전파처 5곳 교정 완료)
- [large-table-ddl-in-deploy.md](./large-table-ddl-in-deploy.md) — 큰 테이블 DDL 과 배포(부팅 중 Flyway·5분 헬스 대기·자동 롤백) — INSTANT 만 싣기, Flyway 락 대기 10초 (적용·확정)
- [erasure-survives-restore.md](./erasure-survives-restore.md) — 백업 속 탈퇴자가 복원으로 되살아나지 않게 — 파기 기록(V44)·S3 반출·복원 때 재삭제 (적용·확정)
- [slow-query-log.md](./slow-query-log.md) — 운영 MySQL 느린 쿼리 기록(0.5초)·SlowQueries 지표·3일 회전, 배포마다 MySQL 이 다시 뜨는 것 발견 (적용·확정)
- [db-socket-timeout.md](./db-socket-timeout.md) — DB 가 응답 없이 사라졌을 때 기다림의 상한(소켓 60초·연결 5초), Flyway 연결 분리 (적용·확정)
- [binlog-shipping.md](./binlog-shipping.md) — 운영 binlog 5분 반출 + 시각 지정 복구(--binlogs --until), 잃는 양 하루 → 약 5분, 반출 멈춤 알람 (적용·확정)
- [partition-hole-drop-significance-retest.md](./partition-hole-drop-significance-retest.md) — 파티션 구멍→DROP +13% 유의성 재측정 설계 (보류 — 설계 초안, 착수 미결정)
- [pool-cliff-vs-concurrency.md](./pool-cliff-vs-concurrency.md) — 풀 사이징 cliff가 동시성에 따라 움직이는가 (진행중 — 1순위 용의자 반증됨, 커밋 내구성·rep 간격 등 미결 다수)
- [pose-batch-idempotency-implementation.md](./pose-batch-idempotency-implementation.md) — pose_data 멱등 구현(세션 단위) (확정 — 세션 단위 채택, 실측으로 원인 재확인)
- [pose-batch-idempotency-vs-partition.md](./pose-batch-idempotency-vs-partition.md) — pose_data 적재 멱등성과 파티션 충돌(#188) (진행중 — 참조무결성·멱등성 목록화라는 다음 질문을 엶)
- [pose-data-partition-fk-tradeoff.md](./pose-data-partition-fk-tradeoff.md) — pose_data 파티셔닝과 FK 제거 트레이드오프 (확정 — A2/B5 확정, 실구현 완료)
- [pose-ingest-downsampling.md](./pose-ingest-downsampling.md) — pose_data 적재 다운샘플링("1초 평균") (확정 — PR #53 실착수 완료, 이후 여러 차례 재측정도 완료)
- [projection-end-to-end-remeasure.md](./projection-end-to-end-remeasure.md) — projection "−98.7%"가 API 레벨에서 얼마인지 재측정 설계 (보류 — 실행 미착수, 미결정 5건)
- [querydsl-adoption.md](./querydsl-adoption.md) — 동적 쿼리 계층(QueryDSL/Criteria) 도입 여부 (확정 — 여러 항목 확정, Criteria 직접사용·Specification 병용 모두 기각)
- [representative-frame-copy-and-raw-retention.md](./representative-frame-copy-and-raw-retention.md) — 리포트의 대표 자세 좌표를 원본 보존 기간 밖에 따로 두기 (확정 — V45 로 구현, 원본 보존 기간 단축은 미결)
- [report-read-path.md](./report-read-path.md) — 리포트 기능 읽기 경로 감사 — 병목·갭·로드맵 (미상)
- [resolution-tiers.md](./resolution-tiers.md) — 해상도 티어 다중 그레인 롤업 설계 (미상 — 설계 방향만 tail에 보임, 실행 여부 불명)
- [row-shape-partition-interaction.md](./row-shape-partition-interaction.md) — pose_data 행 모양×파티션 상호작용 (보류 — 제목에 "미실행" 명시)
- [schema-migration-tracking.md](./schema-migration-tracking.md) — 스키마 마이그레이션 적용 이력 추적 방법 (진행중 — #115 관측 피해는 해소 확인, 일부 미검증 남음)
- [skewed-distribution-optimizer-estimates.md](./skewed-distribution-optimizer-estimates.md) — 치우친 분포에서 옵티마이저 추정·계획이 바뀌는가: 대상 쿼리(주간 JSON_TABLE·대시보드 skip scan)·치우칠 축·통계 팔·시드 설계 (분기점 — 결정 전)
- [session-index-composition.md](./session-index-composition.md) — exercise_sessions 인덱스 구성(떼기 아닌 합치기) (확정 — 2026-08-07 confirm, 마이그레이션 반영)

## 부하테스트 방법론·실험 설계

- [async-pool-backpressure-experiment.md](./async-pool-backpressure-experiment.md) — `@Async` 풀·서킷브레이커 백프레셔("AI 멈추면 Spring은 무엇을 쌓는가") (보류 — 큐 길이 측정 방법 자체가 막혀 H1 여전히 미답)
- [async-pool-queue-instrumentation.md](./async-pool-queue-instrumentation.md) — `applicationTaskExecutor` 큐 길이 계측 채널 설계 (보류 — 채널 선택·재실험 착수 미결정)
- [commit-count-and-mysql-metrics.md](./commit-count-and-mysql-metrics.md) — 커밋 횟수 레버와 MySQL 지표 4차 실측 설계 (보류 — 설계만, 실행 전)
- [e2e-regression-detector-seam.md](./e2e-regression-detector-seam.md) — E1 회귀를 저장소 안에서 돌리기 위한 이음매 설계 (확정 — 방향 B·세부 셋 확정, 사용자 confirm)
- [experiment-inventory.md](./experiment-inventory.md) — 실험 재고 — Spring·MySQL·AI 세 파트 남은 측정 (진행중 — 계속 갱신되는 살아있는 재고표)
- [four-axes-depth-experiments.md](./four-axes-depth-experiments.md) — DB 외 네 축 실험 설계 (보류 — 실행 미착수, 종료조건 기준 잉여로 명시)
- [h3-neighbor-starvation-conditions.md](./h3-neighbor-starvation-conditions.md) — H3(옆이 굶는 조건)는 이 박스에서 시험 불가 (반증 — H3가 "반증 아니라 미시험"이었고, 이 박스에선 조건 자체가 성립 안 함)
- [load-test-glossary.md](./load-test-glossary.md) — 부하테스트 용어집 (확정 — 참고자료, 용어 정의 자체는 안정)
- [load-test-strategy.md](./load-test-strategy.md) — 3-tier(프론트·AI·백엔드) 부하테스트 전략 (확정 — 다른 실험 문서들의 기준점)
- [loadtest-payload-uniqueness.md](./loadtest-payload-uniqueness.md) — 부하 페이로드를 매번 다르게 만드는 법(멱등키 충돌) (확정 — 마이그레이션 버전 재정렬로 해소)
- [observability-overhead-under-ai-load.md](./observability-overhead-under-ai-load.md) — 관측 스택 동거 비용(Q5) (보류 — 설계만, 단독 라운드보다 다음 從 라운드에 얹는 걸 추천)
- [outbox-batch-throughput-ceiling.md](./outbox-batch-throughput-ceiling.md) — outbox 완결 처리량 천장(#573 3차) (보류 — rig은 있으나 실행한 적 없음)
- [pool-sizing-10-20-experiment-design.md](./pool-sizing-10-20-experiment-design.md) — 커넥션 풀 사이징 재실험 설계 — 10~20 사이 좁히기 (보류 — EC2 라운드 착수 승인 등 실행 전 확인 필요, 미착수)
- [r10-loadgen-topology.md](./r10-loadgen-topology.md) — R10 무대 — 부하기를 대상 박스에 둘 것인가 (진행중 — 분기 확정, EC2 실행은 0판)
- [read-path-spike-test.md](./read-path-spike-test.md) — 읽기 경로 스파이크 테스트 (확정 — 사용자 confirm 후 EC2 2대 무인 라운드 실행 완료)
- [round-to-round-nonreproducibility.md](./round-to-round-nonreproducibility.md) — 라운드를 건너면 절대값이 안 맞는 이유(+17.7%) 설계 (진행중 — 방향 제시, 축 0 실험 필요)
- [session-spread-sweep.md](./session-spread-sweep.md) — 세션 분산도 스윕("100세션은 잰 값이 아니다") (보류 — 실행 미착수, 從 스윕만 결정됨)
- [slo-baseline.md](./slo-baseline.md) — 판정선과 SLO — "얼마면 나쁜 건가" (확정 — baseline/threshold 원칙 확정, 개별 값은 대부분 의도적으로 비움)

## 세션·도메인 로직

- [2026-05-27-channel-and-youtube-review.md](./2026-05-27-channel-and-youtube-review.md) — 실시간 채널 심층분석 + 유튜브 좌표 활용 가능성 검토 기록 (미상)
- [counted-reps-vs-scored-attempts.md](./counted-reps-vs-scored-attempts.md) — 센 반복만 채점하면 리포트가 좋게만 나온다 — 인정 반복·채점 시도 분리 (확정 — 2026-10-21 «2번»: 횟수는 원래 규칙, 미인정 시도를 세어 화면·리포트에 반영. «1번» 은 사람 판정과 충돌해 되돌림)
- [feedback-238-review-triage.md](./feedback-238-review-triage.md) — PR #238 리뷰 지적 11건 분류·처리 (진행중 — 일부 반영, 수단·상한·지터 실측 등 열린 질문 다수)
- [feedback-argmax-rules.md](./feedback-argmax-rules.md) — argmax 귀속 계산 규칙(#228) (진행중 — 결정은 났으나 정답지 기울기 실측 등 미검증 다수)
- [feedback-batch-retransmission.md](./feedback-batch-retransmission.md) — 피드백 배치 재전송 설계(#193) (확정 — 버퍼·flush 규칙 구현 세부 확정)
- [feedback-type-detector.md](./feedback-type-detector.md) — 자세 문제 유형 감지기 — 결함 판단 근거(#193 2단계) (진행중 — 정답지 지터 측정 가능해졌으나 실값 미기록)
- [pattern-analysis-implementation.md](./pattern-analysis-implementation.md) — 패턴 분석 API 구현계획(BE-07) (확정 — 9개 항목 구현 완료, 포폴 카드 연결)
- [pose-frame-base64-cost.md](./pose-frame-base64-cost.md) — POST /pose 프레임 base64 비용 실측 (보류 — 해상도 캡 도입 여부 미결정, 실기기 촬영본 검증 필요)
- [recommendation-algorithm.md](./recommendation-algorithm.md) — 운동 추천 알고리즘(BE-08) (미상)
- [streak-card-api.md](./streak-card-api.md) — 메인 화면 스트릭 카드 API — 최장 기록 계산 방식·응답 계약 (확정 — 4항목 confirm·구현·EXPLAIN 실측 완료 2026-09-18)
- [reference-freeze.md](./reference-freeze.md) — 정답지를 한 번 뽑고 고정한다(추출 비결정성) (확정 — 원인 규명 완료, 대응 방향 확정, 이슈 닫힘)
- [reference-score-min-knee-variance.md](./reference-score-min-knee-variance.md) — 정답지 min_knee 판별 변동("지터 3.5°"의 진위, #256) (진행중 — 측정 방법은 이미 구현돼 있음, 입력 자산 확보가 남은 과제)
- [reference-style-and-caching.md](./reference-style-and-caching.md) — 선택형 스타일 기준 추출·전송·캐싱 설계 (보류 — 스타일 식별자 부재로 막힌 지점 확인, 미구현)
- [reference-style-identity.md](./reference-style-identity.md) — 스타일 식별자 — 고른 게 채점에 안 닿는 문제 (보류 — 설계 초안, 실행 미착수, 미결정 6건)
- [rep-timing-fps-contract.md](./rep-timing-fps-contract.md) — rep 판정의 시간 축을 무엇으로 둘 것인가(#143) (진행중 — 비교표는 있으나 가시성·동시세션 비용 미검증)
- [report-aggregation.md](./report-aggregation.md) — 리포트 집계 로직(BE-02, worst구간·syncRateDetails 등) (확정 — 6개 결정 일괄 채택)
- [report-generation-llm.md](./report-generation-llm.md) — 리포트 문장 생성 — LLM을 어디에 붙일 것인가 (보류 — 스키마 초안만, "지금 적용 대상 아님"으로 명시)
- [session-detector-ownership.md](./session-detector-ownership.md) — 검출기를 세션에 붙일지 스레드에 붙일지(#164) (확정 — ㄴ안 채택 확정, 구현은 별건)
- [session-end-trigger.md](./session-end-trigger.md) — 세션 종료 신호 트리거 재검토(ET-A vs ET-B) (확정 — ET-H로 정정, 관련 문서 갱신 완료)
- [session-lifecycle-checklist.md](./session-lifecycle-checklist.md) — 세션 생명주기(상태 관리) 설계 체크리스트 (미상)
- [session-liveness-vs-elapsed-time.md](./session-liveness-vs-elapsed-time.md) — 세션 생존 판정 — 경과시간인가 마지막활동인가 (확정 — 결정 유지, 남은 항목은 우선순위 근거일 뿐 전제가 아님)
- [session-resume-and-ai-state.md](./session-resume-and-ai-state.md) — 세션 재개(resume)와 AI 분석 상태 내구성 (확정 — 구현+통합검증 완료, PR #62)
- [tts-design.md](./tts-design.md) — TTS 음성 안내 설계 (미상)
- [ux-mitigations-for-technical-limits.md](./ux-mitigations-for-technical-limits.md) — 기술로 풀기 어려운 한계(프레임 수·촬영 각도·지연·정확도·서버 용량·종목 수)를 UX 로 메우기 (보류 — 후보·추천 순서까지, 템포 유도는 실기기 비교 전 가설)
- [withdrawal-with-active-session.md](./withdrawal-with-active-session.md) — 진행 중 세션이 있는 회원의 탈퇴 처리 (확정 — 완화책 구현·배포 완료, 판정 컬럼 교체 완료)
- [worst-section-rep-resolution.md](./worst-section-rep-resolution.md) — worst 구간을 어느 해상도로 계산할 것인가(#78) (진행중 — 영향 규모는 실측했으나 실데이터 재현은 안 됨)
- [youtube-coordinate-harvest.md](./youtube-coordinate-harvest.md) — 유튜브 영상→좌표 확보(스쿼트 폼 평가 튜닝용) (보류 — 미해결 확인 다수, 착수 여부 불명)

## 아키텍처·서비스 통합

- [ai-auth-token-flow.md](./ai-auth-token-flow.md) — AI 인증 토큰 흐름(분기 I 재개) (진행중 — 정적 판독 위주, 공격 재현·지연 비용 미측정)
- [ai-backend-coupling.md](./ai-backend-coupling.md) — AI↔Backend 결합 방식(분기 A~I) (확정 — H2 프론트 직결 등 다수 분기 채택 확정)
- [ai-session-ownership-verification.md](./ai-session-ownership-verification.md) — 세션 소유권 검증 — 신원은 채널①에서만(#187) (진행중 — 정적 사실은 확정, 동적 재현은 미착수)
- [api-improvement-opportunities.md](./api-improvement-opportunities.md) — 지금까지 만든 API 표면 감사 (확정 — 9개 항목 전부 커밋 반영 완료)
- [resource-ownership-403-vs-404.md](./resource-ownership-403-vs-404.md) — 남의 리소스에 403 인가 404 인가 — 세션 안에서도 갈림 (확정 — 2026-09-23 C 채택: 개인 소유 404·그룹 403, 로그 구분 안 함)
- [architecture-review-2026-08-11.md](./architecture-review-2026-08-11.md) — 아키텍처 회고 — 결함·재조립·점수 (확정 — 새 결함 발견 즉시 수정, 결함 ⑤는 철회)
- [circuit-breaker-worker-aggregation.md](./circuit-breaker-worker-aggregation.md) — 서킷브레이커 워커 3개 실패율 합산(#556) (진행중 — 워킹트리에 반영, 커밋은 별도 요청 시)
- [grpc-integration-checklist.md](./grpc-integration-checklist.md) — gRPC 좌표 송수신(AI↔Backend) 설계 체크리스트 (진행중 — 일부 완료, 관련 이슈 열려있음)
- [grpc-vs-webclient.md](./grpc-vs-webclient.md) — gRPC vs WebClient 통신 방식 (보류 — 결정 로그가 "사용자 confirm 대기"로 비어있음)
- [grpc-webclient-empirical-comparison.md](./grpc-webclient-empirical-comparison.md) — gRPC vs WebClient 실측 비교 세 라운드(EC2, 2026-09-10): nginx 홉 0.1~0.8ms, 대조군(k6)이 ghz 결론의 부호를 뒤집음 — **채택 미결, 코드는 브랜치에만**
- [grpc-webclient-production-client-round.md](./grpc-webclient-production-client-round.md) — 2차: 프로덕션 클라이언트로 지연 재측정 설계·결과
- [grpc-webclient-transport-cost-breakdown.md](./grpc-webclient-transport-cost-breakdown.md) — 3차: 고정비 1.8ms 분해 설계·결과
- [latency-perception.md](./latency-perception.md) — Latency 단위(ms·s) 의미와 컴포넌트 매핑 (진행중 — 계속 갱신, 분기 7 격상 검토 트리거 남음)
- [observability-correlation-id.md](./observability-correlation-id.md) — 관측성 1차 — correlation id 전파 + 커스텀 메트릭 (확정 — PR #54 머지 완료)
- [measurement-status-contract.md](./measurement-status-contract.md) — 0회 세션의 «왜 0 인가»: 완료 통보에 측정 상태(NO_POSE·NOT_FULLY_VISIBLE·NO_REP)를 싣는 계약. 임계값 없이 AI 카운터로만 판정, 기본값 0=측정됨
- [outbox-retention-cleanup.md](./outbox-retention-cleanup.md) — outbox_events 보존 정리(#793): 보존 모델·DELETE 모양·인덱스·다중 인스턴스·관측, 정리 DELETE ↔ markSent 락 가설 (분기점 — 결정 전)
- [outbox-reliable-messaging.md](./outbox-reliable-messaging.md) — 신뢰성 있는 비동기 통보(Outbox, 세션종료 통보 유실 E1) (확정 — 설계·구현·측정·리뷰반영 전부 완료)
- [pose-batch-midflight-cancellation.md](./pose-batch-midflight-cancellation.md) — SavePoseDataBatch mid-flight 취소(#206 B-2) 가치 판단 (보류 — 재측정 완료했으나 채택 여부는 미결)
- [production-signal-checklist.md](./production-signal-checklist.md) — 백엔드 프로덕션 시그널 체크리스트(8개 기법) (진행중 — 관찰 기록 위주, mid-flight 취소는 미결)
- [r276-retry-followup.md](./r276-retry-followup.md) — #276 재시도 후속 — 재고표보다 남은 게 적음(문서 드리프트) (진행중 — 일부 이미 닫힌 것 확인, 남은 설계는 착수 미결정)
- [redis-adoption.md](./redis-adoption.md) — Redis 도입 — 넣을까, 넣는다면 어디에 (반증 — 1순위 추천(JWT 블랙리스트)의 전제 자체가 소멸 확인)
- [redis-introduction.md](./redis-introduction.md) — Redis 도입 — MySQL로 부족한지 엄격한 증명 (확정 — 결론은 "안 쓴다", 면접 자료로 활용하기로 함)

## 인증·계정·보안

- [admin-page-scope.md](./admin-page-scope.md) — 관리자 페이지 범위·필터 항목 정의 (확정 — 별도 웹+페이지번호 등 다수 항목 확정)
- [admin-role-provisioning.md](./admin-role-provisioning.md) — 관리자 권한을 어떻게 주나(가입 시 자기부여 대체) (확정 — 서버 심사·별도 신청 테이블로 확정)
- [attack-surface-review-2026-12-09.md](./attack-surface-review-2026-12-09.md) — 공격 지점 점검 — 입구 셋(api·ai·admin)과 빈 곳, 코드 밖 보안 자동화 (보류 — 조치는 confirm 뒤, AI 프레임 요청 제한이 앞단 뒤에서 꺼진 것은 결함)
- [external-integration-candidates.md](./external-integration-candidates.md) — 외부 통합 후보 비교(OAuth2/S3/푸시/결제/검색) (보류 — 추천만, 확정 아님)
- [hash-function-selection.md](./hash-function-selection.md) — 해시·체크섬 함수 — 목적별 분류와 고르는 법 (확정 — 참고용 선택 가이드)
- [oauth-implementation-considerations.md](./oauth-implementation-considerations.md) — OAuth2 소셜 로그인 — 붙이려면 무엇을 먼저 정해야 하나 (보류 — D1 포함 11건 전부 열려있음, "아무것도 확정 안 함")
- [token-lifecycle.md](./token-lifecycle.md) — 토큰 수명 설계(#135·#136·#137) (확정 — 블랙리스트 제거·access 30분 등 확정, 실구현 완료)

## 인프라·운영

- [backup-restore-rto-rpo.md](./backup-restore-rto-rpo.md) — 백업·복구 — "되돌릴 수 있다"를 시간으로 (진행중 — #202 실측 완료, 병렬 덤프 등은 범위 밖으로 남음)
- [binlog-shipper-ops.md](./binlog-shipper-ops.md) — 운영 binlog 반출기 — 측정용 스크립트를 운영에서 믿고 맡길 것으로 (분기점 — 방향 «서버 옆 업로더 직접 구현», D1~D8 추천까지·채택 없음)
- [automation-and-data-pipeline-candidates.md](./automation-and-data-pipeline-candidates.md) — 자동화·데이터 파이프라인 보강 후보 — 운영·인프라·모니터링·배포·로그·의존성·Spring·API·FastAPI·데이터·DB·캐시·프론트·QA·테스트·성능·문서에서 아직 사람이 하는 일과 조용히 깨질 수 있는 곳 (보류 — 후보·추천 순서까지, 운영 피드 사진 볼륨 누락은 결함)
- [major-version-upgrade-policy.md](./major-version-upgrade-policy.md) — 메이저 버전업 2건(springdoc 3.x·Gradle 9) (대체됨 — 2026-12-24 Boot 4.2.1 이전)
- [spring-boot-4-migration-feasibility.md](./spring-boot-4-migration-feasibility.md) — Spring Boot 3.5.16 → 4.2.1 이전 — 조사 결과와 옮기며 확인한 것, 남은 일(Jackson 3 전환)
- [replication-lag-and-semisync.md](./replication-lag-and-semisync.md) — 복제 — "한 대가 죽어도 된다"를 지연과 대가로 (진행중 — 조건부 결론, 다른 AZ는 안 잼)
- [rpo-rto-targets.md](./rpo-rto-targets.md) — RPO·RTO 목표 — "얼마 걸리나"에서 "얼마여야 하나"로 (진행중 — 방향 확정: 백업+binlog 서버 밖, 리플리카 보류, 반동기 미채택. 목표 RTO 확정, 반출 주기 60초 확정(FLUSH 측정 뒤 재확인), 백업 주기·보존 기간 미정)
- [reverse-proxy-and-tls.md](./reverse-proxy-and-tls.md) — 리버스 프록시·TLS 종료 — nginx를 넣어야 하나 (진행중 — 이슈 일부 등록, CORS PATCH 누락은 여전히 미등록)

## 포트폴리오·전략·서사

- [db-portfolio-roadmap.md](./db-portfolio-roadmap.md) — 이 프로젝트를 백엔드 DB 포폴로 만들기 — 로드맵 (진행중 — 미결정 대부분 해소, "1초 평균 집계 위치" 1건만 남음)
- [portfolio-benchmark.md](./portfolio-benchmark.md) — 유사 포폴 벤치마크 — 채울 키워드 vs 밀 차별점 (확정 — 서사 정정 반영된 참고자료)
- [professor-vision-backend-impact.md](./professor-vision-backend-impact.md) — 교수님 피드백 3갈래 — 백엔드 영향 분석 (보류 — 채택 여부 전부 미결)
- [product-direction-trainer-homework.md](./product-direction-trainer-homework.md) — 제품 방향: 강사 숙제형 + 단계 진행 + 영상 없는 기준 동작(3D 애니메이션·시범 캡처) (보류 — 방향 합의, 착수 미정)
- [project-destination-and-exit-criteria.md](./project-destination-and-exit-criteria.md) — 프로젝트 목적지와 종료 조건 (확정 — 종료조건 E1~E4 확정, 일부 세부만 미결)

## 색인에 늦게 오른 문서

2026-12-10 문서 검사(`.github/scripts/docs_link_check.py`, §6-15)가 찾은, 이 색인에 없던 문서다. 상태는 본문을 다시 읽어
판정하기 전까지 위 기준대로 **미상**으로 둔다. 제목은 각 문서의 첫 제목을 그대로 옮겼다. 카테고리를 정하면 위 절로 옮긴다.

- [ai-frame-path-backpressure.md](./ai-frame-path-backpressure.md) — Decision: 프레임 경로 백프레셔 설계 — 재시도·순서보장·유실감지가 없는 자리를 어떻게 메울까 (미상)
- [ai-glue-code-orjson.md](./ai-glue-code-orjson.md) — 글루 코드 경량화 — orjson 스왑이 프로세스 1개 처리량을 올리나 (2026-09-02) (미상)
- [ai-reference-extraction-process.md](./ai-reference-extraction-process.md) — 기준 영상 추출을 실시간 워커에서 떼어 내기 (구현함, 배포 전)
- [ai-worker-routing-load-imbalance.md](./ai-worker-routing-load-imbalance.md) — AI 워커 라우팅 부하 불균형 — 그룹 동시 운동 시나리오에서 실제로 문제인가 (미상)
- [architecture-improvement-candidates.md](./architecture-improvement-candidates.md) — 아키텍처·설계 개선 후보 — 서버 한 대 구조와 코드 설계에서 무엇을, 언제 바꿀 것인가 (미상)
- [complete-callback-late-retry.md](./complete-callback-late-retry.md) — CompleteAnalysis 콜백 유실 — «느린 재시도» (#799), 회차 좌표의 늦은 재시도 (구현됨 — 좌표 쪽 값은 사용자 미확정)
- [failover-app-reconnect.md](./failover-app-reconnect.md) — DB 페일오버 때 앱이 새 DB 로 넘어가는 방법 — 측정 전 후보 정리 (미상)
- [friend-status-streak-fanout-experiment-design.md](./friend-status-streak-fanout-experiment-design.md) — 친구 현황 streak 쿼리 팬아웃(N+1) 실측 설계 — `GET /friends` · `GET /groups/{id}/members/status` (미상)
- [goal-domain-design.md](./goal-domain-design.md) — Decision: 운동 목표(Goal) 도메인 설계 (BE-06) (미상)
- [group-full-user-journey-scenario.md](./group-full-user-journey-scenario.md) — 그룹 풀 유저저니 시나리오 부하 — 설계 (미상)
- [group-websocket-capacity-deep-dive.md](./group-websocket-capacity-deep-dive.md) — 그룹 WebSocket 캐파시티 깊이 파기 — 지금 짠 코드가 실제로 어떻게 동작하나 (미상)
- [group-websocket-heartbeat.md](./group-websocket-heartbeat.md) — Decision: 그룹 WebSocket에 heartbeat(ping/pong) 도입할지 (미상)
- [lunge-and-set-backend.md](./lunge-and-set-backend.md) — 런지·세트·종목 선택 — 백엔드 3항목의 분기점 (미상)
- [lunge-repetition-counting.md](./lunge-repetition-counting.md) — 전방 런지 반복 횟수 측정 (미상)
- [multiuser-realtime-sync.md](./multiuser-realtime-sync.md) — Decision: 다중사용자 실시간 동기화(파트너·그룹운동·대전) — 채택 여부 (미상)
- [mysql-8.4-upgrade.md](./mysql-8.4-upgrade.md) — MySQL 8.0.46 → 8.4.13 올리기 — 로컬 업그레이드 시험과 머지 전 백업 (제안)
- [on-device-landmarks-input-design.md](./on-device-landmarks-input-design.md) — 폰에서 찾은 관절 좌표를 ai-server 가 받는 경로 — 상세 설계 (ADR-0014 1·3단계) (미상)
- [on-device-pose-detection.md](./on-device-pose-detection.md) — 자세 인식을 폰으로 옮길 것인가 — 서버비와 정확도로 본 A안·B안 (미상)
- [per-process-ceiling-box-generalization.md](./per-process-ceiling-box-generalization.md) — GIL·N=3 결론의 박스 일반화 (#589) — 뭘 어떻게 다르게 띄울까 (미상)
- [pool-sizing-10-20-topology-comparison.md](./pool-sizing-10-20-topology-comparison.md) — 풀 사이징 10~20 — 2대 vs 3대 구성 비교 분석 (2026-09-04) (미상)
- [pool-sizing-topology-isolation-design.md](./pool-sizing-topology-isolation-design.md) — 풀 사이징 — acquire 대기 절대값 차이의 원인 분리 (✅ 원인 확정: App 배포 방식 + 메커니즘 절반 확인: 브리지 네트워킹) (미상)
- [pose-json-backfill-query.md](./pose-json-backfill-query.md) — `pose_data.joint_coordinates` 로 판정을 재검증하는 쿼리 — 포폴 카드로 만들 것인가, 무엇을 잴 것인가 (미상)
- [r276-lock-root-cause-fix.md](./r276-lock-root-cause-fix.md) — #276 근본 처방 — 재시도가 아니라 «중복 하나가 파티션 끝을 잠그는» 자리를 없앤다 (미상)
- [redesign-from-scratch-2026-09-11.md](./redesign-from-scratch-2026-09-11.md) — 처음으로 돌아간다면 — 재설계 후보 (2026-09-11) (미상)
- [social-cheer-and-group-feed.md](./social-cheer-and-group-feed.md) — Decision: 친구 현황·재촉하기·모임 피드·출석 캘린더 — 레퍼런스 화면을 어디까지, 어떤 구조로 (미상)
- [squat-repetition-counting.md](./squat-repetition-counting.md) — 스쿼트 반복 판정 근거와 검증 범위 (미상)
- [sse-capacity-deep-dive.md](./sse-capacity-deep-dive.md) — SSE 캐파시티 깊이 파기 — 트레이너 모니터링이 실제로 어떻게 동작하나 (미상)
- [sse-vs-websocket-review-depth.md](./sse-vs-websocket-review-depth.md) — SSE vs WebSocket — 기술 리뷰(면접) 소재로 뭐가 나은가 (미상)
- [trainer-live-monitoring.md](./trainer-live-monitoring.md) — Decision: 실시간 트레이너 모니터링(SSE) — 채택 여부 (미상)
- [weekly-json-table-query-tuning.md](./weekly-json-table-query-tuning.md) — 주간 요약 B층 `JSON_TABLE` 쿼리 — 튜닝할 것인가, 무엇으로 할 것인가 (미상)
- [weekly-monthly-stat-preaggregation.md](./weekly-monthly-stat-preaggregation.md) — Decision: 주간/월간 통계 사전집계 — 뭘 어떻게 미리 계산할지 (미상)

---
총 149개 파일. 작성 시점: 2026-09-04, 늦게 오른 문서 추가: 2026-12-10. 이제 PR 마다 CI(`docs-check`)가 색인 누락을 막는다.
