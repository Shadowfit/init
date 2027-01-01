# 테스트 가이드

테스트를 실행하고 추가하는 방법, PR에서 자동으로 도는 검사를 정리했습니다.

## 1. 실행

| 영역 | 명령 | 테스트 수 |
|---|---|---:|
| 백엔드 | `cd backend && ./gradlew test` | 1,413개 |
| AI 서버 | `cd ai-server && python -m pytest tests` | 440개 |
| 앱 화면 | `cd frontend && npm test` | 155개 |

테스트 수는 2026년 12월 23일 CI 결과입니다. Windows에서는 `./gradlew` 대신 `gradlew.bat`을 씁니다.

백엔드 테스트는 Docker 없이도 실행됩니다. Docker가 켜져 있으면 실제 MySQL이 필요한 테스트까지 함께 실행하고, 꺼져 있으면 해당 테스트만 건너뜁니다.

특정 테스트만 실행할 수도 있습니다.

```bash
./gradlew test --tests "ExerciseSessionFlowIntegrationTest"
```

AI 서버 테스트에는 개발용 패키지가 필요합니다.

```bash
cd ai-server
pip install -r requirements-dev.txt
```

카메라 코드의 규칙(프레임 거르기, 시각 늘리기, GPU 에서 CPU 로 바꾸기, 같은 오류 한 번만 보내기)은 Expo 없이 시험합니다. 두 언어가 `frontend/modules/pose-camera/tests/fixtures/frame-rules.json` 의 같은 기대값을 읽으므로, 규칙을 바꾸면 이 파일과 `PoseFrameRules.kt`·`PoseFrameRules.swift` 를 함께 고칩니다. Swift 시험에는 Swift 도구가 필요합니다. 방향 돌리기와 카메라·모델 동작은 기기가 있어야 해서 여기에 없습니다.

```bash
./backend/gradlew -p frontend/modules/pose-camera/tests/kotlin test
```

```bash
swift test --package-path frontend/modules/pose-camera
```

## 2. 백엔드 테스트 환경

### 2.1 두 가지 DB

| | 기본 | `race` 프로파일 |
|---|---|---|
| DB | H2 (메모리, MySQL 호환 모드) | MySQL 8.4.13 (Testcontainers) |
| 테이블 생성 | JPA 엔티티로 생성 | Flyway로 처음부터 생성 |
| 용도 | 대부분의 테스트 | 동시성, 잠금, 파티션, MySQL 전용 문법 |
| 데이터 정리 | `@Transactional` 롤백 | `@AfterEach`에서 삭제 |

H2는 빠르지만 MySQL과 동작이 다른 부분이 있습니다. 엔티티와 마이그레이션이 서로 다른 것도 찾지 못합니다. 이런 문제는 `race` 프로파일로 확인합니다.

테스트 설정은 `src/test/resources/application.yml`과 `application-race.yml`에 있습니다. 기본 테스트에서는 gRPC 연결을 끕니다.

H2는 스프링 컨텍스트마다 따로 만들어집니다. 설정(`properties`, `@MockitoBean` 등)이 같은 테스트 클래스는 컨텍스트와 DB를 함께 쓰므로, 롤백되지 않는 데이터는 `@AfterEach`에서 지웁니다.

### 2.4 실제 MySQL로 테스트하기

`MySqlContainerSupport`를 상속하고 `@ActiveProfiles("race")`를 붙입니다. 컨테이너를 띄우는 시간이 들기 때문에 H2로 확인할 수 없는 경우에만 사용합니다.

