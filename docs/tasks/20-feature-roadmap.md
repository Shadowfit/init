# 기능 로드맵: 요구사항과 코드 비교

> ## 🔴 이 문서는 2.5개월 전 내용입니다. 특히 «Frontend» 칸이 대부분 틀렸습니다 (2026-08-08 확인)
>
> 아래 표는 2026-05-23 기준이라 프론트 칸에 대부분 **🟥 호출 없음**이라고 적혀 있습니다. **지금은 API를 호출합니다.**
>
> | 이 문서의 내용 | 2026-08-08 실제 |
> |---|---|
> | 운동 시작: 🟥 호출 없음 | ✅ `frontend/app/(tabs)/exercise.tsx:89`에서 `exercisesService.startSession` 호출 |
> | 운동 중단: 🟥 호출 없음 | ✅ 같은 파일 `:102`에서 `endSession` 호출. **앱과 서버가 같은 주소를 씁니다**: `PATCH /sessions/{id}/end`(`SessionController.java:57` ↔ `exercisesService.ts:23`, 여러 번 호출해도 200). 🔴 **틀린 쪽은 문서였습니다.** 표에 적힌 `PUT /exercises/sessions/{id}/stop`은 **2026-05-26 ET-H 결정에 따라 삭제**했습니다([`../decisions/session-end-trigger.md`](../decisions/session-end-trigger.md)). [`../07-api-design.md`](../07-api-design.md)에도 같은 오류가 있어 함께 고쳤습니다 |
> | 프레임 전송: 🟥 카메라 프레임 송신 X | ✅ `exercise.tsx:175`에서 `aiService.detectPose` 호출(AI 서버 직접 호출, 분기 H2). 🔴 이 경로에 [#134](https://github.com/Shadowfit/init/issues/134) 결함이 있습니다 |
> | 결과 표시: 🟥 표시 X | ✅ `frontend/app/report/[id].tsx` 있음 |
> | 데이터 계층(`services/`·`types/`) | ✅ **7개 모두 있음.** [`../handoff/frontend-data-layer.md`](../handoff/frontend-data-layer.md) 완료 |
> | 관리자 페이지 «대부분 미구현»(§1-4) | ✅ **백엔드는 끝났습니다**(2026-08-08). 관리자 **프론트**는 시작 전입니다. [`28-remaining-work-plan.md`](./28-remaining-work-plan.md) §3 |
>
> **아직 맞는 내용**(확인함):
> - **개인화 TTS 음성 안내 🟥**: `expo-speech`와 `Speech.speak`를 쓰는 코드가 0건입니다. **AI 서버도 데이터를 보내지 않습니다**(`ReportFeedbackBatch` 미호출, [`../handoff/ai-tts-feedback-batch.md`](../handoff/ai-tts-feedback-batch.md)).
> - **운동 세트 자동 구분 🟥**: 스키마에 세트 개념이 없습니다. 📌 다만 `SetSummaryFormatter.java:14`에서 `FIXED_SET_COUNT = 1`로 고정해 **"1세트 x N회"** 문구를 만들므로 화면에는 세트가 있는 것처럼 보입니다.
> - **세션 생명주기 처리 🟥**: 이탈과 재부착 처리가 프론트에 없습니다([`../handoff/frontend-session-lifecycle.md`](../handoff/frontend-session-lifecycle.md), `reattach` 호출 0건).
>
> ⚠️ **모든 항목을 다시 확인하지는 않았습니다.** 위 표에는 프론트 칸 중 **분명히 달라진 것**만 적었습니다. 캘린더, 주간 요약, 관절 오버레이, 타이머 등은 화면 파일이 있는지만 봤고 **API 연결 여부는 확인하지 않았습니다.** 이 문서로 "남은 일"을 세면 실제보다 많아집니다.
>
> 📌 **이 문서를 근거로 쓴 문서도 오래됐습니다**: [`21-task-assignment.md`](./21-task-assignment.md)(2026-08-08 일부 갱신) · [`22-backend-tasks-detail.md`](./22-backend-tasks-detail.md) · [`24-semester2-plan.md`](./24-semester2-plan.md). 백엔드의 남은 일은 **[`28-remaining-work-plan.md`](./28-remaining-work-plan.md)**, AI 서버의 남은 일은 [`30-ai-remaining-work.md`](./30-ai-remaining-work.md)를 기준으로 봅니다.

마지막 업데이트: 2026-05-23 (⚠️ **2026-08-08**에는 상태만 확인했고 표 본문은 고치지 않음)
근거: 발표 자료 *요구사항 정의*(HO-PT 6쪽) + 당시 코드 상태
목적: PPT의 검정/회색 표시와 실제 구현 상태를 비교하고, **스택별로 남은 일**을 정리합니다.

읽는 법:
- ✅ = 코드가 동작하고 서로 연결되는 것까지 확인함
- 🟨 = 일부 구현(보통 한쪽 스택만)
- 🟥 = 구현 전

---

## 1. 요구사항과 코드 비교

### 1-1. 회원 / 인증 · 온보딩 · 마이페이지 (PPT 굵은 검정 = 구현됨)

| PPT 기능 | Backend | Frontend | 종합 |
|---------|---------|---------|------|
| 회원가입 | `POST /member/signup` | `services/authService.ts:16` | ✅ |
| 로그인 | `POST /member/login` (JWT 발급) | `services/authService.ts:12` | ✅ |
| 온보딩 설정 | `PATCH /member/onboarding/{email}` | `(onboarding)/index.tsx` | ✅ |
| 온보딩 조회 | `GET /member/onboarding/{email}` | 마이페이지 화면 | ✅ |
| 온보딩 수정 | 위와 동일 (PATCH) | 동일 | ✅ |

→ **PPT 표시대로 모두 구현했습니다.**

### 1-2. 실시간 운동 및 AI 운동 분석 (혼합)

| PPT 기능 | PPT 표시 | Backend | AI | Frontend | 남은 작업 |
|---------|---------|---------|-----|---------|---------|
| 운동 시작 기능 | 검정 | `POST /exercises/sessions` ✅ | `StartAnalysis` 수신 ✅ | 🟥 호출 없음 (`exercise.tsx`) | 프론트: `services/exerciseService.ts`를 만들고 녹화 버튼에 연결 |
| 운동 중단 기능 | 검정 | `PUT /exercises/sessions/{id}/stop` ✅ | `StopAnalysis` 수신 ✅ | 🟥 호출 없음 | 프론트: 종료 버튼에 연결 |
| 운동 횟수 자동 측정 | 검정 | gRPC 수신 OK | `StreamingSquatAnalyzer.rep_count` ✅ | 🟥 카메라 프레임을 보내지 않음 | 프론트: `POST /pose`로 전송(분기 H 결정 후) |
| 운동 구간별 자세 분석 | 검정 | `pose_data.sync_rate/feedback_message` ✅ | rep마다 sync_rate 계산 ✅ | 🟥 표시 안 함 | 프론트: 결과 화면 |
| 실시간 운동 데이터 전송 | 회색 | `SavePoseDataBatch` 수신 + DB 저장 ✅ | rep이 끝나면 자동 전송 ✅ (`pose.py:116`) | 🟥 프레임을 보내지 않음 | 프론트: 위와 같음 |
| AI 분석 서버 연동 | 회색 | gRPC + 인증 ✅ | gRPC 서버·콜백 ✅ | 🟥 호출하는 곳 없음 | 프론트에서 운동 API를 호출하면 연결됨 |
| 개인화 TTS 피드백 | 회색 | `/preferences/tts` GET/PATCH ✅, `feedback-templates` ✅ | rep마다 `feedback_message` 생성 ✅ | 🟥 기기에서 TTS 재생 안 함 | 프론트: `expo-speech` + 문구 연결 |
| 관절 색깔 시각화 | 회색 | — | landmarks 좌표 반환 ✅ | 🟨 sync_rate 색상만 표시 (`exercise.tsx:32`) | 프론트: 관절 점 오버레이 |
| 운동 자세 유사도 분석 | 회색 | — | DTW (`dtw_calculator.py`) ✅ | 🟥 결과 표시 안 함 | 프론트: sync_rate 표시 + 차트 |
| 운동 세트 자동 구분 | 회색 | 🟥 스키마에 세트 개념 없음 | 🟥 분석기에 세트 구분 없음 | 🟥 | **새 스키마 컬럼 + 분석 코드 + UI** (큰 작업) |
| 운동 타이머 기능 | 회색 | start_time/end_time ✅ | — | 🟥 타이머 UI 없음 | 프론트: 진행 중 타이머 |
| 운동 데이터 저장 | 회색 | `pose_data` 테이블 ✅ | 자동 전송 ✅ | 🟥 프레임을 보내지 않음 | 프론트: 프레임 전송 |
| 운동 완료 결과 전송 | 회색 | `CompleteAnalysis` 수신 → 세션 갱신 ✅ | `_send_complete_analysis` ✅ | 🟥 결과 화면 없음 | 프론트: 종료 후 결과 보기 |
| 사용자 운동 패턴 분석 | 회색 | 🟥 | — | 🟥 | **백엔드 분석 코드 + UI 새로 작성** |

### 1-3. 운동 리포트 (혼합)

| PPT 기능 | PPT 표시 | Backend | Frontend | 남은 작업 |
|---------|---------|---------|---------|---------|
| 메인 캘린더 대시보드 | 검정 | `SessionService.getCalendarMain` ✅ | 🟨 화면 틀이 있을 수 있음(확인 필요) | 프론트: 데이터 연결 |
| 주간 운동 요약 통계 | 검정 | `SessionService.getWeeklyActivity` ✅ | 🟨 위와 같음 | 프론트: 데이터 연결 |
| 실시간 자세 피드백 | 회색 | feedback_message 컬럼 + AI가 rep마다 생성 ✅ | 🟥 표시 안 함 | 프론트: 실시간 자막/TTS |
| 이전 운동 기록 비교 | 회색 | `Report.comparison_with_previous` JSON ✅ | 🟥 비교 화면 없음 | 프론트: 차트·표 |
| 운동 worst 구간 선정 | 회색 | `WorstSectionDto`, `SessionReportResponseDto`는 있음. 값을 채우는 서비스 코드는 확인 필요 | 🟥 표시 안 함 | 백엔드 코드 보강 + 프론트 차트 |
| AI 리포트 자동 생성 | 회색 | 🟥 (`OpenAI_API_KEY` env만 있고 GPT 호출 코드 없음) | 🟥 | 백엔드: `GptFeedbackService` 작성(Anthropic Claude API 또는 OpenAI) |
| 데이터 기반 개인화 루틴 추천 | 회색 | 🟥 | 🟥 | **큰 작업.** 데이터 분석 + 추천 알고리즘 |
| 운동 목표 달성현황 | 회색 | 🟥 (목표 엔티티 없음) | 🟥 | 새 스키마 + UI |

### 1-4. 관리자 페이지 (대부분 구현 전)

| PPT 기능 | Backend | Frontend | 남은 작업 |
|---------|---------|---------|---------|
| 관리자 대시보드 | 🟨 `AdminExerciseController` 일부 (`PATCH /admin/exercises/{id}/thresholds`) | 🟥 화면 없음 | 통계 API + 관리자 화면 |
| 카테고리 관리 | 🟨 `ExerciseCategory` enum은 있고 관리 API는 없음 | 🟥 | CRUD API + 화면 |
| 운동 영상 관리 | 🟨 `POST /exercises/{id}/reference?youtubeUrl=` (등록만) | 🟥 운영자 화면 없음 | 화면, 삭제, 재등록 등 |

---

## 2. 스택별 남은 작업

### 2-1. Frontend (React Native): 🔴 남은 일이 가장 많음

`frontend/services/authService.ts`는 회원 API 4개만 호출합니다. 운동, 리포트, 관리자 API를 호출하는 코드는 0개입니다. `exercise.tsx:190`에는 "AI 서버 연동 전 테스트용"이라는 주석이 있습니다.

| 우선 | 항목 | 비고 |
|------|------|------|
| 🔴 | `services/exerciseService.ts` 작성(운동 시작·종료·세션 조회) | 분기 H와 관계없이 바로 가능 |
| 🔴 | 카메라 프레임 전송(`POST /pose` 또는 백엔드 프록시) | 분기 H 결정 후. [`decisions/ai-backend-coupling.md`](../decisions/ai-backend-coupling.md) §5-β |
| 🔴 | 운동 결과 화면(rep 수·sync_rate·feedback) | 종료 후 화면 |
| 🟡 | TTS 재생(`expo-speech`) | `/preferences/tts` + `/feedback-templates` 사용 |
| 🟡 | 관절 점 오버레이 | AI가 응답한 landmarks 사용 |
| 🟡 | 캘린더·주간 통계 화면에 데이터 연결 | API는 이미 있음 |
| 🟢 | 리포트 화면(worst 구간·이전 기록 비교·자세 분석) | 백엔드 일부를 끝낸 뒤 |
| 🟢 | 관리자 화면(대시보드·카테고리·영상) | 백엔드 API를 끝낸 뒤 |

### 2-2. Backend (Spring): 🟡 일부 새로 개발

**이미 끝낸 것**: AI 서버 연동, 세션, 동시성, 중복 요청 처리, 인증, DB. PR #11에서 자동 테스트까지 확인했습니다.

| 우선 | 항목 | 비고 |
|------|------|------|
| 🟡 | 백엔드 프록시 `POST /exercises/sessions/{id}/frame` | 분기 H1을 고르면 필요. WebClient로 AI `/pose`에 전달 |
| 🟡 | GPT/Claude 연동(`GptFeedbackService`) | AI 리포트 자동 생성. `OPENAI_API_KEY` env는 이미 있음 |
| 🟡 | worst 구간 선정 코드 보강 | DTO는 있고, 값을 채우는 서비스 메서드는 확인 필요 |
| 🟢 | 운동 목표 엔티티·API(`GoalController`) | 새 도메인 |
| 🟢 | 카테고리 관리 CRUD | 운영자용 |
| 🟢 | 사용자 운동 패턴 분석 API | 큰 작업 |
| 🟢 | 데이터 기반 개인화 루틴 추천 | 가장 큰 작업. 알고리즘 설계 필요 |
| ⚪ | 운동 세트 개념 도입 | DB 컬럼·DTO 추가, 분석기 담당자와 협의. [[project_squat_first]]와 함께 뒤로 미룸 |

### 2-3. AI Server (FastAPI): 🟢 변경 최소화 (정책)

[[feedback_minimize_python_changes]]에 따라 거의 바꾸지 않습니다.

| 우선 | 항목 | 비고 |
|------|------|------|
| 🟢 | (필요하면) `ExtractReferenceData` 실제 구현 | 새 운동을 추가할 때 함께 진행. 지금은 `UNIMPLEMENTED` 응답. [[project_squat_first]]에 따라 보류 |
| ⚪ | 런지·플랭크 분석기 추가 | 위와 같은 시점 |
| ⚪ | 운동 세트 자동 구분 | DB 스키마 결정 후 |

**지금은 바꿀 것이 거의 없습니다.** 연동, 신뢰성, thread-safety는 c7657f1에서 끝냈습니다.

### 2-4. Infra / Ops: 🟢 배포할 때

| 우선 | 항목 | 위치 |
|------|------|------|
| 🟢 | A6 운영 알람(Slack 웹훅 + Spring 헬퍼) | [`decisions/ai-backend-coupling.md`](../decisions/ai-backend-coupling.md) §4 |
| 🟢 | HTTPS 종료 + 도메인 | [`19-deployment.md`](../19-deployment.md) TODO |
| 🟢 | MySQL 호스트 포트 차단(운영용) | 위와 같음 |
| 🟢 | DB 마이그레이션 도구(Flyway 등) | 위와 같음 |
| 🟢 | dependabot 취약점 처리 | frontend npm은 바로 `audit fix`, ai-server pip은 호환성을 확인하며 진행 |

---

## 3. 졸업 시연까지의 우선순위

시연 내용은 사용자가 카메라를 켜고 스쿼트 5개를 하면 실시간으로 자세를 분석하고, 끝난 뒤 통계와 리포트를 보여 주는 것으로 가정했습니다.

### 🔴 즉시 (시연에 꼭 필요)

아래 5개가 없으면 시연할 수 없습니다.

1. **프론트에서 운동 시작/종료 API 호출**: `services/exerciseService.ts`를 만들어 `exercise.tsx`의 녹화 버튼에 연결
2. **분기 H 결정**([`decisions §5-β`](../decisions/ai-backend-coupling.md)): 카메라 프레임을 어디로 보낼지. H1(백엔드 프록시) 추천
3. **백엔드 프록시 `POST /exercises/sessions/{id}/frame`**: H1을 고르면 필요
4. **프론트에서 카메라 프레임 전송**: H1 endpoint 호출
5. **운동 결과 화면**: 종료 후 rep·sync_rate·feedback 표시

→ 5개를 끝내면 처음부터 끝까지 시연할 수 있습니다. 나머지 회색 항목은 여유가 있을 때 합니다.

### 🟡 단기 (시연에 더할 것)

- 캘린더·주간 통계 화면에 데이터 연결
- TTS 재생(피드백 문구 읽기)
- 관절 점 오버레이
- worst 구간 차트
- GPT/Claude AI 리포트(졸업작품에서 강조할 기능)

### 🟢 장기 (운영 직전과 이후)

- A6 운영 알람, HTTPS, MySQL 포트 차단, DB 마이그레이션 도구
- 관리자 화면
- 운동 목표·달성 현황
- 사용자 운동 패턴 분석, 개인화 루틴 추천

### ⚪ 보류 (스쿼트 외 운동을 추가할 때)

- 런지·플랭크 분석기
- `ExtractReferenceData` 실제 구현
- 운동 세트 자동 구분

---

## 4. 작업 순서와 의존성

```
┌─────────────────────────────────────────────────────────────┐
│ 분기 H 결정 (카메라 프레임 송신 경로)                          │
│  └─ H1 채택 ──► 백엔드 프록시 endpoint 신설                   │
└─────────────────────────┬───────────────────────────────────┘
                          ▼
┌─────────────────────────────────────────────────────────────┐
│ 프론트 services/exerciseService.ts 신설                      │
│  ├─ startSession()  POST /exercises/sessions                │
│  ├─ stopSession()   PUT  /exercises/sessions/{id}/stop      │
│  └─ sendFrame()     POST /exercises/sessions/{id}/frame    │ (H1 경로)
└─────────────────────────┬───────────────────────────────────┘
                          ▼
┌─────────────────────────────────────────────────────────────┐
│ exercise.tsx 의 녹화 버튼·카메라 프레임 콜백 연결              │
│  └─ DEV 패널 (수동 syncRate) 제거                            │
└─────────────────────────┬───────────────────────────────────┘
                          ▼
┌─────────────────────────────────────────────────────────────┐
│ 시연 한 사이클 완성: 카메라 → AI 분석 → DB 영속화 → 결과 화면   │
│  (이때부터 실증 e2e 가능 — 18-testing-guide §8)              │
└─────────────────────────────────────────────────────────────┘
```

---

## 관련 문서
- [`REQUIREMENTS.md`](../REQUIREMENTS.md): 코드 기준 도메인별 요구사항
- [`architecture/ai-backend-integration.md`](../architecture/ai-backend-integration.md): AI 서버 연동 현황
- [`decisions/ai-backend-coupling.md`](../decisions/ai-backend-coupling.md): 아직 정하지 않은 분기(H 포함)
- [`18-testing-guide.md`](../18-testing-guide.md) §8: 시연 전체 과정 확인 방법
- [`19-deployment.md`](../19-deployment.md): 배포 TODO
