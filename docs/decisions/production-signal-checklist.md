# 백엔드 운영 기법 점검: 8개 기법을 적용했는지, 적용할 만한지

> **2026-12-26 기준 안내** (코드로 확인. 본문은 2026-07~09에 쓴 기록이라 지금과 다른 곳이 있습니다)
>
> - **리포트 생성**: §2-2-1에는 `reports`에 쓰는 코드가 없다고 적혀 있지만, 지금은 세션 완료 때 리포트를 저장합니다(`SessionCompletionTx`). LLM 문장은 Gemini로 붙였습니다([`report-generation-llm.md`](./report-generation-llm.md)). §3의 2번(BE-03)도 지난 내용입니다.
> - **운동별 임계값**: §2-2-3에는 AI 서버가 이 값을 쓰지 않는다고 적혀 있지만, 지금은 gRPC 요청에 실린 값을 AI 서버가 씁니다.
> - **커넥션 풀**: 본문의 10이 아니라 15입니다(`application.yml`).
> - **JVM 옵션**: 운영은 `docker-compose.prod.yml`에서 `-XX:MaxRAMPercentage=50.0 -XX:+UseSerialGC`를 넣습니다. 근거는 [책 후보 문서 3-1](../tasks/45-book-candidates-2026-12-26.md)에 있습니다.
> - **k6**: §2-6에서는 쓰지 않기로 했지만, 이후 HTTP 부하 측정에 씁니다(`loadtest/k6/`).
> - **DB 쓰기 후보(§2-9)**: 2번은 전제가 바뀌었습니다. `pose_data`의 FK를 없애서 INSERT 전 세션 조회가 정합성을 지키는 유일한 확인입니다. 3번의 READ COMMITTED는 `pose_data` 배치 저장에 적용했습니다.

작성일: 2026-07-05
상태: **분석/추천 (결정 전)** — 착수 여부와 우선순위는 사용자 확인 뒤에 정합니다. 이 상태줄은 작성 당시 것이고, 이후 진행은 §1 표와 결정 로그에 있습니다.
대상 진로: 백엔드(Spring) 신입.
관련 문서: [`db-portfolio-roadmap.md`](./db-portfolio-roadmap.md), [`load-test-strategy.md`](./load-test-strategy.md), [`pose-ingest-downsampling.md`](./pose-ingest-downsampling.md), [`redis-introduction.md`](./redis-introduction.md), [`reference-style-and-caching.md`](./reference-style-and-caching.md), [`realmysql-experiments.md`](../portfolio/realmysql-experiments.md), [[project_loadtest_env_constraint]]

---

## 0. 목적

사용자가 나열한 백엔드 성능·운영 기법 8개(EXPLAIN 쿼리개선, 로컬캐시, 비동기/동기 외부호출, tcpdump, connection 설정, k6, thread/netty, JVM GC)가 **이미 이 프로젝트에 있는지 / 적용할 수 있는지**를 코드 근거로 점검합니다. 새 결정 문서이며, 이미 다른 문서가 다룬 항목은 다시 쓰지 않고 링크로 연결합니다.

---

## 1. 한눈에 보는 현재 상태

| # | 항목 | 현재 상태 | 적용 가능성 | 우선순위(추천) |
|---|---|---|---|---|
| 1 | MySQL EXPLAIN 쿼리개선 | ✅ **이미 광범위 적용** | — (충분) | 없음 |
| 2 | 로컬 캐시 | ✅ **구현+실측 완료**(FeedbackTemplateService, exercises, exercise_references) | — (완료) | 없음(§2-2-2·§2-2-3·§2-2-4 참고) |
| 3 | 비동기/동기 외부호출 | ✅ **Resilience4j 구현+실측 완료** | — (완료) | 없음(§2-3-3 참고) |
| 4 | tcpdump 패킷분석 | ✅ **§7.7 재현 완료**(2026-08-26) | — (완료) | 없음(§2-4 참고) |
| 5 | connection 설정(HikariCP) | ✅ **실측 완료 + 명시 완료** | — (완료) | 없음(§2-5 참고) |
| 6 | k6 부하테스트 | 🔶 검토 후 미채택 | 🟡 제한적 | 낮음 |
| 7 | thread 수치 + netty(WebFlux) | ✅ **의존성 제거 완료**(8baf8976, 2026-08-22) · 스레드 수치는 미튜닝 | 🔴 불필요(역효과) | 없음(§2-7 참고) |
| 8 | JVM GC/ratio 튜닝 | ❌ 미설정 | 🟡 제한적(환경 제약) | 낮음(튜닝 대신 확인용으로 추천) |

---

## 2. 항목별 상세

### 2-1. MySQL EXPLAIN을 통한 쿼리 개선: 이미 충분합니다

`realmysql-experiments.md`에 이미 다수 실측:
- 인덱스 검증: 리포트 쿼리 `EXPLAIN ANALYZE` → filesort 0 확인 후 "인덱스 추가하면 더 빨라진다"는 애초 가설을 **폐기**(`load-test-strategy.md` 정정1) — EXPLAIN으로 이미 최적임을 먼저 확인하고 방향을 바꿨습니다.
- 페이지네이션: offset vs keyset을 `EXPLAIN`의 rows/cost로 비교(offset O(N), keyset 평탄).
- 파티션 pruning: `EXPLAIN`의 `partitions` 컬럼으로 날짜범위 쿼리는 pruning 되고 `session_id=` 쿼리는 안 된다는 걸 직접 확인했습니다(가설과 다른 결과도 기록).

**판단**: 더 할 필요가 없습니다. EXPLAIN으로 가설을 검증하거나 반증한 사례가 이미 여러 건 있습니다.

### 2-2. 로컬 캐시를 이용한 성능개선: 구현+실측 완료 (2026-07-11)

**현재 상태**: `FeedbackTemplateService.getTemplatesByExercise`에 Caffeine + Spring `@Cacheable`(cache-aside) 적용을 마쳤습니다. 아래는 착수 전 분석이고(원문 유지), 실측 결과는 §2-2-2에 있습니다. 후속으로 `exercises`(임계값) 캐싱도 같은 날 구현하고 실측했습니다(§2-2-3).

~~**과거 상태**: `redis-introduction.md:148` 실측 — `@Cacheable` 사용처 0건, Caffeine 의존성 0건, Redis 의존성 0건.~~ `reference-style-and-caching.md §6`에서 이미 "카탈로그 캐싱은 로컬 Caffeine으로 충분, Redis는 수평확장 시" 추천까지 나와 있었고, 이번에 그대로 구현했습니다.

**적용 후보** (오늘 코드로 확인한 구체 지점):
- `FeedbackTemplateService.getTemplatesByExercise(exerciseId, persona)` — `exerciseId + persona` 조합별 조회, 쓰기가 거의 없는(관리자만 템플릿 수정) 데이터. 범위가 작아 캐시 적중률을 재기 좋습니다.
- 선택형 스타일 기준(`ExerciseReference`) 카탈로그 — `reference-style-and-caching.md`에서 이미 설계된 대상, 아직 기능이 없어 캐싱은 그 뒤입니다.

**과설계 주의**: Redis는 붙이지 않습니다(이미 합의됨, [[redis-introduction]]). 무효화도 TTL이나 쓰기 시 evict 정도면 충분합니다 — 데이터가 거의 안 바뀝니다.

**구현 방식**: 라이브러리는 Caffeine(현 표준, Guava Cache 후계·W-TinyLFU). 연동은 명령형 `Cache.get()` 직접 호출보다 **Spring `@Cacheable`/`@CacheEvict` 선언형**이 코드를 가장 적게 바꿉니다. 서비스 메서드 본문은 두고 어노테이션만 추가합니다.

**캐싱 패턴 선택 — cache-aside**:

| 패턴 | 장점 | 단점 | 이 케이스에 맞나 |
|---|---|---|---|
| **Cache-aside** | 캐시 장애 시 DB로 조회, 요청된 것만 적재, `@Cacheable` 기본 지원 | 첫 조회 미스 페널티, 쓰기 시 무효화를 앱이 직접 챙겨야 함 | ✅ 맞음 — 쓰기(관리자 수정)가 극히 드물어 무효화 부담·정합성 리스크가 사실상 없음 |
| Write-through | 쓰기 직후 캐시 항상 최신 | 모든 쓰기가 캐시+DB 동기 완료돼야 함(지연↑), 안 읽힐 데이터도 채워짐(lazy 아님) | ❌ 과함 — 쓰기 지연 줄일 이유가 없는 워크로드(관리자 저빈도 수정)에 쓰기 경로만 복잡해짐 |
| Write-behind | 쓰기 처리량 최대화, 배치 병합 | 캐시-DB 반영 전 장애 시 데이터 유실 위험, 구현·복구 난이도 최고 | ❌ 불필요 — 쓰기 폭주 상황 자체가 없음(관리자 수동 수정), 유실 리스크 감수할 이유 없음 |

→ **주의**: 이 "쓰기"는 [`db-portfolio-roadmap.md §2`](./db-portfolio-roadmap.md)의 **운동 중 쓰기 축**(`pose_data` 고빈도 배치 INSERT)과 다릅니다. `exercise_feedback_templates`를 **관리자가 드물게 수정하는 것**을 가리킵니다. 규모와 주체가 다르므로 섞지 않습니다.

**추천**: FeedbackTemplateService에 Caffeine + `@Cacheable`(cache-aside)로 붙여서 히트율과 적용 전후 p50을 재는 것을 추천합니다.

#### 2-2-1. 테이블별 쓰기 경로

"카탈로그처럼 보여도 실제 쓰기 경로가 있는지는 테이블마다 다르다"(피드백 템플릿 vs 임계값 사례)를 스키마 10개 테이블 전체에서 확인한 결과입니다. **코드에서 실제 `save`/`saveAll`/dirty-checking/`@Modifying` 호출을 찾은 것만 "쓰기 있음"으로 표시**했고, 못 찾은 건 "쓰기 경로 없음(확인 시점 기준)"으로 적습니다.

