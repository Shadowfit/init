# Backend 2학기 10주 계획

> ## 🔄 2026-09-11 진행 상황 확인과 일정 변경: 계획한 기능은 끝났고 소셜 L1을 추가합니다
>
> 8-08 정정 블록에 적은 «Week 1 실제 진행 확인»을 개강 후 처음 했습니다. 계획 항목을 코드·PR과 비교한 결과와, [`../decisions/social-cheer-and-group-feed.md`](../decisions/social-cheer-and-group-feed.md)(L1, 함께 진행하면 ≈19~25h)를 넣으려고 **무엇을 뺐는지** 적었습니다. 아래 §1 주차 표는 처음 계획을 남겨 둔 것이고 **이 블록이 최신 내용**입니다.
>
> ### 계획과 실제 비교
>
> | 계획 항목 | 예상 | 2026-09-11 실제 |
> |---|:--:|---|
> | OP-07 CI · OP-04 Flyway · OP-08 Actuator+Prometheus | 10h | ✅ 방학에 완료 |
> | BE-05 관리자 통계 | 6h | ✅ 백엔드 완료(A·B·C·D). 관리자 **프론트**만 시작 전 |
> | BE-06 Goal | 10h | ✅ 완료. V11, `GoalController` 5 endpoint. «진행률 자동 갱신»은 조회할 때 rolling window로 계산하는 방식으로 바꿈(08-30 확정, [`goal-domain-design.md`](../decisions/goal-domain-design.md)) |
> | BE-07 패턴 분석 | 8h | ✅ 완료. `/patterns/periodicity·intensity-trend·consistency` |
> | BE-08 추천 | 7h | ✅ 완료(08-30, PR #625). `/recommendations/next-session` 1개. 종목이 스쿼트뿐이라 계획한 «오늘 3운동 루틴»은 만들 수 없음 |
> | OP-03 prod compose | 1h | ✅ `docker-compose.prod.yml` |
> | DB 백업(Week 9) | 2h | ✅ 08-13 RTO/RPO 측정까지 완료 |
> | BE-09 세트 도입(proto+DB) | 8h | ❌ 시작 전. AI-03과 함께 해야 함. `SetSummaryFormatter.FIXED_SET_COUNT=1`로 화면에만 세트처럼 표시 |
> | 런지·플랭크 카탈로그 연결 | 4h | ❌ DB 행만 있고 `analysis_supported=FALSE`. AI 분석기가 `squat_analyzer.py` 하나뿐이라 백엔드에서 할 일이 없음 |
> | OP-01 Slack 알람 | 3h | ❌ 없음 |
> | OP-02 HTTPS | 2h | ❌ 배포 서버가 없어 진행 못 함(CD도 같은 이유, [`28-remaining-work-plan.md`](./28-remaining-work-plan.md) #4) |
> | 사용자 테스트 준비·1차·2차 | ~10h + 핫픽스 여유 14h | ❌ 시작 전 |
> | cleanup·Flyway 점검(Week 9) | 6h | ❌ |
> | Week 10 발표 자료 | 18h | ❌ |
> | 계획에 없었지만 끝낸 것 | — | 그룹 WS(08-30) · 트레이너 SSE(`CoachingStreamController`) · outbox · 복제 · 무중단 DDL · 보안 3건 · AWS 측정 4회 |
>
> **백엔드만으로 할 수 있는 기능 작업은 남아 있지 않습니다.** AI 서버 작업을 기다리는 것(BE-09·종목 추가), 서버가 필요한 것(HTTPS), 사용자 테스트, 발표가 남았습니다.
>
> ### 시간
>
> 9/11 → 10/31 ≈ **7주 × 8h = 56h**입니다. 발표에 18h, 소셜 L1에 ≈22h가 필요합니다. 남은 ≈16h는 사용자 테스트 준비(초기 데이터·로깅·알람·모집 ~9h), 1차 핫픽스, 최소한의 cleanup에 씁니다.
>
> ### ✅ 뺀 것 (2026-09-11, 사용자 결정)
>
> | | 항목 | 줄인 시간 | 이유 |
> |:--:|---|:--:|---|
> | ① | **BE-09 세트 도입 + 런지·플랭크 연결** | 12h | 이번 학기에는 AI 분석기와 세트 인식을 만들지 않습니다. 백엔드만 만들면 쓰이지 않습니다. **발표는 스쿼트 하나로 하고** 이 사실을 그대로 적습니다 |
> | ② | **2차 사용자 테스트**(Week 9) | 6h+ | 1차만 하고 2차는 발표 리허설로 대신합니다. **1차는 유지합니다.** 소셜 기능을 1차에서 확인해야 하기 때문입니다 |
> | ③ | **cleanup 6h → 2h** | 4h | deprecated `/complete`를 지울지 검토하는 정도만 합니다 |
>
> ①+②+③ = 22h로 L1에 필요한 시간과 비슷합니다. OP-02 HTTPS는 뺀 것이 아니라 AWS 서버가 생기면 진행합니다(2h).
>
> ### 바뀐 일정 (7주, 9/11 기준)
>
> | 주 | 기간 | 백엔드 |
> |:--:|---|---|
> | 1~3 | 9/11 ~ 10/2 | **소셜 L1**. [`social-cheer-and-group-feed.md`](../decisions/social-cheer-and-group-feed.md) §4-1의 #1~#12 순서. OP-01 알람(3h)도 함께 진행 |
> | 4 | 10/5 ~ 10/9 | 사용자 테스트 준비: 초기 데이터·로깅·모집. HTTPS는 서버가 생기면 진행 |
> | 5 | 10/12 ~ 10/16 | **1차 사용자 테스트**(소셜 포함). 핫픽스 대응 |
> | 6 | 10/19 ~ 10/23 | 피드백 정리·핫픽스. cleanup 2h |
> | 7 | 10/26 ~ 10/30 | 발표 자료 18h(보고서·PPT·시연·Q&A·리허설). 2차 테스트 대신 리허설 |
>
> **L1을 1차 테스트 전에 끝내야** 모임 기능도 테스트할 수 있습니다. 3주 안에 끝나지 않으면 1차 테스트를 미루지 않고 L1의 #11(리액션)·#7(1:1 소켓)을 뒤로 미룹니다. 재촉은 알림 행과 푸시만으로도 동작합니다.

> ## 🔄 시작할 때 가정한 상태가 이미 달라졌습니다 (2026-08-08 비교)
>
> 이 문서는 방학에 얼마나 진행했는지에 따라 주차 일정이 달라질 수 있어 **Week 1에 실제 상황을 확인하고 조정**하기로 했습니다. 지금이 조정해야 하는 상황입니다.
>
> **Week 1 «운영 기반»에 넣은 작업 중 두 개를 이미 끝냈습니다.**
>
> | 이 문서의 계획 | 2026-08-08 실제 |
> |---|---|
> | **OP-04 Flyway 도입**: Week 1, 4h | ✅ **2026-08-01 완료** (#115, `f7e52d4`) |
> | 관측성·SLO·Resilience4j: [`26-vacation…`](./26-vacation-semester2-portfolio-plan.md) §4에서 **9월**로 계획 | ✅ **deadline·서킷브레이커 2026-07-11 / 모니터링 2026-08-08 완료.** ⚠️ **SLO만 아직 없음** |
> | ~~BE-01 프록시~~ 🗑️ 폐기 | ✅ 폐기한 것이 맞았음. 프론트가 AI 서버를 직접 호출함(`aiService.ts`). 🔴 다만 이 경로에 [#134](https://github.com/Shadowfit/init/issues/134) 결함이 있음 |
> | BE-05 (관리자 통계) | ✅ **백엔드 완료.** `/admin/stats/overview` 외 3종. 관리자 **프론트**는 시작 전 |
> | BE-09 (세트 도입): Week 5, AI-03과 함께 | ❌ 구현 전. 📌 `SetSummaryFormatter.java:14`가 `FIXED_SET_COUNT = 1`로 고정해 **"1세트 x N회"** 를 출력하므로 화면에는 세트가 있는 것처럼 보임 |
>
> 🔴 **그래서 «10주»라는 작업량부터 다시 봐야 합니다.** 이 문서는 방학에 BE-01~03 정도를 끝낸다고 가정했습니다. 실제로는 **운영 기반(Flyway·CD·모니터링)과 관리자 백엔드까지 먼저 끝냈고**, 계획에 없던 작업(outbox·재부착·커넥션 풀 측정)도 했습니다. 남은 기능은 **Goal·패턴·추천·세트 + 관리자 프론트 + 프론트 세션 생명주기**입니다.
>
> ⚠️ **늦어진 것은 기능이 아니라 ③(글·면접·CS 정리)입니다**([`26-vacation-semester2-portfolio-plan.md`](./26-vacation-semester2-portfolio-plan.md) §5-1). 26번 문서에서 2학기에는 새로운 심화 작업을 시작하지 않기로 했는데, **방학에 ③을 끝낸다는 것이 전제였습니다.**
>
> 📌 백엔드의 남은 일은 [`28-remaining-work-plan.md`](./28-remaining-work-plan.md), AI 서버는 [`30-ai-remaining-work.md`](./30-ai-remaining-work.md)를 기준으로 봅니다.

마지막 업데이트: 2026-05-24 · 시작 상태 비교: **2026-08-08** · 진행 확인·일정 변경: **2026-09-11**
범위: **백엔드(Spring) 작업자 1명**의 2학기 10주 계획. 프론트엔드·AI·인프라는 다른 사람이 맡는다고 가정하고, 백엔드가 할 일과 다른 작업을 기다려야 하는 부분만 다룹니다.
관련 문서: [`20-feature-roadmap.md`](./20-feature-roadmap.md), [`21-task-assignment.md`](./21-task-assignment.md), [`22-backend-tasks-detail.md`](./22-backend-tasks-detail.md)

> **가정을 바탕으로 세운 계획입니다.** 방학 진행 상황에 따라 주차 일정이 한두 주 달라질 수 있습니다. Week 1에 실제 상황을 확인하고 조정합니다.

---

## 0. 시작할 때의 가정 (방학이 끝난 시점)

**끝났다고 가정한 것(백엔드)**:
- ~~BE-01 (프록시 endpoint)~~ 🗑️ 폐기. 분기 **H2 (프론트 → AI 직결)** 채택 (2026-05-24)
- BE-10 (AI 헬스체크 + Resilience4j Circuit Breaker, H2에 필요)
- BE-11 (콜백 PoseData 검증, H2에 필요). 🔴 처음 설계한 `PoseDataValidationGate`는 만들지 않았습니다.
  막으려던 위험은 [#187](https://github.com/Shadowfit/init/issues/187)의 session_nonce로 해결했습니다(2026-08-24 확인).
- 분기 I (인증 토큰 전달 방식) I1 임시 결정: `INTERNAL_API_TOKEN` 정적 공유
- BE-02 (worst 구간 보강)
- BE-03 (GPT/Claude 리포트, LLM 제공자 결정 완료)
- BE-04 A안 (카테고리 조회): 1h면 되는 간단한 방법

**끝나지 않았다고 가정한 것(백엔드)**:
- BE-05 (관리자 통계)
- BE-06 (Goal 도메인)
- BE-07 (패턴 분석)
- BE-08 (추천)
- BE-09 (세트 도입): AI-03과 함께
- OP-01·04·07·08 등 백엔드에서 할 수 있는 운영 작업

> **방학에 BE-01~03도 끝내지 못했다면**: Week 1~2에 방학에 남은 일을 하고, 아래 계획을 2주씩 미뤄 8주로 줄입니다. Week 9·10은 발표 준비를 위해 비워 둡니다.

---

## 1. 주차별 계획 (백엔드)

### Week 1: 회고 + 운영 기반

| 작업 | 예상 | 비고 |
|------|------|------|
| 1학기 시연 회고(백엔드에서 어디가 막혔는지, 연동 방식 결정 기록 정리) | 2h | [`architecture/ai-backend-monthly-log.md`](../architecture/ai-backend-monthly-log.md) 업데이트 |
| ~~OP-07 (CI — GitHub Actions PR 마다 `./gradlew test`)~~ | ~~2h~~ | ✅ **완료.** `.github/workflows/backend-test.yml`·`ai-server-test.yml`·`proto-sync-check.yml` |
| ~~OP-04 (Flyway 도입, 베이스라인 잡기)~~ | ~~4h~~ | ✅ **완료 (2026-08-01, #115).** `V1__baseline.sql` 포함 |
| Week 2의 proto 변경(BE-09) 일정을 AI 작업자와 정하기 | 30m | 양쪽 PR을 함께 올려야 함 |

**끝났을 때**: ~~CI 동작, Flyway 베이스라인 확정.~~ → 🔴 **Week 1의 두 항목은 방학에 끝냈습니다**(2026-08-08 확인). 남은 일은 **회고**와 **BE-09 proto 일정 정하기**뿐입니다. 9월로 계획한 모니터링과 서킷브레이커도 끝났습니다. **Week 1에 실제 진행을 확인하고 주차 계획을 다시 짜야 합니다**(문서 맨 위 정정 블록).

---

### Week 2: BE-09 proto 확장 + 운영 알람

| 작업 | 예상 | 비고 |
|------|------|------|
| ~~BE-09 의 proto 확장 — `backend/src/main/proto/exercise.proto` 에 `PoseDataRequest.set_index/rep_index_in_set`, `CompleteRequest.total_sets/sets[]` 추가~~ | ~~2h~~ | 🗑️ **2026-09-11 제외(①)**. 맨 위 블록 참고 |
| ~~`ExerciseGrpcService.java`, `PoseDataService.java` 에서 새 필드 받기/저장 (기본값 처리 — AI 가 아직 안 보내면 set_index=1)~~ | ~~2h~~ | 🗑️ **2026-09-11 제외(①)** |
| OP-01 (Slack 웹훅 + `AlertService` 헬퍼 + 감지 지점 3곳) | 3h | 사용자 테스트 전에 꼭 필요 |
| OP-08 (Spring Actuator 기본 + Prometheus 메트릭) | 4h | Grafana는 인프라 담당자에게 맡길 수 있음 |

**끝났을 때**: AI 서버가 set_index를 보내면 받을 수 있고, 운영 알람이 동작합니다.

---

### Week 3: 운동 목록 + Goal 도메인 시작

| 작업 | 예상 | 비고 |
|------|------|------|
| ~~운동 카탈로그 시드 — 런지 (`mysql/data.sql` 또는 Flyway 마이그레이션, 기준 좌표 등록 endpoint 호출)~~ | ~~2h~~ | 🗑️ **2026-09-11 제외(①)**. 행은 V2에 있고 분석기가 없음 |
| ~~BE-09 의 DB 컬럼 (`Session.setCount`, `PoseData.setIndex`) — Flyway 마이그레이션~~ | ~~2h~~ | 🗑️ **2026-09-11 제외(①)** |
| BE-06 (Goal 도메인) 시작: `model/member/Goal.java`, `GoalRepository`, `mysql/schema.sql` 컬럼 | 2h | |
| BE-06: `GoalController` + 4 endpoint (POST/GET/PATCH/DELETE) | 3h | |

**끝났을 때**: 런지 데이터를 등록하고, BE-09의 DB 작업을 끝내고, Goal CRUD가 동작합니다.

---

### Week 4: Goal 진행률 자동 갱신 + 플랭크

| 작업 | 예상 | 비고 |
|------|------|------|
| BE-06: `GoalService`에서 진행률 자동 갱신. 세션 종료 콜백(`CompleteAnalysis` 핸들러)에서 관련 Goal의 `currentValue` 증가 | 3h | gRPC 콜백 흐름 변경. [`136f0e6 SessionTimeoutScheduler`](../architecture/ai-backend-monthly-log.md)와 같은 위치 |
| BE-06 단위 테스트: 주간 세션 목표의 진행률 | 2h | |
| ~~운동 카탈로그 시드 — 플랭크 (rep 대신 hold_seconds 의미. 시드 데이터에 운동 종류별 단위 명시)~~ | ~~2h~~ | 🗑️ **2026-09-11 제외(①)** |
| ~~BE-09 + 플랭크 결합 검증 — 플랭크의 "1 rep = 1 hold" 가 set 카운트에서 어떻게 동작하는지 e2e 1회~~ | ~~2h~~ | 🗑️ **2026-09-11 제외(①)** |

**끝났을 때**: Goal 진행률이 실제로 갱신되고, 운동 3종(스쿼트·런지·플랭크)을 모두 등록합니다.

---

### Week 5: 운영 인프라 + 사용자 테스트 준비

| 작업 | 예상 | 비고 |
|------|------|------|
| OP-02 (HTTPS + 도메인): Spring의 reverse proxy 설정, `application.yml`의 server 설정 | 2h | 인프라 담당자가 nginx를 설정하면 백엔드는 cert 경로만 넣음 |
| OP-03 (MySQL 호스트 포트 차단, 운영용 `docker-compose.prod.yml` 작성) | 1h | |
| 사용자 테스트용 초기 데이터 보강: 테스트 계정 5~10개, 운동 목록 확인 | 2h | |
| 백엔드 로깅 보강: gRPC 콜백 실패·LLM 호출 실패·Goal 진행률 갱신 실패를 모두 ERROR로 기록(OP-01 알람과 연결) | 3h | 사용자 테스트 중 원인을 빨리 찾기 위함 |
| Week 6 모집 일정 확정(참여자 5~10명, 동의서 문구) | 1h | |

**끝났을 때**: 외부 사용자가 HTTPS로 접속할 수 있고, 디버깅에 필요한 로그와 알람을 모두 갖춥니다.

---

### Week 6: 1차 사용자 테스트 + 관리자 통계

| 작업 | 예상 | 비고 |
|------|------|------|
| 1차 사용자 테스트(1주간 자유롭게 사용) | 모니터링만 | 알람과 로그를 보면서 급한 문제를 고침 |
| BE-05 (관리자 통계 API 3개): `GET /admin/stats/overview`, `/sessions`, `/exercises` | 4h | 먼저 Member.role 확인(없으면 +1h) |
| BE-05의 `AdminStatsService` + `SessionRepository` 집계 메서드 | 2h | |
| 사용자 테스트 중 급한 수정(예상) | 4h+ | |

**끝났을 때**: 사용자 데이터가 쌓이기 시작해 BE-07/08에 쓸 수 있고, 관리자가 현황을 실시간으로 볼 수 있습니다.

> 위험: 급한 수정이 4h+를 넘으면 BE-05를 Week 7로 미룹니다.

---

### Week 7: 1차 피드백 정리 + BE-07 패턴 분석

| 작업 | 예상 | 비고 |
|------|------|------|
| 1차 테스트 피드백 정리(백엔드 문제 분리) | 2h | |
| 중요한 백엔드 문제 3~5개 수정 | 6h+ | DB 쿼리 성능, gRPC 콜백 누락, Goal 진행률 오류 등 예상 |
| BE-07 (패턴 분석 3 endpoint): `GET /patterns/periodicity`, `/intensity-trend`, `/consistency` | 6h | 단순 통계(요일별 평균, 시간대별 분포) |
| `PatternAnalysisService` + Session 시계열 집계 메서드 | 2h | |

**끝났을 때**: 1차 피드백을 모두 반영하고, 4주치 데이터(Week 3 ~ Week 7)로 의미 있는 패턴 분석 결과를 얻습니다.

---

### Week 8: BE-08 추천 + 전체 확인

| 작업 | 예상 | 비고 |
|------|------|------|
| `decisions/recommendation-algorithm.md` 작성(시연용은 규칙 기반, 이후 LLM/협업필터링으로 바꿀 가능성 기록) | 1h | [[feedback_decision_doc]] 적용 |
| BE-08 (추천 2 endpoint), 규칙 기반: 가장 약한 카테고리 + 최근에 적게 한 운동 추천 | 4h | BE-07의 패턴 분석 결과 사용 |
| `RoutineRecommendationService` + 추천 이유를 한 줄로 만드는 코드 | 2h | "최근 하체 운동이 적어서" 같은 문구 |
| Goal·패턴·추천 전체 e2e 확인: 한 사용자로 처음부터 끝까지 | 3h | |
| Week 7에 남은 수정 | 4h+ | |

**끝났을 때**: 실제 데이터로 패턴과 추천이 동작합니다. 발표에서 강조할 수 있는 부분입니다.

---

### Week 9: 2차 사용자 테스트 + 운영 마무리

| 작업 | 예상 | 비고 |
|------|------|------|
| ~~2차 사용자 테스트 진행 (3~5일, 1차 수정 검증 + 새 기능 검수)~~ | — | 🗑️ **2026-09-11 제외(②)**. 리허설로 대신 |
| ~~2차 발견 백엔드 이슈 처리~~ | ~~6h+~~ | 🗑️ **2026-09-11 제외(②)** |
| DB 백업 절차를 정하고 1회 실행(첫 사용자 데이터 보호) | 2h | `mysqldump` cron + 보관 정책 |
| 백엔드 코드 cleanup: ~~TODO 정리, 미사용 controller/dto 삭제,~~ deprecated `/complete` endpoint를 지울지 검토 | ~~4h~~ → 2h | ✂️ **2026-09-11 축소(③)** |
| ~~Flyway 마이그레이션 일원화 점검 (방학~Week 5 사이 누적된 schema 변경)~~ | ~~2h~~ | 🗑️ **2026-09-11 제외(③)**. V1~V14가 이미 Flyway 기준 |

**끝났을 때**: 발표 시연 전에 기능을 안정화하고, 기존 기능이 그대로 동작하는지 확인합니다.

---

### Week 10: 발표 자료 (백엔드 담당)

| 작업 | 예상 | 비고 |
|------|------|------|
| 최종 보고서: 백엔드 아키텍처 그림, 연동 방식 결정 기록(현재 `architecture/ai-backend-*.md` 통합·요약) | 8h | |
| 발표 PPT: 백엔드 슬라이드(gRPC 연동·인증·신뢰성·Goal/패턴/추천) | 4h | 프론트/AI 슬라이드는 각 담당자가 작성 |
| 시연 영상: 백엔드 API 응답(관리자 화면, 패턴/추천 결과) 캡처·녹화 | 2h | |
| 심사 Q&A 준비: 연동 방식·proto 맞추기·인증 경로 등 자주 나올 질문의 답변 | 2h | |
| 리허설 2회 | 2h | |

**끝났을 때**: 졸업 심사를 마칩니다.

---

## 2. 주차별 목표 요약 (백엔드)

| 주차 끝 | 백엔드 상태 |
|---------|------|
| Week 1 | CI 동작, Flyway 베이스라인 |
| Week 2 | BE-09 proto를 받을 수 있음, 운영 알람 동작 |
| Week 4 | Goal 진행률 자동 갱신, 운동 3종 등록 |
| Week 5 | HTTPS, 로그·알람 완비 |
| Week 6 | 사용자 테스트 1차, BE-05 동작 |
| Week 7 | 1차 피드백 반영, BE-07 패턴 동작 |
| Week 8 | BE-08 추천 동작 (실제 데이터 사용) |
| Week 9 | 2차 테스트 완료, 발표 전 안정화 |
| Week 10 | 졸업 심사 |

---

## 3. 다른 담당자의 작업을 기다려야 하는 부분

백엔드 작업도 AI·프론트·인프라 일정에 영향을 받습니다.

| 주차 | 필요한 작업 | 늦어지면 |
|------|------|--------|
| Week 2 | AI 서버의 proto 변경 | BE-09의 set 필드를 한쪽만 바꾸면 통신 실패 → 같은 주에 함께 머지 |
| Week 3~4 | AI-02 런지·플랭크 분석기 | 종목을 등록해도 실제로 분석할 수 없음 → Week 5까지 늦어지면 발표에서 운동 종류 확장을 보여 주기 어려움 |
| Week 5 | OP-02 nginx/도메인 (인프라 담당자) | HTTPS가 없으면 외부 사용자 테스트 불가 → Week 6 모집 연기 |
| Week 6~7 | 프론트의 새 운동 UI, Goal 화면 | 백엔드 API가 있어도 사용자 테스트에서 쓸 수 없음 → Postman 컬렉션을 만들어 직접 시연하고 확인 |
| Week 8 | 프론트의 패턴·추천 위젯 | 발표에 쓸 화면이 부족함 → JSON 응답을 보기 좋게 정리해 슬라이드에 직접 표시 |

**대응 원칙**: 다른 작업이 늦어져도 백엔드 작업은 계속합니다. API만 동작하면 Postman/Swagger로 발표할 수 있습니다. 다만 사용자 테스트에서 얻는 것은 줄어듭니다.

---

## 4. 위험 (백엔드)

| 위험 | 영향 | 대응 |
|--------|------|------|
| Member에 role/admin 필드가 없음(BE-05를 시작할 때 발견) | Week 6이 1일 지연 | Week 5에 사용자 테스트 데이터를 만들 때 함께 확인하고, 없으면 +1h로 추가 |
| Goal 진행률 자동 갱신이 gRPC 콜백과 충돌(낙관적 락 / `@Version` 문제) | Week 4가 1~2일 지연 | 기존 `SessionTimeoutScheduler`의 방식(낙관적 락 + 재시도)을 그대로 사용 |
| LLM 비용 급증(사용자 테스트 중 BE-03을 세션마다 호출) | 비용 발생 | 세션마다 1회만 호출하고 월 한도 설정. 넘으면 Report를 비워 둠 |
| 급한 수정이 많아짐(Week 6·7·8을 합쳐 14h+ 가능) | BE-07/08 지연 | Week 8의 BE-08을 "단순 카테고리 통계 추천"으로 줄임(2h) |
| Flyway 도입 후 기존 `schema.sql`과 충돌 | Week 1 지연 | Flyway baseline 모드를 쓰고 기존 스키마를 V1로 저장 |
| proto를 바꾼 뒤 AI 서버의 사본 변경이 늦어짐 | Week 2 지연 | proto 변경은 항상 양쪽 동시 PR. 백엔드 작업자가 AI 작업자에게 꼭 알림 |

---

## 5. 작업량 합계 (백엔드만)

| 분야 | 예상 시간 (h) |
|------|------------|
| BE-05·06·07·08 합계 | ~27h |
| BE-09 (proto + DB) | ~6h |
| 운동 목록 데이터 (런지·플랭크) | ~4h |
| 운영 (OP-01·02·03·04·07·08) | ~17h |
| 사용자 테스트 대응 (로깅·초기 데이터·급한 수정 1·2차) | ~18h |
| Goal 진행률 자동 갱신 + 전체 확인 | ~5h |
| 발표 자료 (백엔드 담당) | ~18h |
| 회고·결정 문서·cleanup | ~6h |
| **합계** | **~101h** |

→ 학기 중 백엔드 작업자 1명이 쓸 수 있는 시간을 주당 8h × 10주 = 80h로 보면 **20h가 넘습니다.** Week 1~5에 작업을 집중하고 Week 6부터는 급한 수정과 운영에 시간을 쓰는 편이 안전합니다.

BE-08을 단순하게 줄이고(2h) 발표 자료 일부를 Week 9로 나누면 90h 미만으로 줄어듭니다.

---

## 6. Week 1 안에 정할 것 (백엔드)

| 결정 | 필요한 시점 | 추천 |
|------|------|------|
| ~~분기 H 결정~~ | ~~Week 1~~ | ✅ **H2 (직결) 채택** (2026-05-24, 방학 전에 확정) |
| 분기 I (인증 토큰 전달 방식)를 운영 단계에서 I2로 바꿀 시점 | 사용자 수 N 이상 또는 베타 종료 | 임시로 I1 정적 공유, 운영 전에 I2 검토 |
| AI 작업자와 BE-09 proto 변경 일정 | Week 2 | 같은 주에 같은 PR로 머지 |
| LLM 호출 정책 (1세션 1회 vs 무제한) | Week 5 BE-03 점검 | 1세션 1회 + 월 한도 $20 |
| BE-08 추천 알고리즘 (규칙 기반 vs LLM) | Week 8 | 규칙 기반 (시연에 충분하고 비용 0) |
| BE-04 enum 유지(A) vs 엔티티 전환(B). 1학기에 정하지 못했다면 | Week 6 관리자 UI 작업 때 | A 유지 (B는 영향 범위가 큼) |
| Member.role 필드를 추가할 시점 | Week 5 또는 Week 6 시작 | 사용자 테스트 데이터와 함께 Week 5에 추가 |

---

## 관련 문서
- [`21-task-assignment.md`](./21-task-assignment.md): 전체 작업 목록(스택별, 프론트·AI·인프라 포함)
- [`22-backend-tasks-detail.md`](./22-backend-tasks-detail.md): BE 작업 상세(BE-02~12, BE-01 폐기)
- [`20-feature-roadmap.md`](./20-feature-roadmap.md): PPT 요구사항과 코드 비교
- [`../decisions/ai-backend-coupling.md`](../decisions/ai-backend-coupling.md): 연동 방식 결정 기록
- [`../architecture/ai-backend-monthly-log.md`](../architecture/ai-backend-monthly-log.md): 1학기 연동 작업 기록(회고·보고서 자료)
