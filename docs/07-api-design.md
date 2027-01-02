# API 설계

모든 REST API의 요청·응답 형식은 [`api/openapi.json`](../api/openapi.json)이 기준입니다. 이 문서는 자주 쓰는 API와 형식만 보고는 알기 어려운 규칙을 설명합니다.

- 개발 서버: `http://localhost:8080`
- Swagger: `http://localhost:8080/swagger-ui.html` (개발 환경에서만 열림)
- 경로 앞에 공통 접두사를 붙이지 않습니다.

## 공통 규칙

### 인증

```http
Authorization: Bearer {accessToken}
```

access 토큰은 30분, refresh 토큰은 7일 동안 유효합니다. 로그인·가입·토큰 재발급은 토큰 없이 부를 수 있습니다. `/admin/*`은 관리자만 쓸 수 있습니다.

### 응답

성공하면 DTO를 그대로 돌려줍니다. 별도의 `data` 필드로 감싸지 않습니다. 실패하면 401·403·429를 포함해 모두 다음 형식입니다.

```json
{
  "status": 400,
  "code": "C001",
  "message": "email: 올바른 형식의 이메일 주소여야 합니다",
  "timestamp": "2026-09-23T14:30:00"
}
```

앱은 `code`로 오류를 구분합니다. 전체 코드는 [에러 코드](./17-error-codes.md)에 있습니다.

## 회원

| API | 설명 |
|---|---|
| `POST /member/signup` | 회원가입 |
| `POST /member/login` | 로그인 |
| `POST /member/reissue` | 토큰 재발급 |
| `POST /member/oauth/login` | 구글·카카오 로그인. 처음이면 `SIGNUP_REQUIRED`, 같은 이메일의 계정이 있으면 `LINK_REQUIRED` |
| `POST /member/oauth/signup` | 소셜 첫 가입. 닉네임·생년월일·약관 동의를 받음 |
| `POST /member/oauth/link` | 비밀번호를 확인한 뒤 기존 계정에 소셜 연결 |
| `POST /member/password/reset-request` | 비밀번호 재설정 코드를 메일로 요청 |
| `POST /member/password/reset` | 코드로 비밀번호 변경. 모든 기기에서 로그아웃 |
| `POST /member/logout` | 로그아웃 |
| `GET /member/onboarding/{email}` | 회원 정보 조회 |
| `PATCH /member/onboarding/{email}` | 키·몸무게·운동 수준·페르소나 수정 |
| `GET /member/consents` | 약관 동의 현황 |
| `POST /member/consents` | 약관 동의 저장 |
| `DELETE /member/consents/health-info` | 건강정보 동의 거두기. 키·몸무게·운동 수준과 지난 칼로리를 지움 |
| `DELETE /member/consents/usage-analytics` | 이용 기록 수집 동의 거두기. 모은 기록을 바로 지움 |
| `POST /app-events` | 모아 둔 앱 이벤트 보내기. 한 번에 50개, 같은 `eventId`는 한 번만 저장. 동의하지 않은 회원의 것은 버리고 204 ([설계](./decisions/app-usage-events.md)) |
| `DELETE /member/{email}` | 회원 탈퇴 |

```json
// POST /member/signup
{
  "email": "user@example.com",
  "password": "password123",
  "username": "홈트초보",
  "sex": "NONE",
  "birthDate": "2000-01-31",
  "consents": [{ "type": "TERMS", "version": "v1" }]
}

// POST /member/login 응답
{ "accessToken": "eyJhbGci...", "refreshToken": "eyJhbGci...", "role": "USER" }
```

`birthDate`는 만 14세 이상인지 확인하는 데만 쓰고 저장하지 않습니다. 14세 미만이면 400(`U012`)입니다.

가입할 때 관리자 권한을 요청해도 서버는 일반 회원으로 저장합니다. `GET /member/consents`의 `missing`에는 아직 동의하지 않은 가입 필수 약관이 들어갑니다. 커뮤니티 이용 규칙(`COMMUNITY`)은 가입 필수가 아니어서 `missing`에 넣지 않고, 앱이 모임에 처음 들어갈 때 받습니다. 동의를 강제하도록 설정하면 이 동의 없이 모임을 만들거나 가입·공유·응원할 때 403(`U010`)입니다.

정지된 회원의 로그인·재발급·API 요청은 모두 403(`A009`)이며, `message`에 언제까지인지 들어 있습니다.