| 테이블 | 쓰기 경로 | 트리거 주체 | 빈도 | 즉시반영 요구 명시 | 캐싱 적합성 |
|---|---|---|---|---|---|
| `users` | ✅ 있음 — `MemberService.signup/deleteAccount`, `OnboardingService.updateOnboarding`(dirty-checking), `PreferenceService.updateTtsPreferences`(dirty-checking) | 사용자 본인 | 저빈도(가입·온보딩·설정변경 시) | 없음 | 🟡 애매 — row가 사용자별로 달라 카탈로그성 캐싱 대상 아님(엔티티 캐시는 별개 논의) |
| `exercises` | ✅ 있음 — `AdminExerciseService.updateThresholds`(dirty-checking) | 관리자 | 저빈도 | **명시**("즉시 갱신·신규 세션부터 적용") | 🟢 안전 — cache-aside + `@CacheEvict` 필수(즉시반영 요구 때문에 무효화 누락 시 버그) |
| `exercise_references` | ✅ 있음 — `PoseDataService.saveReferencePoses`(`saveAll`), AI(`extractReferenceData` gRPC 콜백)가 실행 | 관리자 트리거 + AI 콜백 | 매우 저빈도(신규 운동 등록 시만) | 없음 | 🟢 매우 안전 — 무효화가 사실상 거의 안 일어남 |
| `exercise_sessions` | ✅ 있음(다중 경로) — `SessionService.createSession/applyComplete/endSession/markAsFailedIfStillInProgress` | 사용자 + AI 콜백(gRPC) + 스케줄러(`SessionTimeoutScheduler`) | 세션당 여러 번(생성·종료·타임아웃 경쟁) | 낙관적 락(`@Version`)으로 경쟁 자체를 설계에 반영 | 🔴 부적합 — 진행 상태가 여러 액터에서 계속 갱신되고 조회 시 최신성이 중요 |
| `pose_data` | ✅ 있음 — `PoseDataService.savePoseDataBatch`(`JdbcTemplate.batchUpdate`) | AI(gRPC) | **고빈도**(세션당 3~4초 간격 배치) — [`db-portfolio-roadmap.md §2`](./db-portfolio-roadmap.md) 운동 중 쓰기 축 그 자체 | 없음 | 🔴 대상 아님 — 캐싱이 아니라 적재 대상 |
| `daily_logs` | ✅ 있음 — `DailyLogService.saveOrUpdateLog`(신규는 `save`, 기존은 dirty-checking) | 사용자 본인 | 저빈도(일지 작성/수정 시) | 없음 | 🟡 애매 — 개인화 keyed 데이터라 카탈로그성 캐싱 이득 낮음 |
| `reports` | ❌ **쓰기 경로 없음(원인 확인됨)** — `ReportService`는 `findBySessionId` 조회만, Java 코드 어디서도 `reportRepository.save`류 호출 없음. `mysql/data.sql` 시드로만 존재. **원인**: [`22-backend-tasks-detail.md`](../tasks/22-backend-tasks-detail.md) BE-03("GPT/Claude 리포트 자동 생성")이 `Report` 생성 책임을 지는 별도 작업인데 **아직 미착수** — `GptFeedbackService` 자체가 없고, 세션 종료 콜백에서 `ReportService.generateReportForSession()`을 호출하는 연결부도 없음. 버그·누락이 아니라 애초에 별도 작업으로 분리 설계된 게 착수 전인 상태 | — | — | — | ⚠️ 캐싱 이전에 BE-03 착수가 선결 — 지금은 생성 로직 자체가 없어 캐싱 논의 대상이 아님 |
| `exercise_feedback_templates` | ❌ **쓰기 경로 없음(확인 시점 기준)** — `FeedbackTemplateController`는 `GET`만, 수정 API 없음. `data.sql` 시드로만 존재 | — | 없음 | 없음 | 🟢 가장 안전 — 무효화 로직 자체가 불필요(§2-2 캐싱 1순위 후보인 이유) |
| `session_feedback_logs` | ✅ 있음 — `FeedbackLogService.saveBatch`(`JdbcTemplate.batchUpdate`, `INSERT IGNORE` 멱등) | AI(gRPC `ReportFeedbackBatch`) | 세션 진행 중 배치 단위(중빈도) | 없음(멱등성만 요구) | 🔴 부적합 — 세션 진행 중 지속 적재, 조회 시 최신 필요 |
| `body_records` | ❌ **완전 미구현** — `@Entity`·Repository·Service 어디에도 없음, `schema.sql`에 테이블만 정의 | — | — | — | 해당 없음 — 기능 자체가 아직 없음 |

> **2026-07-24 발견·수정**: `body_records.member_id` FK에 `ON DELETE CASCADE`가 없었습니다(RESTRICT 기본값). `MemberService.deleteAccount`는 `memberRepository.delete(member)` 하나로 회원 삭제 처리하고 나머지 테이블 정리를 전부 FK CASCADE에 의존하는 구조라, 이 테이블에 row가 하나라도 생기면 탈퇴가 FK violation으로 500 나는 구조 — `refresh_token`에서 실제로 났던 것과 같은 종류의 버그(`8efbca1`). 지금은 쓰기 경로가 없어 드러나지 않았을 뿐입니다. `ON DELETE CASCADE`를 미리 반영했습니다(`mysql/schema.sql`).

**정리**: 10개 중 실제 쓰기가 있는 건 7개, 없는 건 3개(`reports`, `exercise_feedback_templates`, `body_records`). 캐싱 후보로 안전한 것은 **쓰기가 없거나(feedback_templates) 극히 드문(exercise_references) 테이블** 뿐이고, `exercises`는 쓰기는 있지만 저빈도+즉시반영 요구가 명시돼 있어 evict만 빠뜨리지 않으면 가능합니다. 나머지(세션·포즈데이터·피드백로그)는 계속 쓰는 데이터라 로컬 캐시 대상이 아닙니다. `reports`는 쓰기 없음의 원인이 BE-03 미착수로 확인됐습니다 — 3개(feedback_templates/body_records/reports) 중 유일하게 "의도적 미구현"이 아니라 "예정된 작업 대기 중"인 경우입니다.

#### 2-2-2. 구현 + 실측 결과 (2026-07-11)

**결정된 스펙** (사용자 확인):
- 대상: `FeedbackTemplateService.getTemplatesByExercise` 단 하나 (`exercises`/`exercise_references`는 후속, 이번 범위 아님 — "하나씩 붙이고 측정" 방식으로 진행, 여러 개 동시 적용은 어느 것의 효과인지 알 수 없어 기각)
- 라이브러리/연동: Caffeine + Spring `@Cacheable`(cache-aside), evict 없음(쓰기 경로 자체가 없어서)
- TTL: `expireAfterWrite=1h` — 히트율을 낮추더라도 두는 안전장치(재시작 시 리셋, 오래된 값의 영향이 작음, 짧을수록 나중에 evict를 빠뜨려도 빨리 새 값으로 바뀜)
- 캐시 매니저 구성: Boot 자동설정(`spring.cache.type: caffeine`, `application.yml`) — 캐시 1개뿐이라 별도 `CacheConfig` 클래스 불필요
- 캐시 키: SpEL 문자열 조합(`#exerciseId + '_' + #persona`)
- 관측성: `spring-boot-starter-actuator` 추가, `/actuator/caches` + `/actuator/metrics/cache.gets`로 히트/미스 표준 Micrometer 카운터 노출 (`recordStats` + `spring.cache.cache-names`로 캐시를 기동 시점에 미리 등록해야 지연생성 캐시도 메트릭에 잡힘 — 안 하면 `cache.gets` 자체가 안 나타남, 실측 중 발견)

**변경 파일** (5개): `build.gradle`(caffeine·spring-boot-starter-cache·spring-boot-starter-actuator 추가), `ShadowfitApplication.java`(`@EnableCaching`), `application.yml`(캐시 스펙·actuator 노출·`/actuator/**` 화이트리스트), `application.properties`(화이트리스트 동기화), `FeedbackTemplateService.java`(`@Cacheable` 1줄).

**막혔던 지점**: `spring.cache.type=caffeine` + Caffeine 의존성만 넣고 띄웠더니 `entityManagerFactory depends on missing bean 'cacheManager'`로 기동 실패. 원인은 `org.springframework.cache.caffeine.CaffeineCacheManager` 클래스가 `spring-context-support` 모듈에 있는데 이게 클래스패스에 없었던 것 — Caffeine 라이브러리 자체와 Spring의 Caffeine 연동 클래스는 별도 모듈. `spring-boot-starter-cache` 추가로 해결했습니다. (`--debug` 조건평가 리포트로 `CaffeineCacheConfiguration: Did not match — @ConditionalOnClass did not find required class 'org.springframework.cache.caffeine.CaffeineCacheManager'`를 보고 확인했습니다.)

**실측 방법**: Docker로 실제 기동(mysql+backend+ai 컨테이너), `/member/signup`+`/login`으로 테스트 유저 발급 → JWT로 `GET /exercises/{id}/feedback-templates`를 스쿼트·런지·플랭크(exercise_id 1/2/3) 각각 콜드 1회 + 웜 20회 호출, `curl -w "%{time_total}"`로 개별 요청 지연시간 수집 + `/actuator/metrics/cache.gets`로 히트/미스 카운트 대조 검증.

**결과**:

| 지표 | 값 | 근거 |
|---|---|---|
| 히트율 | 95.2% (60 hit / 3 miss) | `/actuator/metrics/cache.gets` 실측 카운터 (curl 타이밍 추정이 아닌 애플리케이션 카운터) |
| HIT 평균 지연 | 23.6ms (n=60) | p50 20.7ms · p95 48.4ms · p99 71.6ms |
| MISS 평균 지연 | 43.0ms (n=2, 런지·플랭크만) | 스쿼트 첫 호출(140.7ms)은 백엔드 재시작 직후라 JVM/커넥션풀 워밍업 비용이 섞여 "순수 DB 조회 비용" 비교에서 제외 |
| 속도 개선 | 평균 기준 ~1.8배 | 절대수치 아닌 상대 비교로만 사용 |

**해석할 때 주의할 점**:
- MISS 표본이 n=2로 극히 작습니다 — percentile(p95/p99) 자체를 낼 수 없는 규모, 평균만 적었습니다.
- HIT의 p99(71.6ms)가 MISS 평균(43ms)보다 높게 나온 구간이 있습니다 — 캐시가 느려진 게 아니라 [[project_loadtest_env_constraint]](i3-6100 2코어, mysql+backend+curl 동거)의 코어 경쟁·GC·curl 자체 오버헤드로 보입니다. n=60도 p99를 추정하기에는 적은 표본입니다.
- 로컬 개발 서버에서 잰 상대 비교용 값이므로, 운영 장비 성능으로 인용하면 안 됩니다.
- 런지·플랭크는 AI(FastAPI) 쪽 실제 자세분석 로직이 아직 미구현([[project_squat_first]])이지만, 이 캐싱 대상(`exercise_feedback_templates` 카탈로그 조회)은 AI 분석 완성 여부와 관계없는 별개 경로 — `data.sql`에 런지·플랭크 템플릿도 이미 시드돼 있어(NULL fallback) 캐싱 테스트에는 문제가 없습니다.
- 결과 시각화: 63건 실측 원본(요청 순서·운동·MISS/HIT 구분·지연시간) 아티팩트로 따로 정리했습니다(대화 안의 링크. 문서에는 위 표만 옮김).

**남은 것(당시 기준)**: 테스트용 유저(`cachebench@test.com`) 정리 여부, 커밋 여부, ~~`exercises`(임계값) 캐싱 후속 착수 여부~~ — 당시에는 모두 미결정이었습니다. `exercises`는 착수를 확정한 뒤 구현하고 실측했습니다(2026-07-11, §2-2-3).

#### 2-2-3. `exercises`(임계값) 캐싱 후속: 구현 + 실측 결과 (2026-07-11)

**feedback_templates와의 구조적 차이**: `exercises`는 쓰기 경로(`AdminExerciseService.updateThresholds`, dirty-checking)가 있어 §2-2-2와 같은 "캐시만 붙이고 evict 없음" 패턴을 그대로 쓸 수 없습니다.

