# 포트폴리오·진로 전략 회고

> ## 📌 이 문서는 처음 세운 방향이고, 실제로 참고할 내용은 이후 문서에 있습니다 (2026-08-08)
>
> 2026-05-24에 쓴 전략 회고입니다. 측정하고, 개선하고, 판단한 이유를 글로 남기며, 면접에서 직접 설명하는 능력을 중요하게 본다는 방향은 **지금도 같습니다.** 이후 2.5개월 동안 **더 구체적인 문서로 나눴으므로** 목적에 맞는 문서를 봅니다.
>
> | 목적 | 기준 문서 |
> |---|---|
> | 포트폴리오 방향과 로드맵(쓰기/읽기) | [`../decisions/db-portfolio-roadmap.md`](../decisions/db-portfolio-roadmap.md) |
> | 다른 포트폴리오와 비교해 채울 것과 강조할 것 | [`../decisions/portfolio-benchmark.md`](../decisions/portfolio-benchmark.md) |
> | 외부에 설명할 내용 한 장 | [`../portfolio/portfolio-narrative.md`](../portfolio/portfolio-narrative.md) |
> | 방학·2학기 시간 배분과 실제 진행 비교 | [`26-vacation-semester2-portfolio-plan.md`](./26-vacation-semester2-portfolio-plan.md) §5 |
>
> 🔴 **2026-08-08에 이 문서의 판단을 뒷받침하는 사례가 생겼습니다.** AI가 코드를 빨리 작성하면 구현 비용은 줄고, 차이는 측정, 개선, **판단**에서 난다는 내용입니다. 같은 날 커넥션 풀 크기를 다시 측정했더니 **직접 적용한 개선(다운샘플 R=5) 때문에 이전 벤치마크의 근거(pool=15)가 맞지 않게 됐다는 것**을 알았습니다. 내가 한 개선이 이전 측정값을 바꿨을 수 있다고 의심한 덕분에 찾았습니다([`../decisions/pool-cliff-vs-concurrency.md`](../decisions/pool-cliff-vs-concurrency.md)).
>
> ⚠️ **반대로 면접 준비는 밀렸습니다.** 이 문서에서 가장 중요하다고 본 *"자기 코드 100% 이해"* 는 [`29-ai-code-verification.md`](./29-ai-code-verification.md)에서 진행하는데, **2026-08-01 이후 멈췄고 그동안 확인할 코드는 늘었습니다.**

마지막 업데이트: 2026-05-24 · 기준 문서 안내: **2026-08-08**
범위: 졸업작품을 백엔드 신입 포트폴리오로 발전시킬 방법을 논의한 결과입니다. 결정한 것, 정하지 않은 것, 만들 문서, 다음 할 일을 적었습니다.
관련 문서: [`20-feature-roadmap.md`](./20-feature-roadmap.md), [`21-task-assignment.md`](./21-task-assignment.md), [`24-semester2-plan.md`](./24-semester2-plan.md), [`../architecture/ai-backend-monthly-log.md`](../architecture/ai-backend-monthly-log.md)

> **계속 갱신하는 회고입니다.** 새 결정이나 방향이 생기면 추가합니다. git status처럼 금방 바뀌는 정보는 적지 않습니다.

---

## 0. 전제 (메모리에 저장한 것)

- [[project_two_semester_schedule]]: 1학기 MVP → 방학 3개월 → 2학기 10주
- [[user_career_target]]: AI가 아니라 **백엔드(Spring) 직무에 지원**. 풀스택은 추천하지 않음
- [[project_squat_first]]: 지금은 스쿼트만. 운동 추가는 2학기에 진행
- [[feedback_minimize_python_changes]]: ai-server는 다른 사람이 개발. 연동, 인증, 콜백만 직접 한 일로 설명할 수 있음

---

## 1. 논의한 내용과 결론

### 진로 전략

