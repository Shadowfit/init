# Spring Boot 3.5.16 → 4.2.1 이전

작성일: 2026-12-24
상태: **1·2단계 적용** — 2026-12-24 사용자가 이전을 정했고, 같은 날 Boot 4.2.1 로 옮겼습니다. §0~§8 은 옮기기 전 조사 기록이고, 옮기며 확인한 것과 달라진 점은 §9 입니다. 2단계(Jackson 3)는 2026-12-25 에 옮겼고 §10 에 적었습니다.
기준: `origin/main` `ed1b6f71`, JDK 21, Gradle 8.14.9(`backend/gradlew`), 로컬 PC
연관: [`major-version-upgrade-policy.md`](./major-version-upgrade-policy.md)(«4.x 로 올리지 않는다» 를 전제로 쓴 문서, 이전 비용은 범위 밖으로 남겨 둠) ·
[`automation-and-data-pipeline-candidates.md`](./automation-and-data-pipeline-candidates.md) §1-E(보안 경고)

---

## 0. 결론

1. **옮길 수 있습니다.** 막는 의존성은 없습니다. 4.2.1 로 올려 전체 시험 1,494건을 돌린 결과 실패 4건, 건너뜀 6건이었고, 4건은 원인을 찾아 고친 뒤 해당 시험만 다시 돌려 통과했습니다.
2. **가장 큰 위험으로 본 gRPC 는 막는 요인이 아니었습니다.** `net.devh` 를 그대로 둬도 돌고, 공식 Spring gRPC 로 바꿔도 돌았습니다. 다만 `net.devh` 는 관리가 멈춘 것으로 보여 바꾸는 쪽을 권합니다.
3. **권고: 지금 옮기는 쪽을 권합니다. 서버를 다시 켜기 전에 하는 편이 가장 쌉니다.** 보안 경고 때문에 급한 것은 아닙니다(§6).
   «Claude 선택(사용자 미확정)»: 목표 버전 **4.2.1**, Jackson 2 호환 모듈을 거치는 **두 단계** 이전.

## 1. 왜 지금 다시 보나 — 지원 기간