**구현 중 발견한 문제**: `ExercisesRepository.findById`에 그냥 `@Cacheable`을 붙였다면, 캐시 히트 시 반환되는 엔티티는 현재 트랜잭션의 영속성 컨텍스트에 없는 **detached 인스턴스**가 됩니다. `updateThresholds`가 이 인스턴스에 setter만 호출하고(명시적 `save()` 없음, dirty-checking에 의존) 트랜잭션을 커밋해도, Hibernate가 관리하지 않는 객체라 변경 감지가 안 걸려 **UPDATE SQL 자체가 나가지 않고 오류 없이 무시됩니다** — 예외도 없고 응답도 200이라 늦게 발견되는 버그입니다. 그래서 읽기와 쓰기 경로를 나눴습니다:
- `ExercisesRepository.findByIdCached`(신규, `@Cacheable(cacheNames="exercises", key="#id")` + 커스텀 `@Query`) — `SessionService.createSession`, `PoseDataService.saveReferencePoses`, `ExerciseAnalysisService.extractReferencePoses` 등 읽기 전용 3곳만 사용.
- `AdminExerciseService.updateThresholds`는 기존 `findById`(캐시 미적용, 관리 상태 보장) 그대로 두고 `@CacheEvict(cacheNames="exercises", key="#exerciseId")`만 추가.

**착수 전 확인한 사실** (착수 여부 판단 근거):
- 읽기 빈도: 세션 생성 시 1회뿐, 세션 진행 중 반복 조회는 없습니다 — 카탈로그가 3 row(스쿼트/런지/플랭크)라 캐싱 효과는 작습니다.
- **AI 서버 미연동 확인**: gRPC `AnalyzeRequest`(`exercise.proto`)에 threshold 필드가 없고, AI 서버(`ai-server/app/utils/constants.py`)는 `SYNC_THRESHOLDS`를 자체 하드코딩해서 씁니다. Spring 쪽도 `syncThresholdBeginner/Advanced`를 읽어 분석 로직에 쓰는 곳이 엔티티·관리자 DTO 외엔 없습니다 — 즉 관리자가 이 값을 바꿔도 실제 동기화율 판정엔 반영되는 경로가 없는 상태(저장만 됨). 캐싱과는 관계없는 기존 문제이지만, 임계값 캐싱의 한계로 적어 둡니다.
- "즉시 갱신·신규 세션부터 적용" 요구는 `AdminExerciseController` Swagger 설명에 명시 — 읽기 지점이 세션 생성 1회뿐이라 evict가 `updateThresholds` 트랜잭션 커밋과 함께 걸리면 바로 다음 세션 생성부터 새 값이 보장됩니다.

**변경 파일** (6개): `ExercisesRepository.java`(`findByIdCached` 추가), `AdminExerciseService.java`(`@CacheEvict`), `SessionService.java`/`PoseDataService.java`/`ExerciseAnalysisService.java`(읽기 호출을 `findByIdCached`로 교체), `application.yml`(`cache-names`에 `exercises` 추가, spec은 feedbackTemplates와 공유).

**실측 방법**: Docker 재기동 후 테스트 유저로 세션 생성 2회(`POST /exercises/sessions`, exerciseId=1) → `/actuator/metrics/cache.gets`로 MISS/HIT 확인 → 관리자 권한으로 `PATCH /admin/exercises/1/thresholds`(60/85 → 65/88) → 응답으로 쓰기 정상 확인 → 세션 재생성으로 evict 후 재적재(MISS로 복귀) 확인.

**결과**:
| 단계 | cache.gets 결과 | 의미 |
|---|---|---|
| 세션 생성 #1 | MISS | 최초 조회, DB에서 로드 후 캐시 적재 |
| 세션 생성 #2 | HIT | 캐시 히트 확인 |
| `updateThresholds`(65/88) | — | 응답에 새 값 정상 반영 — detached 엔티티 문제 없이 dirty-checking 정상 작동 |
| 세션 생성 #3(evict 후) | **MISS** | evict가 걸려 다음 조회가 다시 DB에서 새 값을 읽어 적재됨 — 정합성 확인 |

앞에서 본 "detached 엔티티라 저장이 오류 없이 무시될 수 있다"는 위험이 이 구현에서는 발생하지 않고, 읽기/쓰기 분리 + evict가 설계대로 동작한다는 것을 카운터 숫자로 확인했습니다.

**정리**: 테스트 유저는 실제 `DELETE /member/{email}` API로 삭제해 직전 커밋(`72e8924`, 회원탈퇴 500 에러 픽스)의 재검증도 함께 했습니다(204, `users`/`refresh_token`/세션 전부 cascade 삭제 확인). 테스트 중 바꾼 `exercises.id=1` 임계값은 DB 기본값(60.00/85.00)으로 되돌렸습니다. 커밋 `8a2824f`.

#### 2-2-4. `exercise_references` 캐싱: 구현 + 실측 결과 (2026-07-11)

**착수 전 조사**: §2-2-1에서 "🟢 매우 안전 — 무효화가 사실상 거의 안 일어남"으로 표시한 것 중 마지막 남은 후보였습니다. 처음엔 "프레임 수만큼 row가 많아 클 수 있다"고 우려했으나, 코드 확인 결과 AI 쪽 `build_reference_sequence(target_length=30)`가 리샘플링해서 **운동(exercise_id)당 정확히 30 row로 고정**, row당 payload도 각도 4개짜리 작은 JSON — `pose_data`(세션 중 실시간 랜드마크 전체)와는 무관한 작은 카탈로그임을 확인하고 시작했습니다.

**exercises와의 구조적 차이**: `exercises`는 조회(`findById`)가 쓰기 경로(`updateThresholds`)에서도 같이 쓰여서 읽기/쓰기 분리가 필요했지만, `exercise_references`는 조회(`findByExerciseId`)가 쓰기 경로(`saveReferencePoses`, `saveAll`만 호출)에서 전혀 재사용되지 않습니다 — detached 엔티티 문제가 생기지 않아 `@Cacheable`을 리포지토리 메서드에 바로 붙여도 안전합니다.

**변경 파일** (3개): `ExerciseReferenceRepository.java`(`findByExerciseId`에 `@Cacheable("exerciseReferences")`), `PoseDataService.java`(`saveReferencePoses`에 `@CacheEvict`), `application.yml`(`cache-names`에 `exerciseReferences` 추가).

**실측 중 발견한 제약**: AI 서버의 실제 유튜브 좌표 추출(`ExtractReferenceData` RPC, Spring→AI 방향)이 로그상 "미구현" 스텁이라, `POST /exercises/{id}/reference`를 정상 경로로 호출해도 AI가 응답만 하고 실제로 좌표를 만들어 Spring에 콜백하지 않습니다([[project_squat_first]]·[[project_reference_style_feature]]와 일치하는 기존 문제). 대신 `ai-server` 컨테이너에 이미 컴파일돼 있는 proto stub(`exercise_pb2_grpc.py`)을 이용해 Spring의 gRPC 콜백 엔드포인트(`ExerciseGrpcService.extractReferenceData`, AI→Spring 방향, 포트 6565)를 Python 스크립트로 직접 호출 — `InternalAuthInterceptor`가 요구하는 `Authorization: Bearer {INTERNAL_API_TOKEN}` 메타데이터만 맞추면 되는 것을 확인하고 실측에 사용했습니다.

**결과**:
| 단계 | cache.gets 결과 | 의미 |
|---|---|---|
| 좌표 등록(5건, 직접 gRPC 호출) | — | `exercise_references`에 5 row 저장 확인 |
| 세션 생성 #1 | MISS | 최초 조회, DB에서 로드 후 캐시 적재 |
| 세션 생성 #2 | HIT | 캐시 히트 확인 |
| 좌표 재등록(3건, evict) | — | 8 row(5+3)로 누적 확인 — evict가 데이터 자체를 건드리지 않음을 확인 |
| 세션 생성 #3(evict 후) | **MISS** | 다시 DB에서 새 값을 읽어 적재 — 정합성 확인 |

**정리**: 테스트 유저(`refcache@test.com`)는 실제 `DELETE` API로 삭제(회원탈퇴 버그 재검증 겸), 테스트로 생성한 `exercise_references` 8 row도 삭제(원래 로컬 DB엔 시드 자체가 없어 0건이 정상 상태). 커밋 `5754fc3`.

#### 스탬피드 재점검 (2026-12-31, #1564)