| 주제 | 결론 |
|------|------|
| **백엔드 신입 지원자 사이에서 이 프로젝트의 위치** | 기능 수는 평균 이상으로 예상(API 30~40개·도메인 8~10개). **외부 서비스 연동이 부족**함(S3·OAuth2·결제·푸시·검색 등 흔한 항목이 0개). gRPC 연동, 신뢰성, 결정 기록의 깊이는 평균보다 훨씬 높음 |
| **Spring만 해서 기능이 적은가** | 합격선은 충분히 넘음. 다만 기능 수만 내세우면 약해 보이므로 외부 연동을 추가하거나 깊이를 강조해야 함 |
| **Spring만 바꿀 수 있다는 제약** | 양쪽을 함께 바꿔야 하는 작업(OpenTelemetry·gRPC bidi·mTLS)을 빼도 60%는 가능. **담당 범위를 분명히 나눠 일한 것은 오히려 장점** |
| **풀스택으로 갈까** | ❌ 추천하지 않음. 같은 시간이면 백엔드를 깊게 하는 편이 효과적임. 여러 스택을 얕게 했다는 인상을 줄 수 있음 |
| **JVM 튜닝** | 신입 합격에 꼭 필요하지 않음. AWS·Redis를 끝낸 뒤 1주 정도 추가로 진행 |

### 2026년 신입 채용의 변화 (Claude 시대)

| 주제 | 결론 |
|------|------|
| **AI가 코드를 작성할 때 무엇으로 차이가 나는가** | 포트폴리오 결과물만으로는 차이를 보이기 어려움. **면접에서 직접 보여 주는 능력**(라이브 코딩, CS 답변, 자기 코드 100% 이해, 디버깅, 시스템 설계)이 중요해짐 |
| **AI의 추천이 가장 좋은 답인가** | **AI로는 합격선의 80%까지.** 나머지 20%에서 신입과 시니어가 갈림. 측정, 문제 발견, "안 하기로 한 결정", 장단점의 우선순위, 비용 대비 효과, 회귀 위험, 실패에서 배우는 일은 사람이 해야 함 |
| **AI를 제대로 쓰는 방법** | AI로 작성 → PR 리뷰처럼 한 줄씩 확인 → "왜 이렇게? 단점은? 대안은?" 스스로 질문 → 직접 측정해 추천이 맞는지 확인 → 맞지 않으면 가설을 고치고 회고 작성 |
| **문제 해결 사례 다듬기** | docs에 흩어진 사례 5~7개를 면접 답변(30초/2분/10분)으로 정리. "직접 한 작업"만 사용. AI 서버 쪽 사례는 git blame으로 직접 했는지 확인 필요 |

### 학습·작업 방식

| 주제 | 결론 |
|------|------|
| **코드와 CS를 함께 학습** | 정의, 직접 쓴 코드 예시, 장단점의 3단계로 답하는 것이 가장 좋음. **CS 50개 주제 × 4칸(정의/코드 위치/장단점/면접 답변 30초)** 표를 만들고 매주 5개씩 채움 |
| **수치 개선 사례** | 이제 거의 필수. Tier 1(N+1·인덱스·Redis 캐싱)은 1.5주면 3개 가능. **주의할 점**: 억지로 만든 비교, 일부러 나쁘게 만든 뒤 개선, 숫자만 외우기, 측정 방법을 모르는 것, 서로 다른 환경에서 비교 |
| **API 하나를 깊게 vs 기능 하나를 깊게** | 둘을 함께 하는 것이 가장 좋음. **기능 하나(운동 세션 lifecycle) 전체 + 그 안의 API 하나(GET /reports/{id})를 v1→v7로 개선한 과정** |
| **추천하는 수치 개선 작업** | v1 → v7 개선으로 응답시간 850ms → 12ms(98.6% 감소)를 목표로 함. 단계마다 AI 추천, 직접 측정한 결과, 발견하고 조정한 내용을 기록 |

---

## 2. 심화 작업 후보

### Spring만으로 할 수 있는 것과 양쪽을 바꿔야 하는 것