## 운동

| API | 설명 |
|---|---|
| `GET /exercises` | 운동 종목 목록 |
| `POST /exercises/sessions` | 운동 시작 |
| `GET /sessions/active` | 진행 중인 운동 조회 |
| `POST /sessions/{sessionId}/reattach` | 진행 중인 운동 이어하기 |
| `PATCH /sessions/{sessionId}/end` | 운동 종료 |
| `DELETE /sessions/{sessionId}` | 운동 기록 삭제 |
| `GET /exercises/{exerciseId}/feedback-templates` | 음성 안내 문구 |
| `GET /sessions/{sessionId}/feedbacks` | 운동 중 감지한 자세 결함 |
| `GET /sessions/{sessionId}/feedback-summary` | 자세 결함 종류별 집계 |
| `GET /recommendations/next-session` | 다음 운동의 난이도·횟수·휴식 시간 추천 |

### POST /exercises/sessions

```json
// 요청
{
  "exerciseId": 1,
  "targetRepsPerSet": 12,
  "targetSets": 3,
  "depthMode": "FULL"
}

// 응답 202
{
  "sessionId": 42,
  "exerciseId": 1,
  "startTime": "2026-03-30T14:00:00",
  "status": "IN_PROGRESS",
  "sessionNonce": "...",
  "aiWorkerIndex": 0,
  "targetRepsPerSet": 12,
  "targetSets": 3,
  "syncGoodThreshold": 80.0,
  "syncWarnThreshold": 60.0
}
```

- `exerciseId`만 필수입니다. `targetRepsPerSet`을 비우면 추천 API와 같은 방식으로 정하고, `targetSets`를 비우면 세트 수를 제한하지 않습니다.
- 세션을 시작한 뒤에는 목표 횟수를 바꿀 수 없습니다. 이미 저장한 회차의 세트 번호가 달라지기 때문입니다.
- 서버는 세션을 저장하고 바로 응답합니다. AI 서버에는 그 뒤에 분석 시작을 요청합니다.
- 앱은 AI 서버에 관절 좌표를 보낼 때 `sessionNonce`와 `aiWorkerIndex`를 함께 보냅니다.
- AI 분석을 지원하지 않는 종목이면 `W007`을 돌려줍니다.
- 싱크로율이 `syncGoodThreshold` 이상이면 정석, `syncWarnThreshold` 이상이면 교정 필요, 그보다 낮으면 위험입니다. AI 서버도 같은 값을 씁니다.

### POST /sessions/{sessionId}/reattach

AI 서버가 다시 시작되면 메모리에 있던 분석 상태가 사라집니다. DB에 저장한 횟수로 분석을 다시 준비합니다.

```json
// 응답 200
{
  "sessionId": 42,
  "restoredRepCount": 7,
  "restoredRejectedCount": 2,
  "alreadyActive": false,
  "analyzerStateReset": true,
  "message": "7회까지 이어서 진행합니다. 자세 판정이 잠시 흔들릴 수 있습니다.",
  "sessionNonce": "...",
  "aiWorkerIndex": 0,
  "syncGoodThreshold": 80.0,
  "syncWarnThreshold": 60.0
}
```

AI 서버에 상태가 남아 있으면 `alreadyActive`가 `true`이고 남아 있던 상태를 그대로 씁니다. AI 서버에 연결하지 못하면 503을 돌려주고 세션은 그대로 둡니다. 설계 과정은 [세션 이어하기](./decisions/session-resume-and-ai-state.md)에 있습니다.

### PATCH /sessions/{sessionId}/end

요청 본문은 생략할 수 있습니다. 앱은 `framesMade`, `framesDiscarded`, `framesUncertain`을 보내고, 서버는 프레임이 빠졌는지 비교할 때만 씁니다. 숫자가 맞지 않으면 버리고 종료는 그대로 합니다.

본문 없이 200을 돌려줍니다. 이미 끝난 세션을 다시 종료해도 200이고, 다른 사람의 세션이면 403입니다.

1. Spring이 종료 시각과 AI 서버에 보낼 메시지를 한 트랜잭션에 저장합니다.
2. `OutboxPublisher`가 AI 서버에 `StopAnalysis`를 보냅니다.
3. AI 서버가 `CompleteAnalysis`로 완료를 알립니다.
4. Spring이 DB에 저장된 회차로 횟수와 점수를 계산하고 세션을 `COMPLETED`로 바꿉니다.