| 테스트 | 확인하는 것 |
|---|---|
| `FlywayMigrationValidationTest` | 마이그레이션과 엔티티가 일치하는지 |
| `SessionStartSnapshotRaceTest` | 운동 시작을 동시에 요청해도 세션이 하나만 생기는지 |
| `SessionStartDeadlockRaceTest` | 여러 회원이 함께 운동을 시작해도 교착 없이 모두 성공하는지 |
| `SessionRestartRaceTest` | 직전 세션이 실패 처리되는 순간에 다시 시작해도 500 없이 새 세션이 생기는지 |
| `PoseDataResendDeadlockRaceTest` | 자세 데이터를 다시 보낼 때 데드락이 나지 않는지 |
| `SignupUsernameRaceTest` | 같은 닉네임으로 동시에 가입할 때의 처리 |
| `WeeklySummaryBLayerRaceTest` | H2에 없는 `JSON_TABLE` 쿼리 |
| `OutboxSkipLockedRaceTest` | 여러 발행기가 같은 이벤트를 중복으로 가져가지 않는지 |
| `ConcurrentEditLostUpdateRaceTest` | 종목·회원의 서로 다른 필드를 동시에 고쳐도 둘 다 남는지 |
| `WeekScenarioMySqlTest` | 가입부터 주말 결산까지 일주일 시나리오([37번 문서](./tasks/37-product-scenario-and-use-cases.md) §2-1). 시계를 옮겨 날짜를 넘긴다 |

Docker가 켜져 있어도 이 테스트를 빼려면 `-Dmysql.container=false`를 붙입니다.

## 3. 테스트 구성

| 종류 | 예 |
|---|---|
| 서비스 단위 테스트 | `SessionServiceTest`, `ExerciseAnalysisServiceTest` |
| 동시성 | `DailyLogServiceConcurrencyTest`, `race` 프로파일 테스트 |
| gRPC | `ExerciseGrpcServiceTest`, `GrpcCorrelationInterceptorTest` |
| 보안 | `JwtAuthFilterTest`, `AdminAuthorizationIntegrationTest` |
| 지표와 로그 | `SessionMetricsRecordingTest`, `CorrelationIdFilterTest` |
| 통합 | `ExerciseSessionFlowIntegrationTest`, `SocialJourneyIntegrationTest` |
| 의존 방향 | `ArchitectureTest`. 새 위반이 생기거나 목록에 있던 위반을 고치면 실패 |
| 외부 API(Gemini) | `WeeklyReportOutputValidatorTest`, `WeeklyReportLlmOutboxIntegrationTest` |

이름이 `ExplainCaptureTest`로 끝나는 것은 실행 계획을 기록하는 도구입니다. 평소에는 실행되지 않으며, 별도 DB가 필요합니다. `SessionMetricsExportNamesTest`가 실패하면 [Grafana 대시보드](../monitoring/README.md)의 지표 이름도 함께 바꿔야 합니다.

테스트를 늘리는 과정에서 실제 버그도 찾았습니다. `@Async` 메서드를 같은 클래스 안에서 호출해 비동기로 실행되지 않던 문제, `@OnDelete` 누락으로 엔티티와 DB가 달랐던 문제 등 5건입니다([구현 점검 기록](./tasks/27-implementation-gaps.md) §3).

## 4. 어떤 테스트를 쓸지