| 작업 | Spring만으로 가능? | 비고 |
|------|-----------|------|
| OpenTelemetry 분산 추적 | ❌ | FastAPI에도 instrumentation 필요. trace id 발행은 Spring만으로 가능 |
| gRPC bidi 스트리밍 | ❌ | FastAPI servicer를 바꿔야 함 |
| Contract testing (Pact) | 🟡 | Spring의 consumer 테스트만 가능 |
| mTLS | ❌ | 양쪽에 cert 필요 |
| **Resilience4j (Circuit Breaker + Bulkhead)** | ✅ | client 쪽 |
| **장애 시뮬레이션 + Post-mortem** | ✅ | FastAPI를 강제로 종료하기만 하면 됨 |
| **SLO/SLI + Grafana** | ✅ | Spring 메트릭 |
| **Graceful shutdown** | ✅ | |
| **구조화 로깅 + correlation id** | ✅ | metadata로 trace id 전달 |
| AI 세션 외부화 (Redis) | ❌ | `session_state.py`가 FastAPI에 있음 |
| **PoseData 파티셔닝** | ✅ | Spring + MySQL |
| **Read replica + 읽기 분리** | ✅ | `AbstractRoutingDataSource` |
| **분산 락 (Redlock)** | ✅ | Goal 진행률 등 |
| **HikariCP 튜닝** | ✅ | |
| **LLM semantic 캐싱** | ✅ | `GptFeedbackService` |
| **LLM Fallback chain + 토큰 모니터링** | ✅ | |
| **응답 품질 자동 평가 (LLM-as-judge)** | ✅ | |
| 모델 Shadow deployment | 🟡 | FastAPI에서 분석기 N개를 실행하면 Spring에서 라우팅 가능 |

→ **60%는 Spring만으로 할 수 있습니다.** 운영 신뢰성, LLM 운영, DB 확장성 작업입니다.

### DB: 이 프로젝트의 특징을 살리는 작업

이 프로젝트의 DB에는 대용량 시계열 데이터(PoseData), JSON 컬럼, 외부 콜백 저장, 동시성 문제가 있습니다.

| 작업 | 강조할 가치 | 신입 지원자가 하는 정도 | 이 프로젝트와의 관련성 |
|------|---------|----------|---------------|
| **PoseData 파티셔닝** (월 단위 Range) | 🔴 | 거의 안 함 | ⭐⭐⭐ |
| **JSON Generated column 인덱싱** | 🔴 | 거의 안 함 | ⭐⭐⭐ |
| **TTL/아카이빙 정책** (3개월 → S3 이관) | 🔴 | 거의 안 함 | ⭐⭐⭐ |
| **Zero-downtime 마이그레이션** (BE-09 setCount) | 🔴 | 거의 안 함 | ⭐⭐⭐ |
| **Deadlock 재현 + post-mortem** | 🔴 | 드묾 | ⭐⭐⭐ |
| **Continuous aggregate / Materialized view** | 🔴 | 거의 안 함 | ⭐⭐ |
| **분산 락 (Redlock)** | 🔴 | 드묾 | ⭐⭐ |
| **Read replica + lag 처리** | 🔴 | 드묾 | ⭐⭐ |
| **인덱스 전략 시리즈 (5건 EXPLAIN)** | 🔴 | 흔함 | ⭐⭐ |
| **MVCC + 격리 수준 실험** | 🔴 | 거의 안 함 | ⭐⭐ |

### RealMySQL 실험

책의 장별 내용을 이 프로젝트의 데이터로 실험합니다.

| 장 | 이 프로젝트에 적용할 곳 | 주요 실험 |
|------|-------------|--------|
| Ch.4·5 (InnoDB·트랜잭션·잠금) | Goal 갱신 동시성, MVCC 동작 관찰 | MVCC·Lock 종류·낙관적 vs 비관적 throughput |
| Ch.8 (인덱스) | PoseData PK 설계, covering index | 클러스터링 인덱스 효과·B-Tree 깊이 |
| Ch.9·11 (옵티마이저·쿼리) | EXPLAIN 5건, 페이지네이션 | 옵티마이저의 잘못된 선택 고치기·offset→cursor |
| Ch.13 (파티셔닝) | PoseData Range 월 단위 | 1억 row 시뮬레이션·pruning 효과 |
| Ch.16 (복제) | Read replica + 읽기 분리 | replication lag 처리·read-after-write |
| Ch.18 (운영) | Slow query log + 모니터링 | pt-query-digest·HikariCP 메트릭 |

실험마다 책 요약, 가설, 실험 설계, 결과와 회고의 4단계로 적습니다. 면접에서 STAR 형식으로 답할 때 그대로 쓸 수 있습니다.

---

## 3. 추천하는 전체 계획

### 7주 계획: 기능 하나 심화 + RealMySQL + Spring 운영

방학 후반부터 2학기 중반까지 나눠 진행합니다. 후보 중 가장 추천하는 조합입니다.

