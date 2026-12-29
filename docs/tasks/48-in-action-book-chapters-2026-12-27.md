# 48. In Action 시리즈에서 가져와 적용할 장

작성: 2026-12-27. **후보 목록입니다. 무엇을 할지는 아직 정하지 않았습니다.** 고른 항목과 순서는 Claude 제안(사용자 미확정)입니다.

Manning의 In Action 계열 책 47종(구판 포함)의 **공식 목차만** 받아 `main`(`4e62aa6a`)의 코드·문서와 맞춰 봤습니다. 본문은 읽지 않았습니다. 그래서 «할 일»은 책을 인용한 것이 아니라 이 프로젝트에 맞춘 제안입니다. 코드는 검색과 일부 파일 읽기로 확인했고 테스트는 돌리지 않았습니다.

앱·데이터 책은 문서 45, 인프라 책은 [문서 46](46-infra-book-chapters-2026-12-27.md), 클린 코드·객체지향 책은 문서 47에서 다룹니다(45와 47은 작성일 현재 병합 전). 겹치는 주제는 여기서 다시 제안하지 않고 어느 문서에 있는지만 적습니다.

## 1. 먼저 할 일 다섯 가지

| 순서 | 할 일 | 책과 장 | 지금 비어 있는 곳 |
|---|---|---|---|
| 1 | 앱과 AI 서버의 좌표 API가 어긋나면 CI가 막기 | Contract Testing in Action 3.7, 11장 | `frontend/types/pose.ts`만 손으로 맞춤 |
| 2 | 데이터 볼륨을 실수로 지우지 못하게 막기 | Terraform in Action 9.1 | `prevent_destroy`가 한 곳도 없음 |
| 3 | GitHub 액션을 커밋 SHA로 고정하기 | GitHub Actions in Action 10.3.2, 10.4.1 | 외부 액션 95곳이 모두 `@v7` 같은 태그 |
| 4 | 모든 관리자 API를 일반 회원으로 불러 403인지 시험하기 | Spring Security in Action 2판 18.4, JUnit in Action 3판 2.9 | 경로를 손으로 골라 시험함 |
| 5 | AI가 쓴 주간 리포트 문장이 맞는 말인지 재기 | Spring AI in Action 2장, Generative AI in Action 12.5 | 숫자만 검사하고 뜻은 검사하지 않음 |

1~4번은 서버를 켜지 않고 할 수 있습니다. 5번은 Gemini를 호출해야 합니다.

### 1-1. 앱과 AI 서버의 계약 검사

- **지금**: 백엔드 API는 `api/openapi.json`에서 앱 타입을 만들고, 다르면 CI가 막습니다. gRPC도 `proto/` 한 벌에서 만듭니다. 앱이 AI 서버로 직접 보내는 `/pose/frames`만 `ai-server/app/models/pose.py`와 `frontend/types/pose.ts`를 사람이 맞춥니다([자동화 후보 문서](../decisions/automation-and-data-pipeline-candidates.md) 5-1에도 남은 것으로 적혀 있음).
- **위험**: 한쪽만 고치면 앱과 AI 서버의 테스트가 각각 통과해도 운동 화면이 깨질 수 있습니다. 2026-12-27에 두 파일을 눈으로 비교했을 때 어긋난 필드는 없었습니다.
- **할 일**: FastAPI가 만드는 스펙을 저장소에 두고, 이미 있는 `tools/api-types`로 앱 타입을 만듭니다. 스키마를 제공하는 쪽에서 출발하는 11장의 방식에 가깝습니다. Pact 같은 도구는 들이지 않습니다.
- **끝난 기준**: `pose.py`의 필드 이름을 바꾼 PR에서 CI가 실패합니다.

### 1-2. 데이터 볼륨 삭제 막기