앱은 세션 리포트를 다시 조회해 결과를 확인합니다. 예전에는 앱이 직접 결과를 보내는 API도 있었지만, 다른 사람의 세션을 끝낼 수 있고 AI 결과와 어긋날 수 있어 삭제했습니다.

## 기록과 리포트

평균 싱크로율, 완료 횟수, 운동 시간처럼 여러 API에 나오는 숫자의 뜻과 식은 [지표 정의](./53-metric-definitions.md)에 있습니다.

| API | 설명 |
|---|---|
| `GET /reports/calendar?year=&month=` | 월별 운동 기록 |
| `GET /reports/daily?date=` | 특정 날짜의 운동 목록과 메모 |
| `POST /reports/daily-logs` | 메모·기분 저장 |
| `GET /reports/session/{sessionId}` | 세션 리포트 |
| `GET /reports/weekly-summary` | 이번 주 요약 |
| `GET /reports/weekly-report?week=` | 끝난 주의 리포트와 AI 총평 |
| `GET /patterns/consistency` | 연속 운동일과 빠진 날 |
| `GET /patterns/periodicity` | 요일·시간대별 운동 횟수 |
| `GET /patterns/intensity-trend` | 주간 운동 강도 변화 |
| `GET·POST /goals` / `PATCH·DELETE /goals/{goalId}` | 주간 목표 조회·등록·수정·삭제 |
| `GET·PATCH /preferences/tts` | 음성 안내 사용 여부와 속도(0.5~2.0) |

### GET /reports/session/{sessionId}

아래는 주요 필드만 적은 예시입니다.

```json
{
  "sessionId": 42,
  "exerciseName": "스쿼트",
  "avgSyncRate": 62.0,
  "totalReps": 1,
  "rejectedReps": 1,
  "rejectedRepsByReason": { "DEPTH_NOT_CONFIRMED": 1 },
  "workoutMinutes": 3,
  "caloriesBurned": 10,
  "comparisonWithPrevious": { "syncRateDiff": 5, "workoutMinutesDiff": -2, "caloriesDiff": 3 },
  "repTrend": [
    { "repNumber": 1, "syncRate": 82.5, "timestampSec": 5.2, "counted": true, "attemptNumber": null, "rejectReason": null },
    { "repNumber": null, "syncRate": 41.5, "timestampSec": 9.4, "counted": false, "attemptNumber": 1, "rejectReason": "DEPTH_NOT_CONFIRMED" }
  ],
  "squatDepthAnalysis": {
    "depthMode": "FULL",
    "depthScore": 32,
    "depthGrade": "POOR",
    "targetKneeDeg": 76.2
  },
  "sets": [
    { "setNo": 1, "reps": 1, "avgSyncRate": 82.5, "startedSec": 3.2, "endedSec": 7.0 }
  ]
}
```

**인정하지 않은 시도**는 앉았다 일어났지만 기준에 못 미쳐 횟수로 세지 않은 동작입니다.

- `totalReps`와 `sets`에는 넣지 않습니다.
- `avgSyncRate`, `repTrend`, 깊이·상체 기울기 점수에는 넣습니다. 인정한 회차만 평균 내면 잘못된 동작이 리포트에 드러나지 않기 때문입니다.
- `repTrend`에서는 `counted`가 `false`이고 `repNumber`가 `null`입니다. 대신 `attemptNumber`로 구분합니다.
- 런지는 인정하지 않은 시도를 기록하지 않습니다.

판단한 이유는 [횟수와 점수의 기준](./decisions/counted-reps-vs-scored-attempts.md)에 있습니다.

**칼로리**는 AI 서버가 체중을 모르기 때문에 Spring이 계산합니다.

```text
kcal = MET 3.0 × 3.5 × 체중(kg) ÷ 200 × 운동 시간(분)
```

MET 3.0은 2024 Adult Compendium의 02056(맨몸 저항 운동) 값입니다. 체중을 입력하지 않았으면 0이 아니라 `null`입니다. 비교할 두 기록 중 하나라도 `null`이면 차이도 `null`입니다.