[Spring 공식 API](https://api.spring.io/projects/spring-boot/generations)(2026-12-24 조회):

| 버전 | 무료 지원 종료 | 최신 공개 버전 |
|---|---|---|
| 3.5.x (지금) | **2026-06-30 — 이미 끝남** | 3.5.16 (유료 고객용은 3.5.19) |
| 4.0.x | 2026-12-31 | 4.0.11 |
| 4.1.x | 2027-07-31 | 4.1.4 |
| **4.2.x** | **2027-12-31** | 4.2.1 |

3.5 에 고친 공개 버전이 없는 것은 일시적인 지연이 아니라 무료 지원이 끝났기 때문입니다. 앞으로 나올 경고도 3.5 의 공개 버전으로는 고쳐지지 않는다고 봐야 합니다.
GitHub 권고 기준으로 CVE-2026-59414 는 Boot 4.0.10·4.1.3 과 Security 7.0.7·7.1.1, CVE-2026-59313 은 Framework 7.0.9 에서 고쳐졌습니다. 4.2.1 이 쓰는 Framework 7.1.1·Security 7.2.1 은 두 권고의 취약 범위 밖입니다.

4.0 은 일주일 뒤 지원이 끝나 고르지 않았습니다. 4.1 과 4.2 중에서는 지원이 5개월 긴 4.2 를 골랐습니다 — «Claude 선택(사용자 미확정)».

## 2. 의존성별 Boot 4 지원

버전은 Maven Central 의 `maven-metadata.xml` 과 POM 에서 확인했습니다. «시험» 은 4.2.1 에서 직접 돌려 본 결과입니다.

| 의존성 (지금) | Boot 4 에서 | 근거 | 시험 |
|---|---|---|---|
| `net.devh` gRPC 3.1.0 | 새 버전 없음. 공식 대안은 `spring-boot-starter-grpc-server`·`-client` (Boot 4.1 부터 Boot 에 포함, Spring gRPC 1.1.2) | 마지막 배포 2024-04, 마지막 커밋 2024-10. [README](https://github.com/grpc-ecosystem/grpc-spring) 는 Boot 3.2.4 로 빌드했다고 적음 | 둘 다 통과(§4) |
| springdoc 2.10.2 | **3.3.1** | 부모 POM 이 Boot 4.2.0 | 통과. 스냅숏이 달라짐(§3-3) |
| resilience4j `-spring-boot3` 2.4.0 | **`-spring-boot4` 2.4.0** (이름만 교체) | POM 이 Boot 4.0.0·Spring 7.0.2 | 통과. 헬스에 서킷 상태가 나옴 |
| ShedLock 7.12.0 | 그대로 | [호환 표](https://github.com/lukas-krecan/ShedLock): 7.x = Spring 7.0·6.2, Boot 4.x·3.5 | 통과 |
| QueryDSL 5.1.0 | 그대로 | Boot 4.2.1 BOM 도 5.1.0 을 관리. 원본은 2024-01 이후 배포 없음 | Hibernate 7.4 에서 통과 |
| Jackson 2.23.0 | 기본이 Jackson 3 (3.1.9). `spring-boot-jackson2` 로 2 를 계속 쓸 수 있으나 **앞으로 없어질 모듈** | [이전 안내](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide) | 호환 모듈로 통과. Jackson 3 전환은 안 해 봄 |
| modelmapper 3.2.8 | 그대로(Spring 에 의존하지 않음) | 쓰는 곳은 빈 등록 한 곳(`ModelMapperConfig`)뿐, 주입받는 코드 없음 | 통과. **지워도 되는 후보** |
| jjwt 0.13.0 | 그대로 | `jjwt-jackson` 은 Jackson 2 를 직접 씀 | 통과 |
| Flyway | 12.11.0. `flyway-core` 대신 `spring-boot-starter-flyway` | Boot 4.2.1 BOM | 빈 MySQL 8.4.13 에 48개 전부 적용 |
| Testcontainers | 2.0.5. 모듈 이름이 `testcontainers-mysql`·`testcontainers-junit-jupiter` 로 바뀜 | Boot 4.2.1 BOM, Maven Central | 통과 |
| Tomcat · Hibernate | 11.0.30 · 7.4.18 (지금은 10.1.62 · 6.6) | Boot 4.2.1 BOM | 통과 |
| Gradle | 8.14 이상 또는 9.x | [시스템 요구 사항](https://docs.spring.io/spring-boot/system-requirements.html) | 8.14.9 로 통과. 루트 래퍼는 이미 9.0.0 |
| AWS SDK · Caffeine · dotenv | 그대로 | Spring 에 의존하지 않음 | 컴파일·시험 통과 |

## 3. 무엇이 깨지나

### 3-1. 컴파일

| 단계 | 오류 | 원인 |
|---|---|---|
| 본 코드, 버전만 올림 | **97개**, 파일 25개 | **전부 Jackson 2 패키지가 사라진 것** |
| 본 코드, `spring-boot-jackson2` 추가 | **0개** | — |
| 시험 코드 | 파일 48개 | 아래 표 |

| 시험 코드에서 깨진 것 | 규모 | 고치는 법 |
|---|---|---|
| `AutoConfigureMockMvc` 패키지 이동 | 46개 파일 | import 일괄 치환 + `spring-boot-starter-webmvc-test` |
| 자동 설정 클래스 패키지 이동(웹·JDBC·Flyway·HTTP 변환기) | 7곳(파일 2개) | import 치환 |
| 파일 업로드 요청 빌더가 `MockHttpServletRequestBuilder` 의 하위 형이 아니게 됨 | 7곳(파일 2개) | 도우미 메서드 `auth` 의 매개변수를 제네릭으로 |

### 3-2. 기동

- 처음에는 700건이 실패했습니다. 뿌리는 하나였습니다. `RestClient.Builder` 빈이 `spring-boot-starter-restclient` 로 갈라져 나가 컨텍스트가 뜨지 않았습니다. 이 스타터를 더하자 4건으로 줄었습니다.

### 3-3. 동작 — 시험이 잡은 4건

| 증상 | 원인 | 고친 곳 |
|---|---|---|
| `ClassCastException` 2건 | **Hibernate 7 의 네이티브 쿼리가 `Timestamp` 대신 `LocalDateTime` 을 돌려줌** | 본 코드 `AttendanceService` 한 줄. 기본값이 아닌 `batch` 전략에서만 도는 길 |
| 시각 비교 1건 | 같은 원인 | 시험 코드 한 줄 |
| OpenAPI 스냅숏 1건 | springdoc 3 이 `isToday` 필드를 하나 더 내보내고, SSE `timeout` 의 null 표기를 뺌 | 스냅숏 재생성. `tools/api-types` 도 다시 만들어야 하며, 새 `isToday` 가 필수로 잡혀 앱 형식에 영향이 있는지 봐야 함 |

첫 줄은 **컴파일로는 안 보이고 실제 MySQL 시험만 잡은 결함**입니다. 네이티브 쿼리 결과를 직접 형 변환하는 코드를 새로 볼 때 이 점을 확인해야 합니다.

### 3-4. 고친 양

시도에 든 변경은 62개 파일, +122 / −94 줄입니다. 시험 코드가 53개 파일이고, 본 코드와 설정은 7개 파일 +26 / −16 줄입니다. 나머지는 `build.gradle` 과 `api/openapi.json` 입니다.

## 4. gRPC — 두 길을 다 돌려 봤습니다

| | `net.devh` 유지 | 공식 Spring gRPC |
|---|---|---|
| 컨텍스트 기동, 전역 인터셉터, 실제 포트로 호출(데드라인) 시험 | 5건 통과 | 통과(전체 시험에 포함) |
| 코드 변경 | 없음 | 본 코드 3개 파일, 시험 3개 파일 |
| 남는 문제 | Boot 4·Security 7 에 없는 클래스를 13개 참조(지표·헬스·접근 제어 자동 설정). 지금 쓰는 길에서는 안 닿았지만 다음 버전에서 깨져도 고쳐 줄 곳이 없음 | 설정 키 이름이 바뀜 |

우리 쪽 범위가 작은 이유는 AI 서버로 가는 호출이 이미 `AiChannelPool` 에서 직접 만든 채널이라 `@GrpcClient` 를 쓰지 않기 때문입니다.

바꿀 것(시험에서 쓴 대응):

| 지금 | Spring gRPC |
|---|---|
| `net.devh…GrpcService` | `org.springframework.grpc.server.service.GrpcService` (`interceptors` 그대로) |
| `@GrpcGlobalServerInterceptor` · `@GrpcGlobalClientInterceptor` | `@GlobalServerInterceptor` · `@GlobalClientInterceptor` |
| `GrpcServerConfigurer.accept` | `ServerBuilderCustomizer<NettyServerBuilder>.customize` |
| `grpc.server.port` · `grpc.server.reflection-enabled` | `spring.grpc.server.port` · `spring.grpc.server.reflection.enabled` |
| `grpc.client.fastapi-client.address` | 그대로 둬도 됨(우리 코드가 직접 읽는 키) |

- **조용히 틀리기 쉬운 곳:** 포트 키를 안 바꾸면 기본값 **9090** 으로 뜨는데, 우리 관리 포트와 같은 번호입니다. 운영의 리플렉션 끄기도 새 키로 안 옮기면 **다시 켜집니다**(`grpc-services` 가 있으면 기본이 켜짐).
- `net.devh` 가 내던 `grpc_server_*` 지표는 사라집니다. `monitoring/`·`infra/` 에서 쓰는 곳은 찾지 못했습니다.
- `grpc-java.version`·`protobuf-java.version` 속성을 우리 값(1.86.0·4.37.1)으로 맞췄습니다. Boot 가 관리하는 값(1.84.1·4.36.2)이 더 낮아 섞일 수 있어서입니다 — «Claude 선택(사용자 미확정)».

## 5. 옮긴다면 — 순서

1. **1단계, PR 하나: Boot 4.2 로 올리기.** §2~§4 의 변경 전부와 `spring-boot-jackson2` 를 함께 넣습니다. 컴파일이 되려면 한꺼번에 들어가야 해서 더 쪼개기 어렵습니다. 같은 PR 에서:
   - `spring.jackson.*` → `spring.jackson2.*`, `spring.http.converters.preferred-json-mapper: jackson2`.
   - Boot 3.5 용 고정값(`tomcat.version`, `jackson-bom.version`)을 지웁니다. `buildscript` 의 플러그인용 고정은 아직 필요한지 확인합니다.
   - `.github/dependabot.yml` 의 메이저 무시 3건(springdoc·gradle-wrapper·Boot)을 지웁니다.
   - `docs/01-project-overview.md`·`docs/04-spring-boot-setup.md`·`docs/arc42.md` 의 «4.x 로 올리지 않기로 결정» 을 고칩니다.
2. **배포 전 확인.** 운영 백업 사본에 새 이미지를 붙여 봅니다(§7 첫 줄). DB 스키마 변경이 없는 PR 로 유지하면 이미지만 되돌릴 수 있습니다.
3. **2단계, 따로: Jackson 3 전환.** 본 코드 25개, 시험 34개 파일입니다. 패키지 이름만이 아니라 기본 동작도 달라, 앱이 받는 JSON 을 비교하며 해야 합니다. 호환 모듈이 언제 빠지는지는 공지되지 않았습니다.

## 6. 지금 옮길지

**옮기는 쪽을 권합니다. 다만 며칠 늦어도 되는 일입니다.**

| 지금 하는 쪽 | 미루는 쪽 |
|---|---|
| 3.5 무료 지원이 이미 끝나, 다음 경고가 우리 코드에 해당하면 그때 급하게 메이저를 올려야 함 | 지금 열려 있는 심각 경고 2건은 코드 검색상 해당 기능을 쓰지 않아 급하지 않음 |
| 서버가 꺼져 있고 실사용자가 없어, 틀려도 피해가 없음 | 4.2 는 2026-11 에 나온 새 계열이라 초기 결함을 만날 수 있음 |
| 변경이 작고 시험이 받쳐 줌(본 코드·설정 7개 파일) | 사용자에게 보이는 기능은 늘지 않음 |

미루기로 한다면, 다시 볼 조건은 **새 Spring 경고가 우리가 쓰는 기능에 해당할 때** 또는 **실사용자를 받기 전** 으로 두기를 권합니다 — «Claude 선택(사용자 미확정)».

## 7. 확인하지 않은 것

- **기존 데이터가 든 DB.** 빈 MySQL 8.4.13 에 처음부터 적용하는 것만 봤습니다. Flyway 11 이 남긴 이력 위에서 12 가 검증을 통과하는지는 안 봤습니다.
- **AI 서버와의 실제 연동.** gRPC 서버는 시험 클라이언트로만 불렀고, Python AI 서버와 앱은 붙이지 않았습니다.
- **성능과 메모리.** 기동 시간(이번 58.6초, 마이그레이션 31.8초 포함)도 3.5 와 같은 조건으로 비교하지 않았습니다.
- **지표 이름 전체.** 로컬 3.5 컨테이너가 6주 전 코드라 깨끗한 비교가 아닙니다. 1단계에서 대시보드·알람이 쓰는 이름을 확인해야 합니다.
- **전체 시험을 마지막 상태로 한 번에 다시 돌리지 않았습니다.** 4건을 고친 뒤에는 관련 시험 클래스 4개(10건)만 다시 돌렸습니다. 건너뛴 6건은 평소에도 꺼 두는 측정용입니다.
- **Docker 이미지 빌드와 CI.** 로컬 `bootJar` 와 기동까지만 확인했습니다.
- 기동 때 Spring gRPC 의 보안 인터셉터에 대한 `Failed to introspect meta-annotation` 경고가 2줄 나왔습니다. 동작에는 영향이 없었지만 원인은 보지 않았습니다.

## 8. 재현

`backend/build.gradle` 에서 §2 의 이름과 버전을 바꾸고 §3·§4 의 치환을 한 뒤:

```bash
cd backend
./gradlew compileTestJava
./gradlew test
```

네이티브 쿼리 결함은 Testcontainers 시험(`AttendanceMeasuredMySqlTest`, `AttendanceStreakBatchRaceTest`)이 잡으므로 Docker 가 켜져 있어야 합니다.

## 9. 1단계를 옮기며 확인한 것 (2026-12-24)

기준: `origin/main` `768e7f05` 위에 이 변경을 얹은 상태. 로컬 PC, 다른 작업이 함께 돌아 CPU 가 가득 찬 상태라 **시간 값은 비교에 쓰지 않습니다.**

### 9-1. 조사 때와 달라진 점

- **`grpc-netty` 를 뺐습니다.** Spring gRPC 스타터가 끌어오는데, 우리는 이미 `grpc-netty-shaded` 를 씁니다. 둘 다 두면 Netty 가 두 벌 실립니다.
- **`isToday` 는 새로 내보내지 않습니다.** `DailyLogSummaryDto` 에 JSON 이름 `today` 를 적어, 앱이 받는 형식은 그대로입니다. API 스냅숏에서 달라진 것은 SSE `timeout` 의 null 표기 하나입니다.
- **빌드 도구용 버전 고정(`buildscript`)을 지웠습니다.** Boot 4.2.1 플러그인은 Jackson 3.1.9·httpclient5 5.6.5 를 가져와, 고정해 두면 오히려 내려갑니다.
- 시험에서 gRPC 서버를 끄던 `grpc.server.port=-1` 은 `spring.grpc.server.enabled=false` 로 바꿨습니다.

### 9-2. 시험

전체 1,499건 중 첫 실행에서 1,478건 통과, 15건 실패, 6건 건너뜀(평소에도 꺼 두는 측정용)이었습니다. 실패한 15건은 따로 다시 돌려 모두 통과했습니다.

- 14건은 도중에 로컬 Docker 엔진이 재시작돼 시험용 MySQL 연결이 끊긴 것입니다.
- 1건(`TrainerStreamShutdownTest`)은 종료에 7.06초가 걸려 상한 5초를 넘었습니다. 다시 돌리니 3.5 와 4.2 모두 통과해 PC 부하 탓으로 봤지만, 원인을 따로 재지는 않았습니다.

### 9-3. 기존 데이터가 든 DB

로컬 개발 DB(MySQL 8.0, V35 까지 적용, 회원 374명·세션 9,446건)의 사본을 MySQL 8.4 에 넣고, 4.2 는 운영과 같은 Dockerfile 로 만든 이미지를 `prod` 프로파일로 띄웠습니다.

| 경우 | 결과 |
|---|---|
| Flyway 11(3.5)이 V49 까지 올린 DB 에 4.2 | 이력 49개 검증 통과, 정상 기동 |
| V35 에 멈춘 DB 에 4.2 를 바로 | 남은 14개 적용, 정상 기동 |
| 4.2 가 쓰던 DB 에 다시 3.5 | 이력 49개 검증 통과, 정상 기동(되돌리기 가능) |

같은 요청 62개(회원·관리자 GET, 오류 요청)를 3.5 와 4.2 에 보내 상태 코드·형식·본문을 비교했습니다. 이전 때문에 달라진 응답은 없었습니다. 다르게 나온 것은 입력 오류 문구의 나열 순서(실행마다 바뀜)와, 주간 리포트가 처음 만들어질 때와 두 번째 볼 때의 상태 차이뿐입니다.

Python 클라이언트로 부른 gRPC 9건(호출 3종 × 토큰 없음·틀림·맞음)도 응답 코드와 문구가 같았습니다.

### 9-4. 달라진 지표·헬스

- 사라진 지표: `grpc_server_processing_duration_seconds` 등 `net.devh` 가 내던 것과 `*_active_seconds`(HTTP·보안·스케줄). `monitoring/`·`infra/` 에서 쓰는 곳은 없습니다.
- 헬스에서 `grpcChannel` 이 빠지고 `livenessState`·`readinessState` 가 기본으로 들어옵니다.
- 새로 나오는 기동 경고: `List` 에 붙인 `@Valid` 와 Flyway `initSql` 이 앞으로 없어진다는 안내, §7 의 Spring gRPC 경고 2줄. 지금 동작에는 영향이 없었습니다. MySQL 8.4 가 시험되지 않은 버전이라는 Flyway 경고는 사라졌습니다.

### 9-5. 아직 확인하지 않은 것

- 실제 운영 DB 백업과 운영 서버에서의 기동. 서버를 켤 때 백업 사본으로 먼저 봅니다.
- 실제 AI 서버와의 운동 세션 전체 흐름, 앱 실기기.
- 성능. 메모리는 3.5·4.2 모두 540~560MiB이었지만 부하를 준 값이 아닙니다.

## 10. 2단계: Jackson 3 전환 (2026-12-25)

`spring-boot-jackson2` 와 `preferred-json-mapper: jackson2` 를 뺐습니다. 우리 코드는 `tools.jackson` 만 씁니다. 애너테이션 패키지(`com.fasterxml.jackson.annotation`)는 Jackson 3 도 같은 것을 써서 그대로입니다.

### 10-1. 정한 것

- **매퍼는 Jackson 2 기본값을 유지합니다**(`JsonMapper.builderWithJackson2Defaults()`) — «Claude 선택(사용자 미확정)». Jackson 3 의 새 기본값은 필드 순서, 모르는 필드 처리, 날짜 표기 등이 달라 앱이 받는 JSON 까지 바뀝니다. 새 기본값으로 옮길지는 따로 정하면 됩니다.
- **`spring.jackson2.*` 설정은 옮기지 않고 지웠습니다.** `JacksonConfig` 가 매퍼 빈을 직접 만들어 원래도 적용되지 않던 값입니다.

### 10-2. 이름만 바꾸면 안 됐던 곳

Jackson 3 의 `asString()`·`asDouble()`·`asInt()` 는 값이 안 맞으면 예외를 던집니다(2 는 빈 글자·0). 이벤트 payload 와 기준 좌표를 읽는 곳(`AdminInsightService`, `AdminModerationService`, `GroupWithdrawalService`, `ReferenceDepth`)에는 기본값을 줘 예전처럼 넘어가게 했습니다.

### 10-3. 확인한 것

- 예전 매퍼(Jackson 2)와 새 매퍼로 DTO·모델 객체 404개를 직렬화해 비교했고, 다른 것은 0개였습니다. 같은 객체의 JSON 을 정상·필드 누락·모르는 필드·null·타입 불일치·깨진 JSON 등으로 바꿔 읽은 결과도 모두 같았습니다. 비교 코드는 일회용이라 저장소에 넣지 않았습니다.
- `api/openapi.json` 은 바뀌지 않았습니다.
- 매퍼 동작은 `JacksonConfigTest` 가 고정합니다.

### 10-4. 남은 것

- Jackson 2 는 클래스패스에서 사라지지 않습니다. `jjwt-jackson` 이 JWT 를 읽고 쓸 때 안에서 씁니다. Jackson 2 의 보안 경고는 계속 봐야 합니다.
- 운영 서버와 앱 실기기에서는 확인하지 않았습니다.