`sync = true`(#1099)는 빈 키에 몰린 요청을 한 번의 조회로 줄입니다. 다시 보니 그 잠금 때문에 생기는 문제가 둘 있었고, 시험으로 재현했습니다.

| 문제 | 조건 | 결과 |
|---|---|---|
| 연결 풀 막힘 | 트랜잭션 밖에서 불러오는 요청이 키를 잠그고 연결을 기다림. 그동안 트랜잭션 안의 요청들이 연결을 모두 쥔 채 같은 키를 기다림 | 연결 대기 시간(운영 30초)까지 서로 막히고 실패 |
| 옛 값 되살리기 | 옛 스냅숏을 가진 트랜잭션(재부착·리포트)이 방금 비운 캐시를 채움 | 새 세션이 최대 1시간 옛 기준으로 채점 |

둘 다 `exerciseReferences` 에서만 납니다. 조건이 겹쳐야 해서 드물지만, AI 서버가 재시작해 재부착이 몰릴 때가 가장 가깝습니다. 운영에서 본 적은 없습니다.

**고친 방법**: `ExerciseReferenceReader` 가 트랜잭션 안에서는 캐시에 있는 값만 쓰고, 없으면 기다리지도 채우지도 않고 자기 연결로 읽습니다. 트랜잭션 밖은 그대로 한 번만 불러옵니다. 대가로 빈 키에 트랜잭션 안의 요청이 몰리면 각자 조회합니다(최대 연결 풀 크기인 15개).

**규칙**: 한 캐시를 채우는 쪽은 모두 트랜잭션 안이거나 모두 밖이어야 합니다. `exercises` 는 세션 시작(안)만, `feedbackTemplates` 는 밖에서만 채웁니다.

**남은 것**: 1시간 만료 때 첫 요청은 DB 조회를 기다립니다. 수십 행짜리 조회라 미리 갱신(`refreshAfterWrite`)은 넣지 않았습니다. 서버가 여러 대면 대마다 한 번씩 조회합니다(#1565).

### 2-3. 비동기/동기를 이용한 외부호출 성능개선: Resilience4j 구현+실측 완료 (2026-07-11)

**현재 상태**: `ExerciseAnalysisService`에 이미 비동기 패턴 존재 —
- `sendAnalysisRequestToFastApi`에 `@Async` + gRPC `StreamObserver`(비동기 stub) 사용, `startAnalysis`는 세션 생성 후 즉시 ID 반환하고 FastAPI 전송은 뒤로 미룹니다("응답 속도 최적화" 주석 명시).
- `extractReferencePoses`, `stopAnalysis`도 동일하게 `StreamObserver` 콜백 방식(비블로킹)입니다.
- ~~단, `WebClientConfig`가 만든 `fastapiWebclient` 빈은 `ExerciseAnalysisService:38`에 필드로 주입만 되고 **실제 호출 코드에서 쓰이는 곳이 0건**인 쓰지 않는 의존성.~~ **✅ 제거됨(8baf8976, 2026-08-22)** — §2-7 참고. 실제 Spring↔FastAPI 통신은 모두 gRPC입니다.

~~**남은 문제**: `load-test-strategy.md §9.2`에 이미 OPEN으로 잡혀 있던 **Resilience4j Circuit Breaker 미도입**. 동기 콜백 구조(`completeSession`)라 AI가 느려지거나 죽으면 백엔드가 그대로 영향받을 수 있습니다 — 서킷브레이커/타임아웃/재시도로 "AI 장애로부터 백엔드 보호"(같은 문서 §9-2)가 아직 코드로 옮겨지지 않았습니다.~~ **✅ 완료(2026-07-11)** — §2-3-3 참고.

#### 2-3-3. Resilience4j 서킷브레이커: 구현 + 실측 결과 (2026-07-11)

**대상**: `ExerciseAnalysisService`의 Spring→AI outbound gRPC 호출 3개(`extractReferenceData`, `startAnalysis`, `stopAnalysis`) — 전부 같은 AI 서버로 가므로 `"aiServer"` 서킷브레이커 하나를 같이 씁니다.

**어노테이션(`@CircuitBreaker`) 대신 수동 연동한 이유**: 이 3개 호출은 전부 `@Async` + `StreamObserver` 콜백 구조라, 메서드 자체는 gRPC 요청을 보내자마자 반환되고 실제 성공/실패는 **별도 스레드의 콜백**(`onNext`/`onError`)에서 나중에 결정됩니다. 어노테이션 기반 AOP는 "메서드 호출이 예외를 던졌는가"만 감지하므로 이 구조에서는 실제 결과를 알 수 없습니다. `CircuitBreakerRegistry`를 주입해 호출 전 `tryAcquirePermission()`으로 확인하고, `onNext`/`onError` 안에서 `cb.onSuccess()`/`cb.onError()`를 직접 기록합니다.

**설정**(`application.yml`): COUNT_BASED 슬라이딩 윈도우 10, 최소 호출 5, 실패율 임계 50%, OPEN 유지 10s, HALF_OPEN 시험 호출 3회, 자동 HALF_OPEN 전환입니다. actuator에 `circuitbreakers`/`circuitbreakerevents` 노출 + health indicator 등록(`/actuator/health`에도 `aiServer` 컴포넌트로 나타남).

**Docker 실측 — 상태 전이 전체**:
| 단계 | 조작 | 결과 |
|---|---|---|
| 정상 | 세션 생성(AI 정상) | `state: CLOSED`, `bufferedCalls: 1`, `failedCalls: 0` |
| 장애 유발 | `docker stop shadowfit-ai` 후 세션 생성 7회 연속 | `failureRate: 80%`(>임계 50%) → `state: OPEN`, `notPermittedCalls: 3`(이후 요청은 gRPC 시도 자체 없이 스킵, 로그에 "AI 서버 서킷브레이커 OPEN — ... 스킵" 확인) |
| 복구 | `docker start shadowfit-ai`, 10초 대기 후 조회 | `state: HALF_OPEN`(자동 전환, 시험 호출 3회 허용) |
| 복구 확인 | HALF_OPEN 상태에서 세션 생성 3회 | 전부 성공 → `state: CLOSED` 복귀 |

**해석할 때 주의할 점**: 이 세 호출은 이미 비동기(non-blocking)라 서킷브레이커가 "스레드 고갈 방지"를 해주는 것은 아닙니다. 여기서 얻는 것은 (1) AI가 죽은 걸 아는데도 매 요청마다 gRPC 커넥션 시도를 반복하지 않는 fail-fast, (2) `/actuator/health`·`/actuator/circuitbreakers`로 AI 장애를 운영 관점에서 바로 볼 수 있게 된 것입니다. ~~세션 자체의 후속 처리(예: OPEN 상태에서 스킵된 세션을 FAILED로 전환할지)는 이번 범위에 넣지 않았습니다 — 기존 `SessionTimeoutScheduler`가 결국 타임아웃으로 정리하므로 별도 상태 전이 로직은 추가하지 않았고, 필요하면 별개 논의.~~ **✅ 해결(2026-07-11) — §2-3-4 참고.**

~~**최초 구현의 문제(사용자 지적으로 발견)**: 위 실측은 `docker stop`(AI가 즉시 연결을 끊어 `UNAVAILABLE` 에러)만 검증한 것이었고, gRPC 호출에 데드라인이 없어서 **AI가 죽지 않고 그냥 응답만 안 주는(hang) 상황은 못 잡는** 상태였습니다 — `onNext`/`onError` 둘 다 안 불려서 서킷브레이커가 그 호출을 영원히 실패/느림으로 기록 못 함(`slowCallRateThreshold: 100%`도 사실상 무력화 상태).~~

**✅ 해결(2026-07-11, 같은 날 후속)**: `getAuthenticatedStub()`에 `withDeadlineAfter(5s)` 추가 — 데드라인 초과 시 gRPC가 자동으로 `onError(DEADLINE_EXCEEDED)`를 호출해 기존 기록 로직을 그대로 씁니다. Docker에서 `docker pause shadowfit-ai`(프로세스만 정지, TCP는 유지 — `docker stop`과 달리 실제 hang 재현)로 검증: 호출 1회 hang → 5초 후 `DEADLINE_EXCEEDED`로 실패 기록 → hang 5회 누적 시 `failureRate 83%`로 `OPEN` 트립 → `docker unpause` 후 자동 `HALF_OPEN`→`CLOSED` 복귀까지 확인했습니다. 커밋 `0c47598`.

**정리**: 테스트 유저(`cbtest@test.com`)는 실제 `DELETE` API로 삭제. 커밋 `215d49a`.

#### 2-3-4. 남은 문제 3개 정리: 세션 후속 처리 / 반대 방향 / 설정값 근거 (2026-07-11)

사용자가 §2-3-3 완료 직후 "이거 스프링만 하면 되는가, 쉽게 끝날 일인가"로 재검토를 요청해서 찾은 문제 3개를 정리합니다.

**1) 스킵/실패한 세션의 후속 처리 — 해결**: `sendAnalysisRequestToFastApi`에서 (a) 서킷브레이커 `tryAcquirePermission()` 실패로 스킵되는 경우, (b) `onError`로 실제 gRPC 호출이 실패하는 경우(데드라인 초과 포함) 둘 다에서 기존 `SessionService.markAsFailedIfStillInProgress(sessionId, now)`를 즉시 호출하게 했습니다. 이전에는 `SessionTimeoutScheduler`의 버퍼(기본 30분+)가 돌 때까지 세션이 `IN_PROGRESS`로 방치됐습니다. Docker 실측(`docker pause`로 재현): OPEN 스킵 경로로 처리된 세션 6건은 `start_time == end_time`(같은 초, gap 0초)로 즉시 `FAILED`, 데드라인을 실제로 탄 세션들은 5초(데드라인 값) 후 `FAILED` — 두 경로 모두 DB로 확인했습니다. 커밋 `50bcf82`.

**2) AI→Spring 반대 방향 — 이번 범위에서 제외하기로 결정(해결한 것은 아님)**: AI가 Spring에 걸어오는 콜백 3개(`savePoseDataBatch`, `completeAnalysis`, `reportFeedbackBatch`)는 AI가 caller, Spring이 서버라 이번에 붙인 것과 반대 방향 — Spring이 느려지거나 죽었을 때 AI 쪽을 보호하려면 AI(Python) 코드에 서킷브레이커를 붙여야 합니다. [[feedback_minimize_python_changes]]·[[project_keep_server_ai_architecture]] 방침(AI 서버는 손대지 않음)에 따라 이번 범위에 넣지 않았습니다. 빠뜨린 것이 아니라 결정한 것입니다.

**3) 서킷브레이커 설정값의 실측 근거 — 없음**: `slidingWindowSize=10`·`minimumNumberOfCalls=5`·`failureRateThreshold=50%`·`waitDurationInOpenState=10s`·`permittedNumberOfCallsInHalfOpenState=3`은 Resilience4j 공식 예제·업계 통상값에 가까운 **보수적 기본값**이지 이 프로젝트의 실제 트래픽으로 튜닝한 값이 아닙니다. [[project_loadtest_env_constraint]](i3-6100 2코어에 mysql+backend+ai+부하도구 동거) 때문에 "이 설정이 최적"이라고 실측으로 주장하는 것 자체가 이 환경에서는 의미가 약합니다. 튜닝하려 해도 서버 잡음과 구분되지 않을 가능성이 크다는 것이 이미 `pose-ingest-downsampling.md §5-1(5)`(HikariCP pool 10→30 실측)에서 이미 확인됐습니다. 이 설정값들은 설계대로 동작하는지만 실측으로 확인했고(§2-3-3·§2-3-4-1), "이 숫자가 최적"이라는 주장은 하지 않습니다.

#### 2-3-1. 쓰기(Create) 경로: MediaPipe와 gRPC의 시간 비율, GPU를 쓴다면

**질문**: `startAnalysis`(세션 생성)가 이미 FastAPI 호출을 `@Async`로 분리해놨는데, 그럼 쓰기 한 건을 만들어내는 데 드는 시간은 MediaPipe(추론)와 gRPC(전송) 중 뭐가 더 큰가.

**CPU 기준 (현재, `latency-perception.md` §3·§10.1, `ai-load-budget.md §8` 추정치)**:

| 구간 | 시간 |
|---|---|
| MediaPipe landmark 추출 (프레임당) | ~20~50ms |
| gRPC `ReportFeedbackBatch` RTT (배치당 1회) | 10~50ms |

배치(R=25프레임, `load-test-strategy.md §7.9` 기준) 단위로 누적하면 MediaPipe ≈ 25×20ms=500ms(변동비, 프레임마다 선형 누적) vs gRPC 10~50ms(고정비, 배치당 1회) — **MediaPipe가 10~50배 큽니다**. gRPC는 병목이 아닙니다.

**GPU 가정 시 (AWS GPU 인스턴스, `ai-load-budget.md:45` 기존 추정치 "GPU면 ~5ms")**:

```
CPU: MediaPipe(20~50ms)  >>>  gRPC(10~50ms)   ← MediaPipe 압도
GPU: MediaPipe(~5ms)     ≈    gRPC(10~50ms)   ← 비율 역전, gRPC가 같거나 더 큼
```

MediaPipe를 GPU로 5ms까지 줄이면 "MediaPipe가 대부분이라 gRPC는 신경 쓰지 않아도 된다"는 지금 결론이 바뀝니다. 단, 이 역전이 실제로 이득이려면 아래 세 가지가 같이 성립해야 합니다 — **하나라도 맞지 않으면 GPU 도입은 손해이거나 무의미**:

1. **네트워크 위치**: 지금 gRPC 10~50ms 추정은 AI·Spring이 같은 로컬망이라는 전제. AI만 AWS GPU로 옮기고 Spring은 그대로면 gRPC가 WAN을 거쳐 수십~수백ms로 늘 수 있습니다 — Spring도 같은 VPC/리전으로 같이 옮겨야 GPU 이득이 남습니다.
2. **배치화 전제**: `ai-load-budget.md §6.2 (a)`가 이미 "인프라 변경, **단일 노드에선 어려움**"이라고 명시. MediaPipe pose 모델은 모바일용 경량 모델이라, 지금처럼 세션당 프레임을 하나씩 동기 스트림으로 처리하면 GPU 커널 실행 오버헤드 때문에 5ms까지 줄지 않을 수 있습니다 — 여러 세션 프레임을 배치로 묶어야 GPU 이득이 실현되는데, 이건 지금 구조(실시간 동기 스트림)와 맞지 않는 구조 변경입니다.
3. **수평 확장을 막는 원인은 별개**: GPU는 인스턴스 1개의 처리 시간만 줄입니다. `ai-backend-coupling.md 분기 D`의 실제 확장 제약(`session_state` in-memory → 인스턴스 여러 개 못 띄움)은 GPU와 관계없이 그대로 남습니다. `ai-load-budget.md §6.2`도 GPU(a)보다 세션 상태 외부화(b)를 정식 출시 시 우선 검토로 추천.