**스쿼트 깊이**는 시범 자세의 가장 작은 무릎 각도에 5°를 더한 값을 목표로 합니다. 회차 점수는 `max(0, round(100 − 4 × max(0, 최저 무릎각 − 목표)))`로 계산합니다. 리포트는 세션이 끝날 때 저장하므로 나중에 기준을 바꿔도 지난 리포트의 점수는 바뀌지 않습니다.

### GET /reports/weekly-summary

오늘이 속한 월요일부터 일요일까지 집계합니다. 날짜는 받지 않습니다. 운동 기록이 없어도 빈 집계와 안내 문장을 200으로 돌려줍니다.

`totalWorkouts`·`totalMinutes`·`totalCalories`·`dailyLogs`와 `summary`는 모두 측정된 완료 세션만 셉니다. 오늘 시작한 세션 중 진행 중이거나 실패했거나 측정되지 않은 것은 `todayDetails`에만 나옵니다.

### GET /reports/weekly-report

`week`에는 조회할 주에 포함된 날짜를 넣습니다. 비우면 지난주입니다. 이번 주나 미래의 주는 400(`R002`)입니다.

| 필드 | 내용 |
|---|---|
| `periodStart` / `periodEnd` | 월요일 / 다음 월요일(포함하지 않음) |
| `summary` | 서버가 계산한 주간 요약. 항상 있음 |
| `aiSummary` | Gemini가 쓴 총평. 없으면 `null` |
| `aiSummarySource` | `PENDING`, `LLM`, `TEMPLATE_FALLBACK` |
| `aiGeneratedAt` | 총평 생성이 끝난 시각 |

처음 조회하면 총평 생성을 예약하고 기본 문장으로 바로 응답합니다. `GEMINI_API_KEY`가 없으면 예약하지 않고 `TEMPLATE_FALLBACK`으로 응답합니다. Gemini가 쓴 문장에 서버의 집계에 없는 숫자가 있으면 버리고 기본 문장을 씁니다. 429·503·타임아웃만 다시 시도합니다. `GEMINI_API_KEY`가 없으면 기본 문장만 씁니다. 자세한 내용은 [주간 총평 결정](./decisions/report-generation-llm.md)에 있습니다.

## 모임·소셜 API

모임에 참여 중인 회원만 쓸 수 있습니다. 다른 회원이 요청하면 403(`G002`)입니다. 설계 과정은 [실시간 모임](./decisions/multiuser-realtime-sync.md)과 [응원·피드](./decisions/social-cheer-and-group-feed.md)에 있습니다.

### 모임

| API | 설명 |
|---|---|
| `POST /groups` | 모임 만들기. 만든 사람이 그룹장이 되고 8자리 초대 코드를 받음 |
| `POST /groups/join` | 초대 코드로 참여 |
| `GET /groups/mine` / `GET /groups/{groupId}` | 내 모임 목록 / 모임 상세 |
| `POST /groups/{groupId}/invite-code` | 초대 코드 재발급. 그룹장만 가능하며 이전 코드는 쓸 수 없음 |
| `PUT /groups/{groupId}/owner` | 그룹장 넘기기 |
| `DELETE /groups/{groupId}/members/me` | 모임 나가기 |
| `POST /groups/{groupId}/invitations` | 회원 초대 |
| `GET /invitations/mine` | 받은 초대 |
| `POST /invitations/{id}/accept` / `POST /invitations/{id}/decline` | 초대 수락 / 거절 |

그룹장은 다른 구성원에게 그룹장을 넘긴 뒤 나갈 수 있습니다. 혼자 남은 그룹장이 나가면 모임도 삭제합니다.

### 출석

| API | 설명 |
|---|---|
| `GET /groups/{groupId}/members/status` | 구성원의 오늘 운동 여부와 연속 운동일 |
| `GET /groups/{groupId}/attendance?year=&month=` | 날짜별 출석 인원 |
| `GET /friends` | 내가 속한 모든 모임 구성원의 운동 여부 |
| `GET /attendance/mine` | 내 현재·최장 연속 운동일과 이번 주 출석 |

완료한 운동이 있는 날만 출석으로 셉니다. 다른 회원에게는 오늘 운동 여부, 연속 운동일, 출석 인원만 보여 주고 횟수와 칼로리는 공개하지 않습니다.

### 피드