| 상황 | 테스트 |
|---|---|
| 서비스의 분기 | Mockito 단위 테스트 |
| HTTP 요청부터 DB 저장까지 | `@SpringBootTest` |
| 여러 기능이 이어지는 흐름 | 사용 흐름 통합 테스트([§5.4](#54-사용-흐름-통합-테스트)) |
| 잠금, 파티션, MySQL 전용 문법 | `race` 프로파일 |
| 앱 화면 이동 | Maestro([`frontend/.maestro`](../frontend/.maestro/README.md)) |

## 5. 작성 예시

### 5.1 단위 테스트

```java
class XxxServiceTest {
    @Mock private SomeRepository repo;
    private XxxService target;

    @BeforeEach
    void setUp() {
        MockitoAnnotations.openMocks(this);
        target = new XxxService(repo);
    }

    @Test
    @DisplayName("이미 끝난 세션은 다시 저장하지 않는다")
    void ignoresFinishedSession() {
        // given
        when(repo.findById(1L)).thenReturn(Optional.of(finishedSession()));
        // when
        target.complete(1L);
        // then
        verify(repo, never()).save(any());
    }
}
```

### 5.2 통합 테스트

```java
@SpringBootTest
class XxxIntegrationTest {
    @Autowired private XxxService service;
}
```

`src/test/resources/application.yml`은 자동으로 적용됩니다.

### 5.3 낙관적 락 충돌

`EntityManager.flush()`로 저장 시점을 앞당겨 충돌을 만듭니다. `SessionTimeoutSchedulerTest`를 참고합니다.

### 5.4 사용 흐름 통합 테스트

기능 하나의 예외 처리는 기능별 테스트에서 확인합니다. 사용 흐름 테스트에서는 앞 단계에서 만든 데이터를 다음 단계가 제대로 읽는지만 확인합니다. 예를 들어 `SocialJourneyIntegrationTest`는 모임 참여, 운동 완료, 자동 글, 리액션, 재촉, 알림까지 이어서 실행합니다.

| 원칙 | 이유 |
|---|---|
| 내부 서비스는 mock하지 않고, AI 서버와 Expo Push 같은 외부 서비스만 가짜로 대체 | 내부를 mock하면 기능 사이의 연결을 확인할 수 없음 |
| 하나의 흐름은 메서드 하나로 작성하고 `@Order`로 나누지 않음 | 앞 테스트가 남긴 데이터 때문에 실패했는지 구분하기 어려움 |
| HTTP 응답과 DB 결과만 확인 | 구현을 바꿔도 테스트를 고칠 필요가 없음 |
| 스케줄러는 끄고 `dispatchPending()`을 직접 호출 | `sleep`은 느리고 결과가 일정하지 않음 |
| 전용 H2 DB를 쓰고 `@AfterEach`에서 삭제 | 별도 트랜잭션에서 저장한 데이터는 롤백되지 않음 |

## 6. 자주 나는 오류

| 오류 | 해결 방법 |
|---|---|
| `Unable to determine Dialect without JDBC metadata` | `src/test/resources/application.yml`이 있는지 확인합니다 |
| `Failed to load ApplicationContext` | 새로 추가한 필수 환경 변수의 테스트용 값을 `application.yml`에 넣습니다 |
| gRPC 클라이언트 생성 실패 | 실제 연결 대신 `@MockBean`을 씁니다 |
| H2에서 `JSON_TABLE` 실패 | `race` 프로파일로 옮깁니다 |

## 7. CI/CD

PR을 올리면 변경한 영역의 검사만 실행합니다. `merge-gate`가 실행된 검사를 모두 기다렸다가 하나라도 실패하면 병합을 막습니다.

| 워크플로 | 확인하는 것 |
|---|---|
| `backend-test.yml` | 백엔드 테스트(H2, MySQL)와 커버리지 보고서 |
| `ai-server-test.yml` | AI 서버 테스트, 생성된 gRPC 코드가 `proto/`와 같은지 |
| `frontend-test.yml` | 앱 타입 검사, 테스트, lint |
| `app-e2e.yml` | Android 에뮬레이터에서 가입부터 운동 화면까지 이동 |
| `native-camera-test.yml` | 카메라 코드(Kotlin·Swift)의 규칙 시험과 Android·iOS 모듈 빌드. 네이티브 코드나 앱 의존성이 바뀔 때만 |
| `api-breaking-change.yml` | 예전 앱이 쓸 수 없게 되는 API 변경을 PR 댓글로 안내 |
| `migration-risk-check.yml` | 이미 적용한 마이그레이션 수정은 막고, 위험한 변경은 경고 |
| `backup-scripts-test.yml` | 백업 파일을 실제로 만들고 복구 |
| `prod-compose-check.yml` · `infra-validate.yml` | 운영 compose와 Terraform 설정 |
| `host-firewall-test.yml` | 백엔드 말고는 EC2 메타데이터(서버의 AWS 권한)에 닿지 못하는지 |
| `host-units-test.yml` | 서버의 정기 작업(백업, 지표, 보고)이 권한을 줄인 상태에서 실제로 도는지, 실패하면 알림을 보내는지 |
| `secret-scan.yml` · `codeql.yml` | 비밀번호·토큰 노출과 보안 취약점 |
| `docs-check.yml` · `shell-syntax-check.yml` | 문서 링크와 셸 스크립트 문법 |
| `backend-opt-in-weekly.yml` | 오래 걸려 평소에 건너뛰는 테스트를 매주 실행 |
| `session-sequences-daily.yml` | 세션 요청을 무작위로 섞은 순서를 매일 5,000개 실행. 실패하면 이슈를 엶 |

`main`에 병합하면 `cd-*.yml`이 이미지를 만들고 `deploy.yml`이 배포합니다([배포 가이드](./19-deployment.md)).

커버리지는 JaCoCo로 기록하지만, 기준에 미달해도 빌드를 막지는 않습니다.

## 8. 직접 확인하기 (스쿼트 한 번)

자동 테스트로는 카메라, 관절 추출, 서버 사이의 실제 통신을 확인할 수 없습니다. 이 부분은 스마트폰에서 직접 운동하며 확인합니다.

### 8.1 준비

```bash
docker compose up -d --build
docker compose ps
```

앱은 [개발용 앱](./20-eas-build-guide.md)을 스마트폰에 설치해 실행합니다.

### 8.2 확인할 내용

| 순서 | 동작 | 확인 |
|:---:|---|---|
| 1 | 로그인하고 스쿼트를 시작 | `POST /exercises/sessions`가 `202`와 `sessionId`, `sessionNonce`를 반환 |
| 2 | 스쿼트 5회 | 앱이 `POST /api/v1/pose/frames`로 관절 좌표를 전송하고 횟수가 올라감 |
| 3 | 1회를 마칠 때마다 | 백엔드 로그에 자세 데이터 저장 기록이 남음 |
| 4 | 종료 버튼 | `PATCH /sessions/{id}/end`가 `200`을 반환 |
| 5 | 잠시 후 리포트 열기 | 세션이 `COMPLETED`로 바뀌고 리포트가 표시됨 |

### 8.3 DB 확인

```sql
-- 세션 상태와 결과
SELECT id, status, total_reps, avg_sync_rate, start_time, end_time
FROM exercise_sessions ORDER BY id DESC LIMIT 1;

-- 저장된 자세 데이터
SELECT COUNT(*), MIN(timestamp_sec), MAX(timestamp_sec), MAX(rep_number)
FROM pose_data
WHERE session_id = (SELECT MAX(id) FROM exercise_sessions);
```

### 8.4 자동 테스트

`ExerciseSessionFlowIntegrationTest`가 백엔드의 같은 흐름을 자동으로 확인합니다. AI 서버의 호출은 테스트에서 직접 보냅니다. 배포할 때는 [`smoke_user_flow.py`](../infra/host/smoke/smoke_user_flow.py)가 운영 서버에서 가입부터 탈퇴까지 한 번 실행합니다.

### 8.5 실패 상황

- [ ] 기록이 있는 상태에서 앱을 강제로 종료하면 마지막 활동 10분 뒤 `COMPLETED`로 바뀝니다.
- [ ] 운동 중 AI 서버를 다시 시작하면 세션을 이어서 진행할 수 있습니다.
- [ ] 종료를 연달아 두 번 요청해도 한 번만 처리합니다.

타임아웃과 중복 요청 처리는 [세션 타임아웃 가이드](./15-session-timeout-guide.md)에 있습니다.

### 8.6 문제가 생기면

| 증상 | 확인할 것 |
|---|---|
| `pose_data`가 비어 있음 | 앱이 `/pose/frames`를 호출하는지, 응답이 401이나 404가 아닌지 |
| 세션이 계속 `IN_PROGRESS` | `docker compose logs shadowfit-ai`의 ERROR 로그 |
| gRPC `UNAUTHENTICATED` | 두 서버의 `INTERNAL_API_TOKEN`이 같은지 |
| 세션이 바로 `FAILED` | 백엔드 로그에서 AI 서버 연결 실패나 서킷 브레이커 동작 여부 |

## 관련 문서

- [세션 타임아웃](./15-session-timeout-guide.md)
- [에러 코드](./17-error-codes.md)
- [배포](./19-deployment.md)