**판단**: 이 프로젝트에 GPU/AWS 인스턴스를 실제로 도입할 계획은 없습니다([[project_keep_server_ai_architecture]]) — 위 분석은 구현 대상이 아니라 **면접 설명을 위한 가정**입니다. GPU를 쓰면 빨라진다고만 답하지 않고 네트워크 위치·배치 처리 전제·수평 확장 제약까지 함께 보려고 적었습니다. 이 프로젝트의 우선순위(§3)에는 영향이 없습니다 — AI 서버는 손대지 않는 대상([[project_keep_server_ai_architecture]], [[feedback_minimize_python_changes]]).

#### 2-3-2. 현재 배포 구조(Docker 번들) + 3구간(MediaPipe·gRPC·MySQL) 시간 분해

**현재 배포 구조 확인** (`docker-compose.yml`): `mysql`·`shadowfit-backend`·`shadowfit-ai`가 전부 같은 `shadowfit-net` bridge 네트워크, 같은 compose, 사실상 같은 물리 서버에 번들돼 있습니다. `ai-server/Dockerfile`도 `python:3.12-slim` base — CUDA/GPU 런타임 없음, 지금은 순수 CPU-only. 즉 §2-3-1의 "조건1(네트워크 위치)"이 지금은 **구조상 이미 충족**돼 있습니다 — Spring↔AI gRPC가 인터넷/리전 간이 아니라 같은 호스트의 Docker bridge를 거칩니다.

같은 호스트 bridge 통신은 물리 NIC·스위치를 거치지 않고 커널 내부 veth pair만 거치므로, 순수 네트워크 전송 자체는 **~0.1~1ms** 수준으로 추정됩니다(loopback ~0.02~0.05ms와 물리 LAN ~0.2~1ms 사이). 즉 문서들에 적은 "gRPC RTT 10~50ms"의 대부분(9~49ms)은 네트워크가 아니라 **protobuf 직렬화 + gRPC 프레이밍 + 서버 쪽 처리**에 드는 시간입니다.

**3구간 종합 — 배치(R=25프레임, `load-test-strategy.md §7.9` 기준) 단위 누적**:

| 구간 | CPU (현재) | GPU (가정) |
|---|---|---|
| MediaPipe 추론 (25프레임 누적, 프레임당 20~50ms / GPU면 ~5ms — `ai-load-budget.md:45`) | 500~1,250ms | 125ms |
| gRPC 전송 (배치당 1회, 순수망 <1ms + 직렬화/처리 나머지) | 10~50ms | 10~50ms (동일 — 코로케이션 유지 전제) |
| Spring MySQL `INSERT` batch (`latency-perception.md:56`) | 20~100ms | 20~100ms |
| **배치 1개 총합** | **530~1,400ms** | **155~275ms** |
| MediaPipe가 차지하는 비중 | **89~94%** | **45~81%** |

**MediaPipe : (gRPC+MySQL) 비율**

| | 비율 | 의미 |
|---|---|---|
| CPU | 약 **8~17배** | MediaPipe가 대부분, gRPC+MySQL은 작음 |
| GPU | 약 **0.8~4배** | 차이가 크게 줄어듦, 최악 케이스(gRPC 직렬화 49ms+MySQL 100ms=149ms > MediaPipe 125ms)는 **역전 가능** |

**GPU 가정 시 Spring 쪽이 신경 써야 할 것** (지연과 용량을 구분):
- **지연** — MediaPipe가 더는 대부분을 차지하지 않으므로 Spring/MySQL 쓰기 경로가 새 병목 후보입니다. `load-test-strategy.md §9.3`("병목은 이동합니다. AI 수평 확장 후 다음 병목은 MySQL 커넥션·gRPC 콜백 경로 = 백엔드 차례")과 정확히 같은 원리, 컴포넌트 분리 테스트(§7.5~7.8)로 이미 원리는 확인했습니다(batch 적재 +99% throughput·−37% p99, 한계 잠정 ~64 RPS). 단 그 숫자는 i3-6100 2코어 서버([[project_loadtest_env_constraint]])에서만 맞는 값이라 AWS에서는 다시 재야 합니다. 원리만 그대로 적용됩니다.
- HikariCP pool 사이징(현재 "10 유지" 근거)도 물리 2코어 서버에서만 맞는 결론입니다. 새 인스턴스 코어 수로 다시 계산하고 재야 합니다.
- Resilience4j 서킷브레이커(§2-3의 기존 문제)가 꼭 필요해집니다 — AI가 GPU로 속도 제한 역할(20~50ms/프레임)을 하지 않게 되면 Spring 쓰기 경로가 지금보다 빠른 속도로 밀려들 수 있고, 동기 콜백 구조상 Spring이 못 받으면 AI worker까지 막힙니다(§9-1).
- 배치 크기 R·flush 주기(현재 3~4초, AI CPU 속도를 전제로 정한 값)를 다시 조정해야 합니다.
- **용량**(동시 사용자 수)은 GPU와 관계없습니다. `ai-backend-coupling.md 분기 D`(`session_state` in-memory)가 여전히 용량을 정합니다. Spring이 아니라 AI 쪽 구조 문제입니다.

**판단**: §2-3-1과 같이 실제 착수 대상이 아니라 면접 설명을 위한 가정입니다. 배치 위치 확인 → GPU 도입 시 비율 변화 → 지연과 용량 구분 → Spring 쪽에서 다시 볼 항목 4개 순서로, **한 가지를 바꾸면 기존 가정(물리 서버 기준 pool 크기, 배치 속도, 네트워크 위치)이 어떻게 달라지는지**를 정리했습니다.

### 2-4. tcpdump를 이용한 패킷분석 장애해결 — ✅ §7.7 재현 완료(2026-08-26)