| API | 설명 |
|---|---|
| `GET /groups/{groupId}/feed?beforeSeq=&size=` | 최신순 피드. 기본 20건, 최대 100건 |
| `POST /groups/{groupId}/shares` | 끝난 운동을 사진·한마디와 함께 공유 |
| `GET /groups/shares?sessionId=` | 이 운동을 이미 공유한 모임 |
| `PUT·DELETE /groups/{groupId}/events/{seq}/reactions/{kind}` | 리액션 달기·취소. `HEART`, `FIRE` |
| `PUT·DELETE /groups/{groupId}/events/{seq}/cheers` | 응원 한마디 쓰기·지우기. 글마다 한 사람당 하나 |
| `GET /feed-photos/{name}?exp=&sig=` | 피드 사진. 주소는 피드 응답에 들어 있는 것을 그대로 쓴다 |
| `GET /groups/{groupId}/events?afterSeq=` | 연결이 끊긴 동안 놓친 이벤트 |

- 응답의 `nextBeforeSeq`를 다음 요청의 `beforeSeq`에 넣습니다. `null`이면 마지막 페이지입니다.
- 같은 운동은 모임마다 한 번만 공유할 수 있습니다. 싱크로율은 공개하지 않습니다.
- 공유 사진은 jpg·png·webp, 최대 10MB입니다. 웹의 `<img>`는 인증 헤더를 보낼 수 없어, 사진은 토큰 대신 응답에 담긴 서명된 주소로 엽니다. 주소는 발급 후 12~24시간 뒤 만료되고, 서명이 없거나 만료되면 403입니다. 만료된 주소는 피드를 다시 조회하면 새로 받습니다. 촬영 위치 같은 메타데이터는 저장할 때 지웁니다.
- 앱은 모르는 `type`의 피드 항목을 무시해야 합니다.

### 알림

| API | 설명 |
|---|---|
| `POST /friends/{memberId}/nudge` | 재촉하기 |
| `POST /friends/{memberId}/cheer` | 응원 보내기 |
| `GET /friends/nudged-today` | 오늘 내가 재촉한 친구 |
| `GET /notifications` / `GET /notifications/unread-count` | 알림 목록 / 안 읽은 수 |
| `PATCH /notifications/{id}/read` | 읽음 처리 |
| `POST /push-tokens` | Expo 푸시 토큰 등록 |

재촉과 응원은 같은 사람에게 하루에 각각 한 번씩 보낼 수 있습니다. 알림은 DB에 먼저 저장하고, 등록된 휴대폰이 있으면 Expo Push로도 보냅니다. 로그아웃하면 푸시 토큰을 지웁니다.

### 신고와 차단

| API | 설명 |
|---|---|
| `POST /reports` | 공유 글·응원·회원 신고 |
| `GET /blocks` | 차단한 회원 목록 |
| `POST·DELETE /blocks/{memberId}` | 차단·해제 |

같은 대상을 다시 신고하거나 차단해도 한 번만 저장합니다. 글·응원 신고의 `targetId` 는 피드 응답의 `id` 입니다(`seq` 가 아닙니다).

### 공지사항

| API | 설명 |
|---|---|
| `GET /notices` | 게시된 공지 50건. 고정한 것 먼저, 그다음 최근 것부터 |

### 문의

| API | 설명 |
|---|---|
| `POST /inquiries` | 1:1 문의 보내기. `diagnostics`(기기 정보)는 선택. 답변 대기 5건이거나 하루 10건을 넘으면 409 `IQ001` |
| `GET /inquiries` | 내 문의와 답변, 최근 100건 |
| `GET /inquiries/unread-count` | 안 읽은 답변 수 |
| `POST /inquiries/read` | `seenUntil`까지 달린 답변을 읽음으로 바꿈 |
| `GET /record-questions` | «내 기록에 묻기» 가 켜져 있는지. 기본은 꺼짐 |
| `POST /record-questions` | 내 운동 기록에 대한 질문에 답함. 답하지 않는 질문은 200 에 `answered=false`. 하루 한도를 넘으면 429 `RQ002`, 꺼져 있거나 AI 가 답하지 못하면 503 `RQ001` |

### WebSocket

```text
/ws/groups/{groupId}?token={accessToken}
```

브라우저에서는 연결할 때 인증 헤더를 넣을 수 없어 토큰을 쿼리로 받습니다. 서버는 이벤트마다 순서 번호 `seq`를 붙여 저장한 뒤 접속한 구성원에게 보냅니다. 연결이 끊기면 앱이 마지막 `seq`로 `/groups/{groupId}/events`를 불러 빠진 이벤트를 채웁니다. 지금은 백엔드 서버가 한 대일 때만 모든 구성원에게 전달됩니다.