| Week | 작업 | API 하나의 개선 (`GET /reports/{id}`) |
|------|------|-------------|
| 1 | 운동 세션 lifecycle 전체의 baseline 측정 + 측정 도구 설치 (k6·p6spy·Grafana) | v1 baseline 측정 |
| 2 | RealMySQL Ch.4·5·8 실험 (MVCC·Lock·인덱스) | v2 (N+1 해결) + v3 (인덱스) |
| 3 | Redis 캐싱 도입 (cache-aside + stampede 방지) | v4 (캐싱) |
| 4 | LLM 비동기 + Fallback chain + semantic 캐싱 | v5 (LLM 비동기) |
| 5 | 동시성 + 분산 락 (Redlock) + Deadlock 재현 | v6 (Goal·Session 동시성) |
| 6 | SLO 정의 + 부하 테스트 + 통합 테스트 | v7 (SLO + 관측) |
| 7 | 회고 + case study 작성 + 면접 답변 다듬기 | 개선 과정 정리 |

**계획을 모두 끝냈을 때 쓸 문구(목표 예시이며 측정한 결과가 아님)**: *"GET /reports/sessions API를 7번 개선해 응답시간을 850ms에서 12ms로 98.6% 줄였습니다. RealMySQL을 참고해 인덱스, MVCC, 트랜잭션을 실험하고 Redis 캐싱, LLM 비동기 fallback, 분산 락, SLO 정의까지 진행했습니다. 단계마다 측정값과 장단점을 회고로 남겼습니다."*

---

## 4. 아직 정하지 않은 것

### 코드 작업
| 결정 | 기다리는 작업 | 상태 |
|------|---------|------|
| ~~분기 H (프록시 vs 직결)~~ | ~~BE-01, FE-04·05~~ | ✅ **H2 (직결) 채택** (2026-05-24). 한 단계를 덜 거쳐 빠르고, 백엔드 부하를 줄이며, PPT와도 맞음. BE-01 폐기, BE-10·11·12 추가 |
| 분기 I (인증 토큰 전달 방식, H2에 필요) | FE-05, AI 서버 인증 미들웨어 | ✅ I1 정적 토큰 공유로 임시 결정 (2026-05-24), 운영 단계에서 I2 검토 |
| LLM 제공자 (OpenAI vs Anthropic) | BE-03 | `decisions/llm-provider.md` 작성 후 결정 |
| BE-04 enum 유지(A) vs 엔티티 전환(B) | BE-04 | A (1h) |
| BE-08 추천 알고리즘 | BE-08 | 규칙 기반 (1~2h) |

### 방학·포트폴리오
| 결정 | 영향 |
|------|------|
| 베타 사용자 5~10명을 모을 수 있는지 | 포트폴리오에 "베타 데이터"를 쓸 수 있는지 |
| 라이브 데모 호스팅 비용(월 1~2만 원)을 낼지 | AWS 실제 배포 |
| 시연 영상과 라이브 데모 중 무엇을 먼저 할지 | 방학 Month 3 작업 |

### 심화 방향 선택
| 결정 | 후보 |
|------|------|
| Spring 심화 조합 | A' (운영 신뢰성+AI 운영) / B' (DB·확장성) / C' (보안·배치) / **D' (균형형 5주)** |
| DB 심화 조합 | A (시계열+JSON) / B (동시성) / C (운영 종합) / **D (통합 5주)** |
| RealMySQL 실험 | A (Ch.4·5·8 핵심 3주) / B (5주 심화) / C (운영) |
| 깊게 볼 API | `GET /reports/sessions/{id}` (다양한 주제) vs `POST /sessions/{id}/frame` (시연과 관련) |
| 깊게 볼 기능 | **운동 세션 lifecycle** (가장 추천) vs Goal vs 리포트 |

---

## 5. 작성할 문서 후보

방향을 정한 뒤 우선순위대로 작성합니다.

