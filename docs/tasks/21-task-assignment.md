# 작업 분배표

마지막 업데이트: **2026-08-07** (표 본문을 코드와 비교해 갱신. §0 정정 블록·§3 참조). 최초 작성 2026-05-23
근거: ~~[`20-feature-roadmap.md`](./20-feature-roadmap.md)의 스택별 남은 작업을 사람에게 나눠 줄 수 있는 단위로 쪼갠 결과.~~
　　　→ ⚠️ **2026-08-08**: 근거로 삼은 `20-feature-roadmap.md`는 2026-05-23 이후 갱신하지 않아 **프론트 칸이 모두 틀렸습니다.** 이 문서는 2026-08-07에 코드와 직접 비교해 갱신했으므로 **이 문서가 더 정확합니다.**
　　　백엔드의 남은 일은 [`28-remaining-work-plan.md`](./28-remaining-work-plan.md), AI 서버의 남은 일은 [`30-ai-remaining-work.md`](./30-ai-remaining-work.md)를 기준으로 봅니다.

> 📌 **문서 위쪽 날짜가 2.5개월 전으로 남아 있었습니다**(2026-08-08 정정). 본문은 2026-08-07에 갱신했지만 날짜는 `2026-05-23`이어서 **오래된 문서로 보고 읽지 않을 수 있었습니다.** 이 저장소에서 같은 일이 반복되므로 본문을 고칠 때 날짜도 함께 고쳐야 합니다.

읽는 법:
- **상태**: 📋 대기 / 🚧 진행 중 / ✅ 완료 / 🟦 보류 / 🟥 차단
- **우선**: 🔴 즉시 (시연에 필요) / 🟡 단기 (시연에 추가) / 🟢 장기 / ⚪ 보류
- **추정**: 코드 변경량을 보고 *대략* 잡은 시간(디버깅 시간은 별도)
- **의존성**: 먼저 끝내야 하는 다른 작업

---

## 1. Frontend (React Native)

> 🔴 **2026-08-07 정정.** 이 표는 2026-05-23 기준이라 **모든 항목이 📋(대기)로 남아 있었지만 실제로는 절반 이상을 구현했습니다.** 코드와 비교해 상태를 고치고, 확인한 파일과 심볼을 행마다 적었습니다.