앱이 보내는 `type`은 영문 대문자로 시작하고 대문자·숫자·`_`만 쓰는 50자 이하여야 합니다. 서버가 만드는 `MEMBER_JOINED`, `SESSION_COMPLETED`, `SESSION_SHARED`는 보낼 수 없고, `payload`의 `photoUrl`은 저장하지 않습니다. 모임을 나가면 그 모임의 연결을, 회원을 탈퇴하면 모든 연결을 서버가 끊습니다.

## 트레이너

`GET /coaching/trainer/{userId}/stream`은 담당 회원의 운동 상황을 SSE로 보냅니다. 트레이너 권한이 있고 담당 관계가 등록된 경우에만 볼 수 있습니다.

## 관리자

### 운동 종목

| API | 설명 |
|---|---|
| `/admin/categories`, `/admin/exercises` | 분류·종목 조회·등록·수정·삭제 |
| `PATCH /admin/exercises/{id}/analysis-support` | AI 분석 켜기·끄기 |
| `PATCH /admin/exercises/{id}/thresholds` | 싱크로율 판정 기준 변경 |
| `POST /admin/exercises/{id}/reference-video` | 시범 영상 업로드 |
| `PUT /admin/exercises/{id}/reference-poses` | 3D 시범 자세 등록 |
| `GET /admin/exercises/{id}/reference` | 등록한 시범 자세의 상태와 깊이 |

- 판정 기준은 `{ "good": 80, "warn": 60 }` 형식이며 `0 < warn < good ≤ 100`이어야 합니다. 새로 시작하는 세션부터 적용합니다.
- 시범 영상은 50MB 이하 mp4만 받습니다. 업로드 응답 202는 좌표 추출을 시작했다는 뜻입니다. 끝났는지는 `GET /admin/exercises/{id}/reference`의 `extractionStatus`로 확인합니다.
- 시범 자세의 가장 작은 무릎 각도가 60°보다 작으면 `STRICT`, 95°보다 크면 `LENIENT`, 그 사이면 `OK`로 표시합니다.
- 종목 코드(`code`)나 시범 자세가 없으면 AI 분석을 켤 수 없습니다.
- `POST /exercises/{exerciseId}/reference`는 AI 서버에 있는 파일 경로를 받는 이전 API입니다. YouTube 주소를 보내면 400(`W023`)입니다.

### 회원·세션·통계

| API | 설명 |
|---|---|
| `GET /admin/members` | 회원 목록. 가입일·검색어·페르소나·운동 수준·온보딩으로 검색 |
| `GET·DELETE /admin/members/{memberId}` | 회원 상세·삭제 |
| `POST /admin/members/{memberId}/suspend` | 회원 정지. `{ "period": "DAYS_7", "reason": "" }`, 기간은 `DAYS_7`·`DAYS_30`·`PERMANENT` |
| `POST /admin/members/{memberId}/unsuspend` | 정지 해제 |
| `GET /admin/sessions/delivery?days=7` | 전달 중 빠진 세션의 수와 구간 |
| `GET /admin/sessions` | 세션 목록. 상태·종목·기간·회원으로 검색 |
| `GET /admin/sessions/{sessionId}/timeline` | 세션 시간표. 시작, 회차, 끝난 이유를 시간순으로 |
| `GET /admin/stats/overview` | 오늘 세션, 상태별 세션, 평균 싱크로율, 신규·활성 회원 |
| `GET /admin/stats/daily?days=` | 날짜별 추이. 최대 90일 |
| `GET /admin/stats/activation?weeks=` | 가입한 주별로 첫 운동 시작·완료·7일 안 재방문 인원. 최대 26주 |
| `GET /admin/stats/exercise-funnel?days=` | 운동 화면을 연 뒤 가장 멀리 간 단계별 횟수. 최대 365일 |
| `GET /admin/stats/community` | 모임·공유·응원·재촉 수 |

목록은 `page`, `size`(최대 100), `sort`, `asc`로 넘깁니다. 전체 건수도 함께 세기 때문에 조건에 따라 테이블 전체를 읽을 수 있습니다. 측정 결과는 [관리자 화면 범위](./decisions/admin-page-scope.md)에 있습니다.