- **지금**: `storage.tf` 주석과 [인프라 README](../../infra/README.md)가 «인자 없는 `terraform destroy`는 데이터 볼륨까지 지운다»고 경고합니다. 막는 설정은 없습니다.
- **할 일**: `aws_ebs_volume.data`에 `prevent_destroy = true`를 넣습니다. 이 설정을 9.1절이 직접 다루는지는 목차로 알 수 없습니다.
- **주의**: README의 비용 줄이기 절차는 `-target`으로 서버만 내리고 볼륨은 대상에 넣지 않으므로 그대로 쓸 수 있어 보입니다. 볼륨까지 일부러 지울 때는 이 줄을 먼저 빼야 합니다. 콘솔에서 직접 지우는 것은 막지 못합니다.
- **끝난 기준**: `terraform plan -destroy`가 오류로 끝나고, README 절차의 plan은 통과합니다.

### 1-3. 액션을 SHA로 고정하기

- **2026-12-29 추가(#1390)**: 외부 액션을 모두 커밋 SHA로 고정했고, 태그로 부르는 줄이 새로 들어오면 `action-pin-check.yml` 검사가 막습니다. 아래 «지금»은 이 문서를 쓴 때의 상태입니다.
- **지금**: 워크플로가 외부 액션을 95번 부르는데 SHA로 고정한 곳은 없습니다. 태그는 주인이 다른 커밋으로 옮길 수 있습니다. 컨테이너 이미지는 이미 다이제스트로 고정했고, Trivy도 같은 이유로 액션 대신 이미지를 씁니다.
- **할 일**: AWS 권한을 받는 워크플로(`deploy.yml`, `terraform-drift.yml`, `security-alerts.yml`)와 이미지를 올리는 `cd-*.yml`부터 고정합니다. Dependabot이 이미 액션을 매주 확인하므로 갱신 PR은 계속 받을 수 있습니다.
- **함께 볼 것**: `shell-syntax-check.yml`과 `split-modules.yml`에는 `permissions`가 없습니다(10.3.1 최소 권한). 저장소 기본값이 읽기 전용이라 급하지 않습니다.
- **끝난 기준**: 위 워크플로에 태그로 부르는 외부 액션이 0개입니다.

### 1-4. 관리자 API 전체 권한 시험

- **지금**: `Admin*` 컨트롤러 11개에 API가 44개 있고 권한 검사도 모두 붙어 있습니다. 다만 403 시험은 경로를 손으로 골라 넣습니다. 검색해 보니 `/admin/categories`와 `/admin/sessions`는 일반 회원으로 부르는 시험을 찾지 못했습니다. 새 API를 빠뜨려도 시험은 통과합니다.
- **할 일**: `CorsPreflightTest`처럼 등록된 경로를 스프링에서 읽어, `/admin/**` 전부를 일반 회원 토큰으로 부르고 403인지 봅니다. `/exercises/{exerciseId}/reference`처럼 `/admin` 밖의 관리자 기능은 목록에 따로 적습니다.
- **관계**: 문서 47의 1-6은 `SecurityConfig`에서 막는 일이고, 이것은 빠진 곳을 찾는 시험입니다. 함께 하면 좋습니다.
- **끝난 기준**: 컨트롤러 하나에서 `@PreAuthorize`를 지우면 이 시험이 실패합니다. 1-6을 먼저 넣으면 `/admin` 경로는 그대로 403이므로, 두 방어를 각각 꺼 봐야 합니다.

### 1-5. 주간 리포트 문장 평가

- **지금**: `WeeklyReportOutputValidator`가 JSON 형식, 숫자가 입력에 있던 값인지, 한국어인지를 봅니다. 숫자가 맞으면 «늘었다»를 «줄었다»로 써도 통과합니다.
- **할 일**: 늘어난 주, 줄어든 주, 그대로인 주, 기록이 적은 주를 고정 입력으로 두고 문장을 만들어 방향과 뜻이 맞는지 사람이 채점합니다. 그 결과를 보고 자동 검사를 더할지 정합니다. 프롬프트나 모델을 바꿀 때 다시 돌립니다.
- **때**: API 키가 비어 있으면 AI 문장 대신 템플릿 문장이 나갑니다. 운영에 키가 있는지는 확인하지 않았습니다. **키를 넣기 전에** 하는 것이 맞습니다.
- **끝난 기준**: 틀린 문장이 몇 건인지 숫자로 나옵니다. 입력 수와 통과 기준은 정하지 않았습니다.

## 2. 그다음 후보

| 책과 장 | 할 일 | 근거와 주의 |
|---|---|---|
| Cloud Observability in Action 11.1.2 추적 연결, 11.1.4 로그 연결, 8.3.2 관측 비용 | 요청 ID로 로그와 추적을 함께 찾기 | [#1215](https://github.com/Shadowfit/init/issues/1215). 추적은 [쿠버네티스 실습](../../infra/k8s-lab/README.md)에만 있고 운영에는 없음 |
| Spring Security in Action 2판 15.1 JWT 검증 설정 | 로그인을 유지한 채 서명 키 바꾸기 | [#1217](https://github.com/Shadowfit/init/issues/1217). 문서 47의 1-7과 같은 일. 책은 OAuth 2 리소스 서버 기준이라 우리 `JwtUtil`과 구조가 다름 |
| Microservices Security in Action 13.1 OWASP API 보안 10대 항목 | [공격 지점 점검](../decisions/attack-surface-review-2026-12-09.md)을 10개 항목 표로 다시 보기 | 13.1.1 남의 자원 접근, 13.1.3 과한 응답부터. 책은 2020년 판이라 항목은 최신 목록으로 봄 |
| 같은 책 13.4 OWASP ZAP | CI에 띄운 서비스로 매주 검사 | 공격 지점 점검 8-6에 이미 있는 후보 |
| 같은 책 8.2 gRPC와 mTLS | 지금은 하지 않음. 서버를 둘로 나누면 다시 봄 | 백엔드와 AI의 gRPC는 평문에 공용 토큰. 지금은 서버 한 대 안의 나뉜 네트워크로만 오감 |
| Cloud Observability in Action 9.1 지속 프로파일링 | 기동 시간([#1222](https://github.com/Shadowfit/init/issues/1222)) 실험 때 JFR을 한 번 떠 보기 | 백엔드에서 JFR을 쓴 기록을 찾지 못함. 늘 켜 두는 도구는 서버 한 대에 과함 |
| Java Persistence with Spring Data and Hibernate 12.2.1 N+1, 4.8 프로젝션 | 관리자 신고 목록의 N+1 고치기 | 문서 45의 1절에 남은 일로 적혀 있음 |
| JUnit in Action 3판 6.5 변이 테스트 | 횟수 세기나 추천 계산 한 곳에만 돌려 보기 | 문서 45의 2-4와 같은 일 |
| Terraform in Action 10.4 테스트, 13.5 정책 검사 | 위험한 설정(공개 버킷, 모두에게 연 포트)을 PR에서 찾기 | CI는 `fmt`와 `validate`만 함. 테스트는 문서 46에서 미루기로 제안했고, 정책 검사도 자원이 적어 급하지 않음 |
| GitHub Actions in Action 9.2 환경 | 운영 배포 앞에 승인 단계 두기 | `deploy.yml`은 AWS 신뢰 정책 때문에 `environment`를 일부러 쓰지 않음. 바꾸려면 IAM도 함께 고쳐야 함 |

## 3. 이미 한 일을 설명할 때 읽을 장

새로 구현하기보다 결과의 근거를 말할 때 씁니다.

| 책과 장 | 이어지는 작업 |
|---|---|
| Apache Kafka in Action 5.1.3 전달 보장, 17.4 관계형 DB와 Kafka | [아웃박스를 쓰고 Kafka를 들이지 않은 이유](../adr/0001-use-transactional-outbox-for-session-end-notification.md) |
| RabbitMQ in Action 2.5 내구성, 2.7 발행 확인 | 같은 결정. «보냈다»와 «처리했다»를 나누는 설명 |
| Spring Microservices in Action 2판 7.5 서킷 브레이커, 7.6 폴백 | [AI 프로세스마다 서킷 나누기](../adr/0003-split-circuit-breaker-per-ai-worker.md), [A4 실험](../../loadtest/results/ops-lab-a4-slow-ai-2026-12-24/README.md) |
| 같은 책 7.10 ThreadLocal, 8.6 상관 ID | [요청 ID 전파](../decisions/observability-correlation-id.md). `@Async` 스레드로 넘길 때 값을 잃지 않게 한 부분 |
| Vert.x in Action 12.2 카오스 실험, 12.3 확장성과 회복력 | [장애 실험](../../infra/ops-lab)에서 일부러 장애를 낸 방법 |
| Cloud Observability in Action 7.1 장애 관리, 7.2 알람 | [알람 대응 문서](../alarm-runbook.md), [D1 실험](../../loadtest/results/ops-lab-d1-alarm-lag-2026-12-26/README.md) |
| Kubernetes in Action 2판 15.3.1 카나리 배포 | [C3 실험](../../loadtest/results/ops-lab-c3-canary-2026-12-26/README.md) |
| 같은 책 6.3.2 종료 전 훅, 11.6 준비 상태 확인 | [C4 실험](../../loadtest/results/ops-lab-c4-node-drain-2026-12-26/README.md) |
| Microservices Security in Action 10.5 제한된 권한으로 실행 | 컨테이너 권한 축소([#1315](https://github.com/Shadowfit/init/pull/1315)) |
| Authorization in Action 12.4 최신성·캐시·취소 | 요청마다 회원을 읽어 정지를 바로 적용하는 `JwtAuthFilter`, [토큰 수명](../decisions/token-lifecycle.md) |
| Java Persistence with Spring Data and Hibernate 11.2 동시 접근 제어 | 동시 수정 덮어쓰기([#1299](https://github.com/Shadowfit/init/pull/1299)) |
| Modern Java in Action 12.3 시간대, 16.3.4 직접 만든 실행기 | `Clock`을 주입한 시간 처리, [비동기 풀 실험](../decisions/async-pool-backpressure-experiment.md) |
| Terraform in Action 6.1 백엔드, 12장 자동화 | S3 상태 저장과 잠금, 어긋남 알림 워크플로 |
| Netty in Action 12장 웹소켓, 11.3 유휴 연결 | 모임 웹소켓. [ping/pong은 재 보고 넣지 않기로 함](../decisions/group-websocket-heartbeat.md) |

## 4. 지금은 쓰지 않는 책

| 책 | 이유 |
|---|---|
| Kafka Streams, ActiveMQ, Akka, Mule, Open-Source ESBs | 메시지를 받을 서버가 AI 하나뿐 |
| MongoDB, ScyllaDB, Neo4j, Elasticsearch, RavenDB, PostGIS | MySQL 하나로 충분하고, 옮길 이유가 되는 문제가 없음 |
| Vert.x·Netty(위의 장 제외), Spring in Action의 리액티브(11~14장) | 백엔드가 서블릿 방식이고, 바꿔야 할 이유가 되는 측정 결과가 없음 |
| Transformers, Hugging Face, NLP, Graph Neural Networks, Knowledge Graphs, Data Analysis with LLMs | 자세 판정은 학습 모델이 아니라 각도 규칙 |
| AI Agents in Action 2판 | 에이전트가 없음. 7장(평가)만 1-5와 이어지지만 Spring AI 2장으로 충분 |
| Digital Twins in Action | 3.5 센서 데이터 처리가 좌표 처리와 비슷해 보이나 IoT 장비 중심 |
| Kotlin, Go, Rust, Clojure, .NET, ASP.NET, EF Core, LINQ | 쓰지 않는 언어와 플랫폼 |
| Azure, Anthos, OpenStack | AWS 서버 한 대 구성 |
| Microservices Security 10.3 이미지 서명(Docker Content Trust) | 오래된 방식. 필요하면 배포 태그를 다이제스트로 바꾸는 쪽이 먼저 |
| EJB 3, iBATIS, WebWork, Wicket, SWT/JFace, Activiti, OSGi, Tuscany, SOA Governance, Web Parts, Getting MEAN | 오래됐거나 쓰지 않는 기술. **목차는 받지 않고 주제만 보고 뺐음** |

Functional Programming in Java는 목차를 봤지만 따로 적용할 장을 고르지 않았습니다. 『모던 자바 인 액션』은 문서 47에서 «이미 쓰고 있어 고칠 것이 거의 없음»으로 정리했습니다.

## 5. 책을 산다면

다 살 필요는 없습니다. 1~4번은 공식 문서만으로도 할 수 있습니다.

1. **GitHub Actions in Action**(2024): 워크플로가 30개가 넘어 10장(보안)과 12장(속도·비용)을 바로 쓸 수 있습니다.
2. **Spring Security in Action 2판**(2024): 11·15·18장. 문서 47의 6·7번과도 이어집니다. 한국어판은 어느 판을 옮긴 것인지 확인하고 삽니다.
3. **Contract Testing in Action**: 1·2·3·11장만. 나머지는 Pact 사용법이 많습니다.

처음 받은 추천 순서(Modern Java → Spring → JUnit → Terraform → Kubernetes → Observability → Kafka)는 공부 순서로는 괜찮습니다. 이 프로젝트에 바로 쓰는 순서와는 다릅니다.

결과 문서에 책을 적을 때는 실제로 읽은 장만 적습니다.

## 6. 목차를 확인한 곳

2026-12-27에 Manning 책 페이지의 «table of contents»에서 확인했습니다. 장 번호는 아래 판 기준이고, 한국어 장 이름은 뜻만 옮긴 것이라 번역본과 다를 수 있습니다.

- [Contract Testing in Action](https://www.manning.com/books/contract-testing-in-action) · [GitHub Actions in Action](https://www.manning.com/books/github-actions-in-action) · [Terraform in Action](https://www.manning.com/books/terraform-in-action)
- [Spring Security in Action 2판](https://www.manning.com/books/spring-security-in-action-second-edition) · [Microservices Security in Action](https://www.manning.com/books/microservices-security-in-action) · [Authorization in Action](https://www.manning.com/books/authorization-in-action)
- [Spring in Action 6판](https://www.manning.com/books/spring-in-action-sixth-edition) · [Spring AI in Action](https://www.manning.com/books/spring-ai-in-action) · [Spring Microservices in Action 2판](https://www.manning.com/books/spring-microservices-in-action-second-edition) · [Generative AI in Action](https://www.manning.com/books/generative-ai-in-action)
- [Modern Java in Action](https://www.manning.com/books/modern-java-in-action) · [JUnit in Action 3판](https://www.manning.com/books/junit-in-action-third-edition) · [Java Persistence with Spring Data and Hibernate](https://www.manning.com/books/java-persistence-with-spring-data-and-hibernate)
- [Cloud Observability in Action](https://www.manning.com/books/cloud-observability-in-action) · [Kubernetes in Action 2판](https://www.manning.com/books/kubernetes-in-action-second-edition)
- [Apache Kafka in Action](https://www.manning.com/books/apache-kafka-in-action) · [RabbitMQ in Action](https://www.manning.com/books/rabbitmq-in-action) · [Vert.x in Action](https://www.manning.com/books/vertx-in-action) · [Netty in Action](https://www.manning.com/books/netty-in-action)