| 우선 | 문서 | 용도 |
|------|--------|------|
| 🔴 | `docs/tasks/19-vacation-plan.md` | 방학 3개월 백엔드 계획 |
| 🔴 | `docs/portfolio/case-study-reports-api.md` (or frame) | API 하나를 v1~v7로 개선한 과정 |
| 🔴 | `docs/portfolio/realmysql-experiments.md` | RealMySQL 12개 실험의 4단계 템플릿 |
| 🟡 | `docs/portfolio/case-study-exercise-session-lifecycle.md` | 기능 하나의 전체 개선 과정 |
| 🟡 | `docs/portfolio/perf-cases.md` | 수치 개선 사례 5개(4단계 형식) |
| 🟡 | `docs/portfolio/cs-project-mapping.md` | CS 50개 주제 × 4칸 학습 노트 |
| 🟡 | `docs/portfolio/ai-vs-measurement-discoveries.md` | AI 추천과 실제 측정이 달랐던 사례 |
| 🟢 | `docs/portfolio/db-deep-dive.md` | DB 심화 작업 템플릿 |
| 🟢 | `docs/portfolio/self-check.md` | 문제 해결 사례 7개를 git blame으로 확인 |
| 🟢 | `docs/decisions/llm-provider.md` | OpenAI vs Anthropic 장단점 |
| 🟢 | `docs/decisions/recommendation-algorithm.md` | BE-08 알고리즘 결정 |
| 🟢 | `docs/decisions/youtube-policy.md` | AI-01 YouTube 다운로드 정책 |

24-semester2-plan.md도 위 7주 계획에 맞춰 순서를 바꿀 수 있습니다.

---

## 6. 이력서·면접용 문구 초안

⚠️ 아래 문구는 계획한 작업을 **모두 끝냈다고 가정한 예시**입니다. 작성 당시 측정한 값이 아니므로 실제로 한 일과 측정값으로 바꿔 써야 합니다. 어떤 방향을 고르는지에 따라 문구도 달라집니다.

### 트랙 A: 운영 신뢰성 중심
> "Spring과 FastAPI를 함께 쓰는 마이크로서비스에서 Spring의 신뢰성과 관측성을 개선했습니다. Resilience4j로 여러 단계의 fallback을 만들고, SLO를 정해 운영했으며, 장애를 재현하고 Post-mortem 5건을 작성했습니다."

### 트랙 B: DB 심화 중심
> "운동 세션마다 사용자 N명이 초당 5~10 프레임씩 만드는 시계열 + JSON 데이터를 운영하려고 파티셔닝, Generated column 인덱싱, 아카이빙을 설계했습니다. 1억 row에서 worst section 조회 p99를 X ms로 유지했습니다."

### 트랙 C: API 하나 심화 (가장 추천)
> "GET /reports/sessions API를 7번 개선해 응답시간을 850ms에서 12ms로 98.6% 줄였습니다. RealMySQL을 참고해 인덱스와 MVCC를 실험하고 Redis 캐싱, LLM 비동기 fallback, 분산 락, SLO 정의까지 진행했습니다. 모든 단계의 측정값과 장단점을 회고로 남겼습니다."

### 트랙 D: 통합형
> 위 세 가지를 case study 하나로 묶습니다. 시간이 가장 많이 들지만 보여 줄 내용도 가장 많습니다.

---

## 7. 다음에 할 일 후보

우선순위 순서입니다.

1. **§4의 결정 받기**: 특히 분기 H, LLM 제공자, 심화 방향 조합(A'/B'/C'/D')
2. **방학 계획(`19-vacation-plan.md`) 작성**: 시연에 필요한 작업 + AWS·Redis + API 하나의 baseline
3. **`docs/portfolio/` 폴더 만들기** + 템플릿 3개
   - `case-study-{api}.md` (API 하나의 개선 과정)
   - `realmysql-experiments.md` (12개 실험 템플릿)
   - `perf-cases.md` (수치 개선 사례 5개)
4. **24번 계획의 순서 바꾸기**: 7주 계획 반영
5. **문제 해결 사례 7개를 git blame으로 확인**: 직접 한 작업과 다른 사람의 작업 구분

---

## 관련 문서
- [`20-feature-roadmap.md`](./20-feature-roadmap.md): PPT 요구사항과 코드 비교
- [`21-task-assignment.md`](./21-task-assignment.md): 스택별 작업 분배표
- [`22-backend-tasks-detail.md`](./22-backend-tasks-detail.md): BE-01~09 상세
- [`23-ai-tasks-detail.md`](./23-ai-tasks-detail.md): AI-01~03 상세
- [`24-semester2-plan.md`](./24-semester2-plan.md): 2학기 10주 계획(백엔드)
- [`../architecture/ai-backend-monthly-log.md`](../architecture/ai-backend-monthly-log.md): 1학기 연동 작업 기록
- [`../decisions/ai-backend-coupling.md`](../decisions/ai-backend-coupling.md): 연동 방식 결정 기록