### 모임·신고·문의·공지·전송 실패

| API | 설명 |
|---|---|
| `GET /admin/groups` / `GET·DELETE /admin/groups/{groupId}` | 모임 목록 / 상세·삭제 |
| `GET /admin/feed-posts` / `DELETE /admin/feed-posts/{postId}` | 공유 글 목록 / 삭제 |
| `GET /admin/reports` | 신고된 대상 목록 |
| `POST /admin/reports/targets/{targetType}/{targetId}/remove` | 신고된 대상 삭제 |
| `POST /admin/reports/targets/{targetType}/{targetId}/restore` | 신고 기각·복구 |
| `GET /admin/moderation-actions` | 조치 기록 |
| `GET /admin/inquiries?status=` | 1:1 문의 목록. `OPEN`(기본) 또는 `ANSWERED` |
| `PUT /admin/inquiries/{id}/answer` | 답변. 다시 쓰면 덮어씀. 원인(`triage`)을 함께 보낼 수 있음 |
| `PUT /admin/inquiries/{id}/triage` | 답변은 그대로 두고 원인, 이슈 번호, 해결 여부만 저장 |
| `GET /admin/inquiries/causes?month=` | 그달에 받은 문의의 원인별 수와 걸린 시간. `yyyy-MM` |
| `GET /admin/changes` | 판정 설정을 바꾼 기록. 최근 것부터 |
| `PUT /admin/changes/{id}/reason` | 바꾼 이유 적기. 다시 쓰면 덮어씀 |
| `GET /admin/derived-values/sessions?afterId=` / `GET /admin/derived-values/daily-logs?from=&to=` | 저장한 합계값과 원본을 비교. 바꾸지 않음. [합계값 대조](./52-derived-values.md) |
| `POST /admin/derived-values/sessions/recalculate` / `POST /admin/derived-values/daily-logs/recalculate` | 고른 것만 다시 계산. 한 번에 100개 |
| `GET·POST /admin/notices` / `PUT·DELETE /admin/notices/{id}` | 공지 목록·쓰기 / 고치기(게시·내리기 포함)·지우기 |
| `GET /admin/outbox/failed` / `POST /admin/outbox/{id}/requeue` | 전송에 실패한 메시지 목록 / 다시 보내기 |

일부 관리자 API는 날짜를 `[2026,10,9,20,21,0]` 배열로, 나머지는 `"2026-10-09T20:21:00"` 문자열로 돌려줍니다. 관리자 웹은 두 형식을 모두 처리합니다. 관리자 계정을 만드는 방법은 [관리자 권한 부여](./decisions/admin-role-provisioning.md)에 있습니다.

## 앱과 AI 서버

앱은 카메라 화면에서 찾은 관절 좌표를 `POST /api/v1/pose/frames`로 AI 서버에 직접 보냅니다. 사진과 영상은 보내지 않습니다. AI 서버는 `sessionNonce`로 요청한 사람이 세션의 주인인지 확인합니다. 형식은 [MediaPipe 안내](./06-mediapipe-guide.md)에 있습니다.

## 백엔드와 AI 서버

두 서버는 gRPC로 통신하고 `INTERNAL_API_TOKEN`으로 서로를 확인합니다. 메시지 형식은 루트의 [`proto/exercise.proto`](../proto/exercise.proto)가 기준입니다.

| RPC | 방향 | 하는 일 |
|---|---|---|
| `StartAnalysis` | 백엔드 → AI | 분석 시작 |
| `ReattachAnalysis` | 백엔드 → AI | 진행 중인 분석 복구 |
| `StopAnalysis` | 백엔드 → AI | 분석 종료 |
| `ExtractReferenceData` | 양방향 | 시범 영상의 좌표 추출 요청과 결과 전달 |
| `SavePoseDataBatch` | AI → 백엔드 | 인정한 회차 저장 |
| `SaveRejectedAttempt` | AI → 백엔드 | 인정하지 않은 시도 저장 |
| `ReportFeedbackBatch` | AI → 백엔드 | 감지한 자세 결함 저장 |
| `CompleteAnalysis` | AI → 백엔드 | 분석 완료 알림 |

같은 메시지를 다시 보내도 중복으로 저장하지 않습니다. 재시도와 실패 처리는 [백엔드·AI 연동](./architecture/ai-backend-integration.md)에 있습니다.