**현재 상태**: `loadtest/results/tcpdump-repro-2026-08-26/README.md` — §7.7("ghz 측정 종료 시
in-flight `Unavailable`")을 TCP 패킷 레벨로 다시 확인했습니다. 클라이언트(ghz)가 먼저 FIN을 보내고 서버는
FIN/RST를 먼저 보내지 않는다는 것을 캡처로 확인 — §7.7의 "서버 결함 아님, 측정 종료 아티팩트" 결론에
패킷 증거를 더했습니다. 절대 수치는 로컬 서버 한 대에서만 맞고([[project_loadtest_env_constraint]]), 원리만 인용할 수 있습니다.

**적용 가능성 판단**: 낮거나 제한적입니다. 이유:
- 로컬 단일 서버([[project_loadtest_env_constraint]])라 진짜 네트워크 장애(패킷 손실, 지연, 파티션)가 발생할 여지가 적습니다.
- 실사고 없이 "tcpdump 켜봤다"는 인위적인 시연이라 설득력이 약합니다.

**단, 실제로 겪은 사건이 하나 있습니다**: `load-test-strategy.md §7.7`의 "ghz 측정 종료 시 in-flight 100건 `Unavailable`" — 원인을 로그 타임스탬프로 규명했지만, **TCP 레벨 증거(FIN/RST 시퀀스)는 보지 않았습니다**. 이걸 재현하면서 tcpdump로 캡처해 애플리케이션 로그와 TCP 패킷 두 가지로 확인하면, 인위적인 시연이 아니라 **실제 사건의 증거를 하나 더하는 것**이 됩니다.

**추천**: 새 장애를 억지로 만들지 말고, §7.7 재현 시나리오에 한해서만 씁니다. 우선순위는 낮습니다(선택 항목).

### 2-5. properties/yml의 connection 설정: 문서화 완료 (2026-07-11)

> 🔴 **이 절은 2026-07-11 스냅샷이고, 아래 "현재 상태"는 지금과 다릅니다** (2026-08-08 확인). 날짜가 박힌 기록이라 본문은 그대로 두고 확인한 상태만 여기 적습니다.
>
> | | 이 절이 적은 것 (07-11) | **실제 (2026-08-08 코드 확인)** |
> |---|---|---|
> | 값 | `10` | **`15`** (`application.yml:25`) |
> | 위치 | `application.properties` | **`application.yml` 에서만** — `application.properties:10`은 *"yml에서만 관리"* 라는 주석만 남아 있다 |
>
> **왜 옮겼나**: 2026-07-25(PR #53)에 15로 올렸는데, `properties`에 남아 있던 `10`이 우선순위(properties > yml)로 **yml 설정을 오류 없이 무시**하고 있었습니다. CodeRabbit이 Major로 잡았습니다. 그래서 한 곳에서만 관리하도록 정리했습니다.
>
> ⚠️ **그리고 "15"의 근거도 이제 맞지 않습니다**: 2026-08-08 격자 재측정에서 **초당 ~205건 수준에서는 pool 5~20이 모두 비슷했습니다**(급격한 저하 없음, 실패 0). **풀이 병목이 아닌 것은 확실합니다.** `pool=20`은 20개 중 2~3개만 쓰고 `pool=5`는 포화인데 처리량이 같습니다. 원인은 우리가 넣은 다운샘플(R=5)이 배치당 25행 → 5행으로 줄인 것이고, 대조군(R=1 복원)에서 RPS 1.7배·p99 4.9배 차이로 확인했습니다.
>
> 🔴 **병목이 어디인지는 결론이 두 번 바뀐 끝에 답이 나왔습니다.** 초판의 *"백엔드 CPU로 옮겨갔다"* 는 근거(백엔드 128% / MySQL 53%)가 **커밋된 원본에 없어** 철회됐고(MySQL 지표는 수집조차 안 됐다), 그다음 1순위로 적은 *"부하기 커넥션 1개"* 도 반증됐습니다(`--connections` 1→16에서 230→211).
>
> ✅ **답: 커밋 `fsync`** ([`../../loadtest/results/ceiling-fsync-2026-08-08/`](../../loadtest/results/ceiling-fsync-2026-08-08/)). 내구성 설정만 바꿔 **231.6 → 803.1 RPS**. 세 서버 CPU가 전부 유휴인데 처리량이 고정이라 «계산»이 아니라 «대기»를 찾은 결과입니다. ⚠️ **완화 설정은 진단용이고 채택하지 않았습니다.** 이 문서의 목적으로 보면 *"한계를 알고도 안 고친 이유(내구성 우선 + 목표 규모 대비 여유)"* 가 이 체크리스트에 남을 항목입니다.
>
> 🔴 **2026-08-09: 그 답은 조건부였습니다** ([4차](../../loadtest/results/commit-count-2026-08-09/), [#166](https://github.com/Shadowfit/init/issues/166)). 다세션 페이로드에서는 완화 효과가 **1.03배**라 fsync가 한계가 아닙니다. **여기에 남길 내용도 바뀝니다.** *"한계를 알고도 안 고쳤다"* 보다 **부하 시나리오 때문에 그런 결론이 나왔다는 것을 직접 찾아낸 점**이 더 중요합니다. 경고는 이미 저장소 안에 있었고(`gen_batch_multi.py:4-8`) 두 번의 측정이 그 파일을 안 썼습니다.
>
> 값을 어떻게 할지는 [`pool-cliff-vs-concurrency.md`](./pool-cliff-vs-concurrency.md) §8 미결. 아래 §2-5 본문의 *"왜 10인가"* 논의는 **두 번 바뀌기 전의 내용**으로 읽을 것.
>
> 📌 **이 절의 §2-5 «전이 한계» 경고가 세 번째로 맞았습니다.** 그 문단은 *"이 결론은 측정 환경에 종속된다"* 고 적어뒀는데, 그 뒤 실제로 **배포 형태(로컬→분리)·우리 코드(R=25→5)·측정 도구(부하 생성기 설정)** 세 가지에서 전제가 바뀌었습니다.

**현재 상태**:
- ~~`application.properties`: `hikari.initialization-fail-timeout`, `hikari.connection-timeout`만 명시. `maximum-pool-size`는 Spring Boot 기본값(10)에 암묵적으로 의존.~~ **✅ `maximum-pool-size=10` 명시 완료** — 실측 근거 주석과 함께 `application.properties`에 추가.
- `pose-ingest-downsampling.md §5-1(5)`에서 이미 **pool 10→30 재생성 실측** — 개선 0, 오히려 저~중 동시성에서 악화됐습니다. 결론: "한계는 풀이 아니라 서버(물리 2코어)", HikariCP 스위트스폿(물리코어×2+1≈5) 기준으로 pool=10은 이미 그보다 큽니다.

**판단**: 이미 실측 기반으로 "왜 10을 유지하는지" 설명할 수 있는 상태였습니다 — 코드/동작 변경 없이(Spring Boot 기본값도 10) "기본값에 우연히 의존"에서 "실측 후 의도적으로 10 유지"로 의도만 드러냈습니다. Docker 재기동 후 `/actuator/metrics/hikaricp.connections.max`로 10.0이 반영된 것을 확인했습니다. 커밋 `d07d25a`.

**⚠️ 이 "10 유지" 결론의 전이 한계(2026-07-11, 사용자 질의로 확인)**: HikariCP 스위트스폿 공식(코어×2+스핀들)이 원래 가리키는 건 **DB 서버의 코어수**입니다. 지금 실측은 mysql·backend가 **같은 물리 2코어를 공유**하는 로컬 docker-compose 환경이라 "서버가 병목"이라는 결론이 앱 서버 코어 병목인지 DB 서버 코어 병목인지 구분되지 않습니다. 실제 프로덕션(관리형 DB로 앱 서버와 DB를 분리하는 게 표준 — RDS 등)이라면 백엔드 코어수는 커넥션 풀 사이징과 무관해지고 DB 서버 코어·디스크 기준으로 재실측해야 합니다. 상세: [`pose-ingest-downsampling.md §5-1(5)`](./pose-ingest-downsampling.md) 추가 정정 참고. 결론 자체(코드에 `10` 명시)는 유효하지만, "왜 10인가"의 근거는 이 로컬 동거 환경에서만 맞는 것으로 정정합니다.

**분리 배포 가정 시 이론 계산**: `db.t4g.micro`(2 vCPU) RDS를 가정하면 공식상 스위트스폿은 **5**(`(2×2)+1`) — 로컬 실험에서 나온 숫자와 우연히 같지만 이유는 다릅니다(로컬은 backend+mysql 코어 공유, RDS 가정은 DB 전용 코어). 실제 RDS는 안 띄움(비용 발생, 미결정). 이론 계산이며 실측이 아닙니다. 상세: [`pose-ingest-downsampling.md §5-1(6)`](./pose-ingest-downsampling.md).

### 2-6. k6을 이용한 부하테스트: 검토 후 채택하지 않음 (2026-07-05 기준)

**현재 상태**: `load-test-strategy.md §8, §11`에서 이미 도구 선택을 끝냈습니다. gRPC 부하(쓰기의 핵심 경로)는 **ghz**("gRPC용 k6"), E2E는 **Locust**(프레임 리플레이가 Python이라 유리)를 쓰고, k6는 쓰지 않습니다.

**적용 가능성**: 제한적입니다. 이유:
- 이 프로젝트 부하의 핵심(pose_data 배치 적재)은 REST가 아니라 gRPC라 k6보다 ghz가 정확히 맞는 도구 — 이미 그렇게 정했습니다.
- k6이 의미 있으려면 REST 엔드포인트(`ExerciseReportController`의 `GET /reports` 등, projection 개선을 검증한 그 경로) 부하테스트인데, 이미 EXPLAIN·응답시간 실측이 끝난 지점이라 **같은 결론을 다른 도구로 다시 확인**하는 정도입니다.

**과설계 주의**: "k6도 써봤다"고 말하려고 추가하지는 않습니다. 왜 쓰지 않았는지(gRPC에는 ghz가 맞음) 설명하는 편이 낫습니다.

**추천**: 굳이 하려면 REST 리포트 엔드포인트 1회성 부하테스트로만 하고, 대표 사례로는 추천하지 않습니다.

### 2-7. thread 수치 튜닝 + tomcat 대신 netty(WebFlux): 필요 없음(역효과), 의존성 정리는 완료

**현재 상태**(2026-09-10 재확인): `build.gradle`에 `spring-boot-starter-web`(Tomcat)만 있고 **`webflux`·`reactor`·`WebClient`는 의존성에도 소스에도 없습니다.** `backend/build.gradle`·`backend/src/main/java` 전수 grep 0건. 구동 서버는 Tomcat입니다. Tomcat 스레드 풀 크기는 `application.yml`에 `server.tomcat.threads.*` 설정이 없어 기본값(200) 그대로입니다. 튜닝한 적은 없습니다(같은 파일의 `server.tomcat.mbeanregistry.enabled: true`는 메트릭 노출용이라 풀 크기와 무관).

~~**옛 서술(2026-08-26 이전)**: `build.gradle`에 `spring-boot-starter-web`과 `spring-boot-starter-webflux`가 둘 다 존재하고, 리액티브 `WebClient` 빈(`WebClientConfig.fastapiWebclient`)이 `ExerciseAnalysisService:38`에 주입만 되고 실사용 0건인 죽은 의존성.~~
→ **정정**: 이 서술은 한때 사실이었고, **2026-08-22 커밋 `8baf8976`(#286 → PR #294, "Spring↔AI HTTP 죽은 배선을 걷어낸다")이 `WebClientConfig.java`·`build.gradle`의 webflux 의존성·`ExerciseAnalysisService`의 주입 필드·`application.yml`/compose의 관련 설정을 한꺼번에 제거**하면서 사실이 아니게 됐습니다. 아래 결정 로그 2026-08-26 항목이 "과거 한때 있다가 정리됐거나 서술이 부정확했던 것으로 보이나 원인은 미확인"으로 남긴 질문의 답이 이 커밋입니다. **WebFlux 서버 전면 전환 비추천 판정 자체는 그대로 유효** — 근거(JPA/`JdbcTemplate` 블로킹 스택)가 그대로입니다.

**적용 가능성 판단**:
- **Netty(WebFlux) 전면 전환**: 추천하지 않습니다. DB 액세스가 JPA/`JdbcTemplate`(블로킹 JDBC)인 이상, 서버만 논블로킹으로 바꿔도 스레드가 JDBC 호출에서 결국 블로킹되어 이득이 없습니다(R2DBC로 갈아타지 않는 한). "블로킹 스택 위에 리액티브를 쓰는 것은 안티패턴"이라고 판단해 **하지 않았다**고 설명하는 편이 낫습니다.
- **Tomcat thread 수치 튜닝**: 가능은 하지만 [[project_loadtest_env_constraint]] — 물리 2코어 로컬 서버에서 스레드 풀 크기를 바꿔가며 절대 처리량을 비교해도 코어 경합 잡음과 구분되지 않습니다. `pose-ingest-downsampling.md §5-1(5)`에서 HikariCP 풀 사이징도 동일하게 서버가 한계였던 것과 같은 문제입니다.

**대신 제안**:
- ~~미사용 `webflux`/`WebClient` 의존성을 정리(dead code 청소)하거나,~~ **✅ 정리 완료(8baf8976)** — 남은 건 "왜 WebFlux 서버로 안 갔는지"를 판단 근거로 문서화하는 쪽이고, 그게 이 §2-7 자체입니다. 코드 정리보다 **판단 근거를 남기는 쪽이 포트폴리오에 더 도움이 됩니다**.
- 스레드 풀 수치 자체는 "코어수 기반 산정 공식(예: Tomcat 권장 = I/O 대기비율 고려한 200 기본값이 이 환경엔 과함)"을 이론적으로 설명하는 정도로만 쓰고, 실측 절대값은 내세우지 않습니다.

### 2-8. JVM을 통한 성능개선 (GC, ratio 튜닝): 제한적, 튜닝 대신 GC가 원인이 아님을 확인하는 쪽을 추천

**현재 상태**: `Dockerfile`의 `ENTRYPOINT ["java", "-jar", "app.jar"]`에 GC 관련 JVM 옵션이 전혀 없습니다(기본 GC 그대로). GC 튜닝을 실측한 문서도 없습니다. 단, `load-test-strategy.md §7.7`에서 에러 원인을 추정할 때 "GC stall"을 후보로 올렸다가 **데이터로 기각**한 사례는 있습니다(원인은 측정 종료 시 in-flight 강제 종료).

**적용 가능성 판단**: 제한적입니다. [[project_loadtest_env_constraint]] 그대로 적용됩니다 — 물리 2코어 로컬 서버에서 GC 정책/힙 비율을 바꿔가며 적용 전후 처리량 개선을 주장하면, `pose-ingest-downsampling.md §5-1(5)`의 풀 사이징 실험과 똑같이 **서버 잡음과 구분되지 않아 의미가 없을** 가능성이 큽니다. "GC 튜닝으로 N% 개선" 같은 절대 수치는 쓰지 않는 것을 권합니다.

**이 환경에서도 의미 있게 보여줄 수 있는 형태**:
- **GC가 원인이 아니었다는 증거로 활용**: §7.7에서 이미 "GC stall 아니었다"고 텍스트로만 결론 냈던 걸, 실제로 `-Xlog:gc` 켜고 배치 INSERT 부하 중 GC 이벤트/일시정지시간을 관찰해서 **로그로 뒷받침**하면 근거가 분명해집니다. 개선 효과를 주장하는 것이 아니라 반증입니다.
- **컨테이너 인식 설정만 최소 적용**: `-XX:MaxRAMPercentage` 같은 컨테이너 메모리 인지 옵션을 명시하는 정도는 추천합니다. 컨테이너 환경에서 JVM 기본 동작에만 기대지 않기 위한 것이고, 효과를 실측한 것이 아니라 모범 사례를 적용한 것으로만 설명합니다.

**추천**: GC 튜닝 효과는 다루지 않고, GC가 병목이 아니었다는 것을 로그로 다시 확인합니다.

### 2-9. gRPC 구간 DB 쓰기(pose_data/session_feedback_logs) 추가 최적화 후보: 조사 완료, 착수 전

**착수 예정: 2026-07-06(내일)** — 아래 중 어느 것부터 할지는 정하지 않았고, 사용자 확인을 기다립니다.

**이미 적용 확인됨** (그래서 아래 후보에서 제외):
- `rewriteBatchedStatements=true`(`application.yml:17`), IDENTITY PK 확인 후 `JdbcTemplate.batchUpdate` 전환, `INSERT IGNORE`+UNIQUE KEY 멱등성, HikariCP pool 10 유지(30 실측 후 기각).

**새 후보 3개** (코드로 확인, 우선순위순):

1. ~~**`session_feedback_logs` 중복 인덱스**~~ — **✅ 해결(2026-07-24)**. 스크래치 테이블(`session_feedback_logs_scale`, 100만 행, [`loadtest/measure_redundant_index.sh`](../../loadtest/measure_redundant_index.sh))로 실측: EXPLAIN 상 실사용 쿼리 2종(`findBySessionIdOrderByOccurredAtAsc`, `GROUP BY feedback_type` 집계) 둘 다 `idx_session_feedback` 존재 시에도 옵티마이저가 `uk_session_event`만 선택(읽기 이득 0 확인) + 동일 규모(10만 행) batch INSERT가 3-index 7,894ms → 2-index(drop 후) 6,202ms(약 −21%, 로컬 2코어 환경이라 절대값보단 방향 신뢰). `idx_session_feedback` 제거, `mysql/schema.sql`에 반영.
   - 🔴 **이 결론의 근거는 V5에서 없어졌습니다** ([#320](https://github.com/Shadowfit/init/issues/320)). 위 판정의 근거는 「`idx_session_feedback`가 `uk_session_event`의 선두 2컬럼과 겹친다」였는데, `V5__feedback_log_rep_key.sql:52-53`이 그 키를 **`uk_session_rep (session_id, rep_number, feedback_type)`으로** 바꿨습니다. 새 키는 `occurred_at`을 두 번째로 갖지 않으므로 겹침이 없어졌고, `findBySessionIdOrderByOccurredAtAsc`의 정렬은 **이제 filesort입니다**(V5:58-70에도 같은 내용이 미측정으로 적혀 있습니다).
   - **결론(인덱스를 안 되살린다)은 유지됩니다.** 다만 근거가 「중복이라서」가 아니라 「세션당 정렬 대상이 수십 행이라 filesort가 싸다」로 **바뀌었습니다**. 그 새 근거는 구조적 판단이고 **EXPLAIN으로 확인하지 않았습니다.**
   - ⚠️ 위 측정 스크립트(`measure_redundant_index.sh`)는 **V5 이전 스키마를 만듭니다.** 지금은 `REDUNDANT_INDEX_PRE_V5=1` 없이는 실행되지 않습니다 (#320).
2. **배치 전 동기 존재검증 라운드트립** — `savePoseDataBatch`/`saveBatch`가 batch INSERT 전 `sessionRepository.existsById(sessionId)`를 별도 SELECT로 먼저 실행해 배치당 왕복이 2회입니다. FK(`ON DELETE CASCADE`)가 이미 무결성 보장하므로 사전체크 제거 + FK violation을 예외로 변환하면 왕복 1회로 줄일 수 있습니다. 대신 에러 처리 계약이 바뀝니다.
3. **트랜잭션 격리수준 미검토** — MySQL 기본 REPEATABLE READ 그대로, 배치 INSERT 위주 워크로드에서 READ COMMITTED로 gap lock 범위를 줄일 수 있는지 살펴보지 않았습니다. 단 우리 배치가 대부분 INSERT뿐이라 gap lock 경합 자체가 적을 수 있어 이득이 있을지부터 이론적으로 먼저 따져봐야 합니다.

---

## 3. 종합 추천 순서 (우선순위, 결정 아님)

> **2026-07-11 정정**: 원래 BE-03(기능 갭)을 0번 선결 전제로 두었으나, 사용자 확인 결과 **캐시의 우선순위가 BE-03보다 높아** 정정했습니다. BE-03은 "이게 돼야 다른 게 논의 가능"한 강제 선결 조건이 아니라, 그냥 성능 기법 8개와 별도 분류(기능 갭)인 항목 중 하나로 순위를 다시 정했습니다.

1. ~~**로컬 캐시(Caffeine)** — `FeedbackTemplateService` 대상, 작고 명확한 범위, 히트율 실측 가능.~~ **✅ 완료(2026-07-11)** — §2-2-2 실측 결과 참고. ~~`exercises`(임계값) 등 후속 캐싱 후보는 별개 미결정.~~ **✅ exercises도 착수+완료(2026-07-11)** — §2-2-3 참고(evict 필요한 케이스로 차별화, AI 서버 미연동 문제는 따로 적음). **✅ exercise_references도 착수+완료(2026-07-11)** — §2-2-4 참고(마지막 남은 캐싱 후보, detached 엔티티 문제 없는 케이스). 10개 테이블 인벤토리 기준 캐싱 후보는 이것으로 끝입니다.
2. **BE-03 착수(GPT/Claude 리포트 자동 생성)** — [`22-backend-tasks-detail.md`](../tasks/22-backend-tasks-detail.md) 기준 `GptFeedbackService` 신설 + LLM 호출 후 `Report` 저장 + 세션 종료 콜백 연결(추정 6h). **선결 미결정**: OpenAI vs Anthropic 선택(같은 문서 "리스크/의존"에 `decisions/llm-provider.md` 분리 추천). `reports`가 §2-2-1에서 확인했듯 쓰기 경로 자체가 없어 실제 세션 완료 시 404가 나는 상태라는 기능 갭은 여전히 유효 — 다만 다른 항목의 강제 선결 조건은 아님.
3. ~~**Resilience4j 서킷브레이커** — 이미 OPEN이던 항목 재확인, 비동기 구조에 추가하기만 하면 됨.~~ **✅ 완료(2026-07-11)** — §2-3-3 참고. CLOSED→OPEN→HALF_OPEN→CLOSED 상태 전이 전체를 Docker로 실측했습니다.
4. ~~**connection 설정 문서화** — `maximum-pool-size=10` 명시(코드 변경 아닌 설정 동기화).~~ **✅ 완료(2026-07-11)** — §2-5 참고. 커밋 `d07d25a`.
5. (선택) **tcpdump** — §7.7 재현 한정.
6. (선택) **GC 반증** — 튜닝 아닌 "GC 아니었다"는 증거 보강.
7. **k6 / netty 전환** — 추천하지 않으며, 필요할 때 언급만 합니다.

---

## 결정 로그
- 2026-07-05: 문서 최초 작성. 8개 항목(EXPLAIN·로컬캐시·비동기외부호출·tcpdump·connection설정·k6·thread/netty·JVM GC) 코드 근거로 현재상태·적용가능성 분석. 착수 여부·순서는 미결정, 사용자 확인 대기.
- 2026-07-05: §2-2-1 추가. 스키마 10개 테이블 전체 쓰기 경로 인벤토리 — 쓰기 있음 7개, 없음 3개(`reports`·`exercise_feedback_templates`·`body_records`). `reports`는 쓰기 경로 자체가 없어 미구현 기능 흔적으로 별도 확인 필요, `body_records`는 엔티티조차 없습니다. 새 결정 아닌 기존 캐싱 후보 판단의 근거 보강.
- 2026-07-05: `reports` 쓰기 경로 없음의 원인 확인 — [`22-backend-tasks-detail.md`](../tasks/22-backend-tasks-detail.md) BE-03("GPT/Claude 리포트 자동 생성") 미착수가 원인. 버그·누락 아닌 별도 작업 대기 상태로 §2-2-1 표에 반영. 새 결정 아닌 원인 규명.
- 2026-07-11: §2-2 로컬 캐시 **구현+실측 완료**. 사용자 확인을 거쳐 대상(`FeedbackTemplateService.getTemplatesByExercise` 단독)·TTL(1시간 안전판)·패턴(cache-aside)·매니저 구성(Boot 자동설정)·키(SpEL) 확정 후 착수. 실제 Docker 환경에서 히트율 95.2%(60 hit/3 miss, actuator 실측)·HIT 평균 23.6ms·MISS 평균 43ms(n=2, 표본 작음 명시) 확인. 착수 중 `spring-boot-starter-cache` 누락으로 기동 실패(`CaffeineCacheManager` 클래스가 별도 모듈) 겪고 수정, `spring.cache.cache-names` 미등록 시 지연생성 캐시가 Micrometer에 안 잡히는 것도 실측 중 발견해 반영. §1 표·§3 우선순위 갱신. 후속(`exercises` 캐싱 등)은 별개 미결정으로 남겼습니다.
- 2026-07-05: §3 우선순위에 BE-03 착수를 0번(기능 갭, 성능 기법과 별개 분류)으로 추가. LLM provider(OpenAI/Anthropic) 선택이 선결 미결정으로 남음 — 착수 여부·순서는 여전히 사용자 확인 대기.
- 2026-07-05: §2-3-1 추가. 쓰기(Create) 경로의 MediaPipe vs gRPC 비율을 CPU 기준(MediaPipe 압도, 10~50배)과 GPU 가정 시(비율 역전, gRPC와 비등)로 분해. GPU 도입은 네트워크 위치(AI·Spring 동일 리전 필요)·배치화 전제(단일 노드에선 어려움, `ai-load-budget.md §6.2`)·수평 확장 제약(`session_state` 외부화는 별개, 분기 D)가 그대로 맞아야 성립한다는 조건부 판단. 실제 착수 대상이 아니라 면접 설명을 위한 가정 — §3 우선순위 변경 없습니다.
- 2026-07-05: §2-3-2 추가. `docker-compose.yml` 확인 결과 mysql·backend·ai가 이미 같은 bridge 네트워크·같은 서버에 번들 — §2-3-1 "조건1(네트워크 위치)"이 구조상 이미 충족돼 있음을 코드로 확인. 이를 근거로 MediaPipe·gRPC·MySQL 3구간 시간을 배치(R=25) 단위로 표로 종합(CPU 총합 530~1,400ms vs GPU 155~275ms, MediaPipe:gRPC+MySQL 비율 CPU 8~17배 → GPU 0.8~4배로 역전 가능) + GPU 가정 시 Spring 쪽 재점검 항목 4개(HikariCP 재실측·Resilience4j 필요성 상향·배치 R 재튜닝·용량은 AI 쪽 문제로 분리) 정리. 새 결정 아닌 기존 추정치들의 종합·시각화, 착수 대상 아님.
- 2026-07-05: §2-9 추가. gRPC 구간 DB 쓰기(pose_data/session_feedback_logs) 추가 최적화 후보 3개(중복 인덱스, 배치 전 동기 존재검증 라운드트립, 트랜잭션 격리수준 미검토) 코드로 확인. 2026-07-06(내일) 착수 예정 — 어느 후보부터 할지·전부 할지는 미정, 사용자 확인 대기.
- 2026-07-11: §2-2-2 "남은 것"으로 미결정 남겨뒀던 `exercises`(임계값) 캐싱 후속, 사용자 확인 후 착수+완료. §2-2-3 추가 — feedback_templates와 달리 쓰기 경로(`updateThresholds`, dirty-checking)가 있어, 캐시가 반환하는 detached 엔티티에 setter를 호출하면 변경 감지가 안 걸려 저장이 오류 없이 무시되는 문제를 구현 전에 식별하고 읽기(`findByIdCached`)/쓰기(`findById`+`@CacheEvict`) 경로를 분리해 회피. 착수 전 조사로 gRPC `AnalyzeRequest`에 threshold 필드가 없고 AI 서버가 자체 상수를 써서 이 값이 실제 분석 로직엔 미반영 상태(캐싱과 무관한 기존 문제)임을 코드로 확인해 기록. Docker 실측으로 MISS→HIT→(관리자 갱신)→evict 후 재-MISS 사이클을 `cache.gets` 카운터로 검증. 테스트 유저는 실제 삭제 API로 정리하며 직전 회원탈퇴 버그(`72e8924`)도 재검증. 커밋 `8a2824f`. §1 표·§3 우선순위 갱신.
- 2026-07-11: §3 우선순위 정정. 기존에 BE-03(GPT/Claude 리포트 자동 생성)을 0번 "선결 전제"로 올려뒀던 것을, 사용자 확인 결과 **캐시가 BE-03보다 우선순위 높음**으로 정정 — BE-03을 다른 항목의 강제 선결 조건이 아닌 순위 2번(기능 갭, 여전히 유효하지만 비강제)으로 재조정. 캐시(§2-2)는 feedback_templates·exercises 모두 완료된 상태라 실질적으로 1번 자리 그대로, BE-03·Resilience4j 이하 항목의 상대 순서만 밀렸습니다.
- 2026-07-11: §2-2-4 추가. 남은 캐싱 후보 재조사 결과 `exercise_references`가 유일하게 남은 대상으로 확인(그 외 `findAll` 계열 카탈로그 조회·enum 등은 후보가 아님) — 착수+완료. `exercises`와 달리 조회(`findByExerciseId`)가 쓰기 경로에서 재사용되지 않아 detached 엔티티 문제 자체가 없어 리포지토리 메서드에 바로 `@Cacheable` 적용. 실측 중 AI 서버의 실제 좌표 추출이 미구현 스텁임을 확인(기존 문제) — 정상 파이프라인 대신 ai-server 컨테이너의 컴파일된 proto stub으로 Spring gRPC 콜백을 직접 호출해 우회 검증. MISS→HIT→(재등록 evict)→재-MISS 사이클을 `cache.gets`로 확인. 커밋 `5754fc3`. 10개 테이블 인벤토리 기준 캐싱 후보 소진 — §1 표·§3 우선순위 갱신.
- 2026-07-11: 인덱스 누락(캘린더/주간활동) 별도 착수·완료(`docs/decisions/report-read-path.md` §4 문제④) — `exercise_sessions`에 `(member_id, start_time)` 복합 인덱스 추가, EXPLAIN ANALYZE로 1675행 Filter→143행 Index range scan 실측(커밋 `dbb0fec`). 부수 발견으로 `calculateConsecutiveDays`의 `java.sql.Date`→`LocalDate` 컨버터 누락 500 에러도 재현·수정(커밋 `eed807e`).
- 2026-07-11: §2-3 Resilience4j 서킷브레이커 **구현+실측 완료**. §2-3-3 추가 — `ExerciseAnalysisService`의 Spring→AI outbound 호출 3개가 `@Async`+`StreamObserver` 비동기 콜백 구조라 어노테이션 기반(`@CircuitBreaker`)이 실제 성공/실패를 못 잡는다는 걸 확인하고, `CircuitBreakerRegistry`를 수동 연동(`tryAcquirePermission()` 게이트 + 콜백 안에서 `onSuccess`/`onError` 기록)하는 방식으로 구현. Docker에서 `docker stop shadowfit-ai`로 AI 장애를 실제로 유발해 CLOSED→OPEN(`notPermittedCalls`로 fail-fast 확인)→10초 후 자동 HALF_OPEN→CLOSED 전체 생명주기를 실측 검증. 커밋 `215d49a`. §1 표·§3 우선순위 갱신.
- 2026-07-11: 사용자가 "이거 스프링만 하면 되는가, 쉽게 끝날 일인가"라고 재검토 요청 — 셀프 리뷰 결과 gRPC 호출에 데드라인이 없어서 AI가 죽는 게 아니라 그냥 응답 없이 멈추는(hang) 상황은 서킷브레이커가 전혀 잡지 못한다는 것을 찾아 공유(§2-3-3에 먼저 기록). 사용자가 "hang 대응(타임아웃) 먼저"로 우선순위 지정 후 착수 — `getAuthenticatedStub()`에 `withDeadlineAfter(5s)` 추가로 데드라인 초과 시 자동 `onError(DEADLINE_EXCEEDED)` 발생하도록 해서 기존 기록 로직 재사용. Docker에서 `docker pause`(TCP 유지, 응답만 없음 — `docker stop`과 다른 진짜 hang)로 재현·검증, hang 누적 시 OPEN 트립·복구까지 확인. 커밋 `0c47598`. §2-3-3 "갭" 서술을 "해결"로 갱신 — AI→Spring 반대 방향 무방비, 스킵된 세션 후속처리 없음, 설정값 미실측 등 남은 문제는 그대로 적어 두었습니다.
- 2026-07-11: 사용자가 "남은 갭도 마저 정리해달라"고 요청 — §2-3-4 추가로 나머지 문제 3개 정리. (1) **해결**: 스킵/실패한 세션을 `markAsFailedIfStillInProgress`로 즉시 `FAILED` 전환하도록 추가, Docker 실측(`docker pause`)으로 OPEN-스킵 경로(gap 0초)와 데드라인 경로(gap 5초) 둘 다 확인, 커밋 `50bcf82`. (2) **이번 범위에서 제외하기로 확정**: AI→Spring 반대 방향은 AI(Python) 코드 수정이 필요해 [[feedback_minimize_python_changes]] 방침상 이번에는 하지 않기로 결정. (3) **미실측으로 명시**: 서킷브레이커 설정값은 업계 통상값에 가까운 보수적 기본값이지 이 프로젝트 트래픽으로 튜닝한 게 아님 — [[project_loadtest_env_constraint]] 때문에 튜닝 실측 자체가 이 환경에서 의미가 약하다는 점도 근거로 남겼습니다.
- 2026-07-11: §2-5 connection 설정 문서화 완료. `application.properties`에 `spring.datasource.hikari.maximum-pool-size=10`을 실측 근거 주석과 함께 명시 — 코드/동작 변경 없음(HikariCP 자체 기본값도 10), "기본값에 우연히 의존"에서 "실측 후 의도적으로 10 유지"로 의도만 드러냈습니다. Docker 재기동 후 `/actuator/metrics/hikaricp.connections.max=10.0`으로 반영 확인. 커밋 `d07d25a`. §1 표·§3 우선순위 갱신.
- 2026-08-26: **§2-7("thread 수치 + netty(WebFlux) — 🔶 의존성만 존재, 미사용")의 내용이 이제 맞지 않습니다.** `build.gradle` 전수 확인 결과 `webflux`·`reactor`·`WebClient` 문자열이 의존성 목록·소스코드(`backend/src/main/java`) 어디에도 없습니다. "의존성만 존재"는 현재 사실과 다릅니다(과거 한때 있다가 정리됐거나 서술이 부정확했던 것으로 보이나 원인은 미확인). 🟢 **2026-09-10 원인 확인 — 커밋 `8baf8976`(2026-08-22, #286 → PR #294)이 제거한 것입니다. §2-7·§2-3 본문도 같은 날 정정.** **WebFlux 서버 전면 전환 비추천 판정 자체는 그대로 유효**(JPA/JdbcTemplate 블로킹 스택은 그대로).
  - 새 후보 하나 발견: `report-generation-llm.md` §7이 LLM 연동 시 "발행기 20건 순차 호출, 건당 5~15초 → 최대 300초가 락 리스(60초) 초과 → 중복 발행기 회수 → 중복 LLM 비용" 문제를 이미 적어 뒀는데, 이건 **서버가 요청을 받는 쪽이 아니라 백그라운드 발행기가 외부 LLM API를 호출하는 쪽**이라 "블로킹 스택 위에 리액티브 서버는 안티패턴"이라는 기존 판단 근거가 적용되지 않습니다. `WebClient`(WebFlux 서버 도입 없이 HTTP 클라이언트로만 추가)로 20건을 논블로킹 동시 호출하면 락 리스 초과 문제를 구조적으로 줄일 수 있다는 것을 코드·문서 근거로 확인했습니다. 단 **LLM 연동 자체가 아직 미착수**(`report-generation-llm.md` §12)라 지금 착수 대상은 아니고, 착수 시점의 도구 후보로만 남겼습니다. 상세는 `report-generation-llm.md` 결정 로그에 병기.
  - 새로 판단한 것은 아니고 코드·타 문서 확인만 했습니다([[feedback_user_decides_not_claude]] — 착수 여부·순서는 사용자 확인 대기).
- 2026-08-26: **§2-4 tcpdump — §7.7 재현 완료.** 이 문서 §2-4가 미리 적어둔 계획(§7.7에 TCP 레벨 증거
  추가) 그대로 실행. 동시 세션이 `shadowfit-backend`를 쓰고 있을 수 있어([[project_concurrent_sessions]])
  별도 compose 프로젝트(`tcpdump-repro`)로 격리 재현, 종료 후 컨테이너·볼륨 전부 제거해 기존 스택은
  손대지 않았습니다. ghz `-c 50 -z 6s`로 §7.7과 같은 메커니즘(측정 종료 시 in-flight 강제 종료)을 재현하고
  `netshoot` tcpdump를 backend 컨테이너 네트워크 네임스페이스에 붙여 캡처 — **클라이언트(ghz)가 먼저
  FIN을 보내고 서버는 FIN/RST를 먼저 보내지 않는다**는 것을 확인해 §7.7의 "서버 결함 아님" 결론에
  패킷 레벨 증거를 더했습니다. 상세·한계(로컬 단일 서버라 절대 수치 인용 금지 등)는
  `loadtest/results/tcpdump-repro-2026-08-26/README.md`. §1 표 갱신.
  - **파생 발견(별도 트랙, 이 측정의 목적과 무관)**: 재현 도중 코드 확인 결과
    `ExerciseGrpcService.SavePoseDataBatch`가 `abortIfClientGaveUp`(`CallCancellation.isAbandoned()`,
    #206-B)로 **호출 시작 시점의 취소만** 확인하고, 배치 INSERT 처리 도중(mid-flight)의 클라이언트
    연결 종료는 확인하지 않습니다. `isCancelled`·`setOnCancelHandler` 등 mid-flight 취소 감지 코드가
    `ExerciseGrpcService.java` 어디에도 없습니다(전수 grep). 클라이언트가 배치 처리 도중 연결을 끊어도
    서버는 끝까지 쓰고 응답만 보내지 못합니다. 새 결정도 착수 대상도 아니고 관찰만 기록합니다.
  - **2026-08-26 후속**: 이 관찰이 새 발견이 아니라 [이슈 #206](https://github.com/Shadowfit/init/issues/206)(CLOSED)의
    B-2(멱등키·배치 트랜잭션 경계와 얽혀 명시적으로 미결로 남겨진 항목)와 같은 것임을 확인 —
    B-1(시작 전 취소 확인)은 이미 구현 완료, B-2(진행 중 취소)만 미결. 분석 문서:
    [`pose-batch-midflight-cancellation.md`](./pose-batch-midflight-cancellation.md) — 결론은
    "batchUpdate 원자성과 취소 세분화가 상충, 지금은 손대지 않는 쪽 추천"(결정 아님, 사용자 확인 대기).