| ID | 작업 | 우선 | 의존성 | 추정 | 담당 | 상태 |
|----|------|-----|--------|------|------|------|
| ~~FE-01~~ | ~~`exerciseService` 신설 (startSession / stopSession)~~ | — | — | — | | ✅ **완료.** `services/`에 `exercisesService`·`aiService`·`reportService`·`memberService`·`preferenceService`·`authService` 7종 |
| ~~FE-02~~ | ~~녹화 버튼 핸들러 — startSession / 종료 호출~~ | — | — | — | | ✅ **완료.** `exercise.tsx:89` `startSession`, `exercisesService`의 세션 종료(`/end`) |
| **FE-03** | `exercise.tsx`의 DEV 패널(수동 syncRate) 제거 | 🟡 | — | 30m | | 📋 **남음.** `exercise.tsx`(당시 355번째 줄)에 `__DEV__ && isRecording` 조건으로 아직 있습니다. `__DEV__` 조건 덕분에 배포본에는 나오지 않으므로 우선순위를 🔴→🟡로 낮춥니다 |
| ~~FE-04~~ | ~~카메라 프레임 캡처·인코딩~~ | — | — | — | | ✅ **완료.** `takePictureAsync`(`exercise.tsx:80`), ~3fps(330ms) |
| ~~FE-05~~ | ~~프레임 송신 → AI `POST /pose` 직결~~ | — | — | — | | ✅ **완료.** `aiService`, `EXPO_PUBLIC_INTERNAL_API_TOKEN` 헤더 |
| **FE-06** | 운동 결과 화면: 종료 후 rep 수·sync_rate·feedback 표시 | 🔴 | — | 4h | | 🔶 **확인 필요.** `report/[id].tsx`가 있지만 세션 종료 직후의 결과 화면과 같은 것인지 확인하지 않았습니다 |
| **FE-07** | TTS 재생: `expo-speech` + `/preferences/tts` + 피드백 템플릿 연결 | 🟡 | **AI-04** | 3h | | 📋 **남음.** `expo-speech`를 쓰는 곳이 없습니다. ⚠️ **AI 서버가 자세 오류를 보내지 않으므로**([`30-ai-remaining-work.md`](./30-ai-remaining-work.md) §1) 지금 만들어도 읽을 내용이 없습니다 |
| **FE-08** | 관절 점 오버레이 | 🟡 | — | 4h | | 📋 |
| ~~FE-09~~ | ~~캘린더 화면 데이터 연동~~ | — | — | — | | ✅ **완료.** `(tabs)/index.tsx`에서 `calendar` 호출 |
| ~~FE-10~~ | ~~주간 통계 화면 연동~~ | — | — | — | | ✅ **완료.** `(tabs)/activity.tsx`에서 `weekly-summary` 호출 |
| **FE-11** | 리포트 상세: worst 구간·이전 기록 비교·자세 분석 차트 | 🟡 | BE-02 | 5~6h | | 🔶 **일부.** `report/[id].tsx`는 있지만 worst 구간, 비교, 차트가 있는지는 확인하지 않았습니다 |
| **FE-12** | 운동 타이머 UI | 🟡 | — | 1h | | 📋 |
| **FE-14** | **세션 재부착 연결**: 앱으로 돌아왔을 때 `GET /sessions/active` → `POST /sessions/{id}/reattach` | 🔴 | — | **추정 없음** | | 📋 **목록에 없던 작업.** 백엔드([#73](https://github.com/Shadowfit/init/pull/73)·[#74](https://github.com/Shadowfit/init/pull/74))와 AI 서버는 끝냈지만 **프론트에서 호출하지 않아 사용자에게는 달라진 것이 없습니다** |
| **FE-15** | **휴식 중 프레임 전송 중단** ([#92](https://github.com/Shadowfit/init/issues/92)) | 🟡 | **AI-03**(세트 경계) | **추정 없음** | | 📋 **목록에 없던 작업.** 프론트에 휴식 개념이 없습니다. 세션마다 MediaPipe 추론을 800~1,350회 낭비합니다 |
| **FE-13** | 관리자 화면: 대시보드·회원 목록·세션 목록 | 🟢 | ~~BE-03~05~~ **완료** | 🔴 **추정 없음** | | 📋 **범위가 바뀌었습니다**(아래) |

소계: 🔴 3개, 🟡 5개, 🟢 1개 / ✅ 완료 6개

### ⚠️ FE-13은 처음 잡은 8h+로 할 수 없습니다

관리자 화면을 **만들기로** 확정했고([`../decisions/admin-page-scope.md`](../decisions/admin-page-scope.md) §8-6), **별도 웹에서 페이지 번호 방식**을 쓰는 것까지 정했습니다. 그래서 기존 추정이 맞지 않습니다.

- 8h+는 **화면 3종(대시보드·카테고리·영상)** 을 기준으로 잡은 시간입니다. 확정한 범위는 **A 회원 목록 · B 세션 목록 · D 대시보드**라 **거의 다른 작업**입니다.
- **별도 웹**이면 React Native 앱과 별개로 **프로젝트 설정부터 새로 해야 합니다.**

→ **지금은 추정한 시간이 없습니다.** [`28-remaining-work-plan.md`](./28-remaining-work-plan.md) §3에도 같은 내용을 적었습니다. 백엔드는 A·B·D를 모두 끝냈고 **프론트만 남았습니다.**

---

## 2. Backend (Spring Boot)

> **작업별 자세한 내용(현재 코드 상태·바꿀 파일·완료 기준·위험)**: [`22-backend-tasks-detail.md`](./22-backend-tasks-detail.md)

| ID | 작업 | 우선 | 의존성 | 추정 | 담당 | 상태 |
|----|------|-----|--------|------|------|------|
| ~~BE-01~~ | ~~(H1 채택 시) `POST /exercises/sessions/{id}/frame` 프록시 endpoint~~ | ⚪ | — | — | | 🗑️ 폐기 (H2 채택, 2026-05-24) |
| BE-02 | worst 구간 선정 서비스 코드 보강: `WorstSectionDto`·`SessionReportResponseDto`를 채우는 메서드 | 🟡 | — | 3h | | 📋 |
| BE-03 | GPT/Claude 리포트 자동 생성: `GptFeedbackService` 작성(env에 `OPENAI_API_KEY`가 이미 있음) | 🟡 | — | 6h | | 📋 |
| BE-04 | 카테고리 관리 CRUD API: `AdminCategoryController` | 🟢 | — | 3h | | 📋 |
| BE-05 | 관리자 대시보드 통계 API: 사용자/세션 집계 | 🟢 | — | 4h | | 📋 |
| BE-06 | 운동 목표 엔티티·CRUD API: `Goal` 도메인 추가 | 🟢 | — | 5h | | 📋 |
| BE-07 | 사용자 운동 패턴 분석 API: 주기성·강도 추세 | 🟢 | 데이터가 쌓인 뒤 | 8h+ | | 📋 |
| BE-08 | 개인화 루틴 추천 API: 알고리즘 설계 필요 | 🟢 | BE-07 | 10h+ | | 📋 |
| BE-09 | 운동 세트 개념 도입: DB 컬럼·DTO·gRPC 메시지 추가([[project_squat_first]]와 협의) | ⚪ | 새 운동을 추가할 때 | 5h | | 🟦 |
| **BE-10** | AI gRPC 헬스체크 + Resilience4j Circuit Breaker (H2 선택에 따라 추가) | ✅ **완료(2026-07-11)** | H2 확정 | 4h | | ✅ |
| **BE-11** | 콜백 PoseData 검증 (H2 선택에 따라 추가) | 🔴 | H2 확정 | 3h | | 📋 |
| **BE-12** | 콜백 처리 Outbox 패턴 (H2 선택에 따라 추가, 운영 신뢰성) | 🟡 | BE-11 | 5h | | 📋 |
| **BE-30** | TTS 피드백 효과 분석 (포트폴리오용, BE-07과 함께 진행) | 🟢 | BE-07, 4주치 데이터 | 4h | | 📋 |

소계: 🔴 2개, 🟡 3개, 🟢 6개, ⚪ 2개 (BE-01 폐기 + BE-09 보류)

---

## 3. AI Server (FastAPI): ~~거의 없음~~ **적지 않음** (2026-08-07 정정)

> 🔴 **이 절의 제목과 전제가 틀렸습니다.** *"거의 없음 / 현재 시연용 동작에는 추가 작업 없음"* 은
> 2026-05-23의 판단이고, 이후 두 가지가 달라졌습니다.
>
> 1. **2학기 계획에서 종목 추가를 Week 3~4로 정했습니다**([`24-semester2-plan.md`](./24-semester2-plan.md)). AI-02는 "새 운동 추가 시점"을 기다리는 일이 아니라 **일정이 정해진 일**이고, AI 작업 중 유일하게 백엔드 진행을 막습니다.
> 2. **남은 AI 작업이 아래 3건뿐인 것도 아닙니다.** 목록에 없던 큰 항목이 더 있습니다(두 번째 표).
>
> 전체 내용과 근거는 [`30-ai-remaining-work.md`](./30-ai-remaining-work.md)(2026-08-07 작성)에 있습니다.
>
> ⚠️ [[feedback_minimize_python_changes]] 정책은 **완화했습니다.** 이제 ai-server를 바꿀 수 있고, 바꾼다고 알린 뒤 필요한 만큼만 고치면 됩니다. *"정책으로 손대지 않음"* 을 이유로 보류할 수 없습니다.

| ID | 작업 | 우선 | 의존성 | 추정 | 담당 | 상태 |
|----|------|-----|--------|------|------|------|
| AI-01 | `ExtractReferenceData` 실제 구현: YouTube 다운로드 + MediaPipe 추출 | 🟡 | AI-02보다 먼저 필요 | 6h | (원작자) | 📋 |
| AI-02 | 런지·플랭크 분석기 추가 | 🟡 | AI-01 · **2학기 Week 3~4** | 운동당 4h+ | (원작자) | 📋 |
| AI-03 | 운동 세트 자동 구분 분석 | 🟡 | BE-09와 협의 · AI-04보다 먼저 필요 | 4h | (원작자) | 📋 |

**목록에 없던 것**([`30-ai-remaining-work.md`](./30-ai-remaining-work.md)에서 확인):

| ID | 작업 | 우선 | 의존성 | 추정 | 상태 |
|----|------|-----|--------|------|------|
| **AI-04** | **자세 오류 분류 + `ReportFeedbackBatch` 전송.** proto, Spring 수신 코드, 초기 데이터가 모두 있지만 AI 서버가 이 RPC를 한 번도 호출하지 않습니다. TTS 피드백 기능 전체가 시연용 가짜 데이터로만 동작합니다 | 🔴 | AI-03(세트 경계) | **추정 없음** | 📋 |
| **AI-05** | **부하 측정 1회.** [`../decisions/ai-load-budget.md`](../decisions/ai-load-budget.md) §5에 계획이 있어 실행만 하면 됩니다. "MediaPipe가 AI CPU 95%+"를 확인할 유일한 측정입니다 | 🟡 | — | **추정 없음** | 📋 |
| **AI-06** | 선택할 수 있는 스타일 기준(reference): [`../decisions/reference-style-and-caching.md`](../decisions/reference-style-and-caching.md) | 🟢 | AI-01 | **추정 없음** | 📋 |

소계: 🔴 1개, 🟡 4개, 🟢 1개. **추정한 것만 18h+**(AI-01 6h + AI-02 8h+ + AI-03 4h)이고, 추정하지 않은 것이 3개입니다.

> 📌 **"AI는 할 일이 적다"고 본 것은 자세히 적지 않았기 때문입니다.** 백엔드는 [`28-remaining-work-plan.md`](./28-remaining-work-plan.md)에 300여 줄로 하위 작업까지 나눠 적었지만 AI는 이 표의 세 줄뿐이었습니다. 또 AI 서버는 구현하지 않은 기능도 **동작하는 것처럼 보입니다.** `ExtractReferenceData`는 `success=True`를 반환하고, 세션 801의 가짜 데이터로 TTS 피드백을 시연할 수 있습니다. 실제 작업량은 백엔드의 남은 일(17~28h)과 비슷합니다.

---

## 4. Infra / Ops: 배포할 때

| ID | 작업 | 우선 | 의존성 | 추정 | 담당 | 상태 |
|----|------|-----|--------|------|------|------|
| OP-01 | A6 운영 알람: Slack 웹훅 + Spring `AlertService` 헬퍼 + 감지 지점 3곳 | 🟢 | 배포 직전 | 3h | | 📋 |
| OP-02 | HTTPS 종료 + 도메인 (`api.shadowfit.com`?) | 🟢 | 도메인 구매 | 2h+ | | 📋 |
| OP-03 | MySQL 호스트 포트 차단 (운영용 `docker-compose` 분리) | 🟢 | — | 1h | | 📋 |
| OP-04 | DB 마이그레이션 도구 (Flyway) 도입 | 🟢 | — | 4h | | 📋 |
| OP-05 | dependabot: frontend npm `audit fix` (axios·@xmldom/xmldom 등) | 🟡 | — | 30m | | 📋 |
| OP-06 | dependabot: ai-server pip 업그레이드, 호환성 확인 필요 (`python-multipart`, `protobuf`) | 🟡 | proto 호환성 확인 | 1~2h | | 📋 |
| OP-07 | CI 도입: GitHub Actions로 PR마다 `./gradlew test` | 🟢 | — | 2h | | 📋 |
| OP-08 | 모니터링: Spring Actuator + Prometheus + Grafana | 🟢 | — | 6h+ | | 📋 |

소계: 🟡 2개, 🟢 6개

---

## 5. 작업 전에 정할 것

장단점은 [`decisions/ai-backend-coupling.md`](../decisions/ai-backend-coupling.md)의 해당 절에 있습니다.

| 결정 | 기다리는 작업 | 상태 |
|------|---------|------|
| ~~**분기 H** 카메라 프레임 송신 경로~~ | ~~BE-01, FE-04, FE-05~~ | ✅ H2 채택 (2026-05-24) |
| **분기 I** 인증 토큰 전달 방식 (H2에 필요) | FE-05, AI 서버 인증 미들웨어, BE-10/11 | ✅ I1 정적 토큰 공유로 임시 결정 (2026-05-24), 운영 단계에서 I2 검토 |
| **분기 B** proto를 한 곳에서 관리 (루트 `proto/`) | (없음, 별도 정리 작업) | B3 또는 B1 유지 |
| **분기 D** AI 세션을 메모리에 둘지 외부에 저장할지 | (서버를 여러 대 쓸 때) | D1 (in-memory) |
| 운영 알람을 받을 곳 (Slack/이메일/SaaS) | OP-01 | A6-CH-1 (Slack 웹훅) |

---

## 6. 시연까지 꼭 필요한 작업 순서

분기 H에서 H2를 고른 뒤의 순서입니다(백엔드 프록시 없음).

```
              [AI 측 인증 미들웨어 추가] ◀── AI 담당자 (H2 부속)
                          │
                          ▼
   [FE-01]────►[FE-02]──►[FE-04]──►[FE-05]──┐
   service     녹화 핸들러   프레임 캡처    AI 직접 송신  │
                                              │
                  ┌───────────────────────►[FE-06]
                  │ (콜백 → DB → 조회)        결과 화면
                  │                              │
              [백엔드 콜백 처리]                  ▼
              (BE-10·11 동시 진행)        ━━━━━━━━━━━━━━
                                         🎯 시연 가능 시점
                                         ━━━━━━━━━━━━━━
```

꼭 필요한 작업은 약 6개(AI 인증 미들웨어 + FE-01·02·04·05·06)이고, BE-10·11을 함께 진행합니다.
**모두 약 15~17시간**입니다. 두 명이 나눠 하면 1주일, 한 명이면 2주로 잡았습니다.

---

## 7. 동시에 진행할 수 있는 작업

| 그룹 | 작업 | 누구 |
|------|------|------|
| A (바로 시작) | FE-01, FE-02, FE-03 | 프론트 1명 |
| A (동시 진행) | BE-02 (worst 구간) | 백엔드 1명 |
| A (동시 진행) | OP-05 (npm audit fix) | DevOps 1명 |
| A (동시 진행) | **AI 서버 인증 미들웨어 (H2에 필요, ~2h)** | AI 담당자 |
| B (FE-01~03 완료 후) | **BE-10 (헬스체크+CB), BE-11 (콜백 검증)**, FE-04 (프레임 캡처) | 나눠서 진행 |
| B (동시 진행) | FE-09, FE-10 (캘린더·통계 화면) | 프론트 2명째 |
| C (B 완료 후) | FE-05 (AI 서버로 직접 전송), FE-06 (결과 화면) | 프론트 |
| C (동시 진행) | BE-03 (GPT 리포트), FE-07 (TTS) | 백엔드 + 프론트 |
| D (시연 직후) | OP-01 (알람), OP-02 (HTTPS), OP-03 (MySQL 차단), **BE-12 (Outbox)** | 인프라 + 백엔드 |

---

## 8. 추천하는 다음 작업 (1주차)

1. ~~**분기 H 결정**~~ ✅ H2 확정 (`decisions §11` 결정 기록)
2. **AI 담당자에게 H2 결정과 인증 미들웨어 작업 알리기** (분기 I1 임시 결정)
3. **FE-01·02·03 + BE-10·11 함께 진행**
4. **FE-04·FE-05·FE-06을 순서대로 마무리**
5. **수동 e2e 1회** ([`18-testing-guide.md`](../18-testing-guide.md) §8)
6. 시연할 수 있게 되면 🟡 작업 나누기

---

## 관련 문서
- [`20-feature-roadmap.md`](./20-feature-roadmap.md): PPT 요구사항과 코드 비교
- [`decisions/ai-backend-coupling.md`](../decisions/ai-backend-coupling.md): 아직 정하지 않은 분기의 장단점
- [`18-testing-guide.md`](../18-testing-guide.md) §8: 수동 e2e 방법
- [`architecture/ai-backend-integration.md`](../architecture/ai-backend-integration.md): AI 서버 연동 현황
