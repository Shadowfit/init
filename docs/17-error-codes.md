# 에러 코드

백엔드가 반환하는 에러의 형식과 코드 목록입니다. 코드의 기준은 [`ErrorCode.java`](../backend/src/main/java/com/shadowfit/global/error/ErrorCode.java)입니다.

## 1. 응답 형식

```json
{
  "status": 400,
  "code": "C001",
  "message": "올바르지 않은 입력값입니다.",
  "timestamp": "2026-05-23T14:30:00"
}
```

- 앱에서 에러를 구분할 때는 `code`를 사용합니다. `message`는 화면에 보여 주는 문장이라 바뀔 수 있습니다.
- 인증 실패(401), 권한 없음(403), 요청 횟수 초과(429)도 같은 형식으로 반환합니다.
- 토큰이 없거나 만료되거나 위조된 경우는 모두 `A001`입니다. 어느 경우든 앱이 토큰 재발급부터 시도하기 때문입니다. 정확한 원인은 서버 로그에 남깁니다.

## 2. 에러 코드 목록

### 공통

| 코드 | HTTP | 메시지 | 참고 |
|---|:---:|---|---|
| `C001` `INVALID_INPUT_VALUE` | 400 | 올바르지 않은 입력값입니다. |  |
| `C002` `METHOD_NOT_ALLOWED` | 405 | 허용되지 않은 HTTP 메서드입니다. |  |
| `C003` `INTERNAL_SERVER_ERROR` | 500 | 서버 내부 오류가 발생했습니다. |  |
| `C006` `RESOURCE_NOT_FOUND` | 404 | 요청한 경로를 찾을 수 없습니다. |  |
| `C007` `FILE_TOO_LARGE` | 413 | 파일 크기가 제한을 초과했습니다. |  |
| `C008` `UNSUPPORTED_MEDIA_TYPE` | 415 | 지원하지 않는 Content-Type 입니다. |  |
| `C009` `SERVICE_UNAVAILABLE` | 503 | 일시적으로 서비스를 이용할 수 없습니다. 잠시 후 다시 시도해 주세요. | 인증 중 DB에 연결하지 못했을 때 반환. `Retry-After` 포함 |
| `C010` `MAINTENANCE` | 409 | 곧 서비스 점검이 있어 새 운동을 시작할 수 없어요. 점검이 끝난 뒤 다시 시도해 주세요. | 점검 시작 30분 전부터 끝나는 시각까지 새 운동 시작만 막음. 하던 운동은 계속 저장 |

### 인증과 권한

| 코드 | HTTP | 메시지 | 참고 |
|---|:---:|---|---|
| `A001` `UNAUTHORIZED` | 401 | 로그인이 필요한 서비스입니다. |  |
| `A002` `ACCESS_DENIED` | 403 | 해당 리소스에 대한 접근 권한이 없습니다. |  |
| `A004` `INVALID_TOKEN` | 401 | 잘못된 인증 토큰입니다. |  |
| `A005` `LOGIN_INPUT_INVALID` | 401 | 이메일 또는 비밀번호가 올바르지 않습니다. | 가입하지 않은 이메일인지 비밀번호가 틀렸는지 구분하지 않음 |
| `A006` `REFRESH_TOKEN_REUSED` | 401 | 만료된 로그인 정보입니다. 보안을 위해 다시 로그인해 주세요. | 이미 사용한 재발급 토큰을 다시 사용 |
| `A007` `TOO_MANY_LOGIN_ATTEMPTS` | 429 | 로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요. | 계정별 로그인 실패 횟수 제한. `Retry-After` 포함 |
| `A008` `TOO_MANY_AUTH_REQUESTS` | 429 | 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요. | IP별 요청 횟수 제한. `Retry-After` 포함 |
| `A009` `ACCOUNT_SUSPENDED` | 403 | 이용이 정지된 계정입니다. | 로그인, 토큰 재발급, 모든 API. 응답 문구에 정지가 풀리는 날이 붙는다. 앱은 로그아웃하고 문구를 한 번 보여 준다 |
| `A010` `PASSWORD_RESET_CODE_INVALID` | 400 | 코드가 맞지 않거나 시간이 지났습니다. 코드를 다시 받아 주세요. | 비밀번호 재설정. 틀림·시간 지남·횟수 초과·없는 계정을 구분하지 않음 |
| `A011` `PASSWORD_RESET_UNAVAILABLE` | 503 | 지금은 메일로 비밀번호를 재설정할 수 없습니다. | 서버에 메일 설정(`MAIL_HOST`, `MAIL_FROM`)이 없음 |
| `A012` `SOCIAL_TOKEN_INVALID` | 401 | 소셜 로그인 정보를 확인하지 못했습니다. 다시 시도해 주세요. | 구글·카카오·Apple 토큰이 만료·위조됐거나 다른 앱에 발급됨 |
| `A013` `SOCIAL_EMAIL_UNVERIFIED` | 400 | 확인된 이메일이 필요합니다. 이메일 제공에 동의해 주세요. | 제공자가 이메일을 주지 않았거나 확인되지 않은 이메일 |
| `A014` `SOCIAL_LOGIN_UNAVAILABLE` | 503 | 지금은 소셜 로그인을 사용할 수 없습니다. 잠시 후 다시 시도해 주세요. | 서버에 설정(`GOOGLE_CLIENT_IDS`, `KAKAO_APP_ID`, `APPLE_CLIENT_IDS`)이 없거나 제공자에게 닿지 못함 |
| `A015` `SOCIAL_ALREADY_LINKED` | 409 | 이미 연결된 소셜 계정입니다. | 가입·연결하려는 소셜 계정이 이미 연결돼 있거나, 그 회원에 같은 제공자의 다른 계정이 있음 |

### 회원

| 코드 | HTTP | 메시지 | 참고 |
|---|:---:|---|---|
| `U001` `USER_NOT_FOUND` | 404 | 존재하지 않는 사용자입니다. |  |
| `U003` `USERID_DUPLICATION` | 400 | 이미 가입된 사용자입니다. |  |
| `U004` `USERNAME_DUPLICATION` | 400 | 이미 사용 중인 닉네임입니다. |  |
| `U005` `CONSENT_REQUIRED` | 400 | 필수 약관에 동의해야 이용할 수 있습니다. |  |
| `U006` `CONSENT_VERSION_MISMATCH` | 409 | 약관이 개정되었습니다. 최신 버전에 동의해 주세요. | `GET /member/consents`의 현재 버전으로 다시 동의 |
| `U007` `CONSENT_HEALTH_REQUIRED` | 400 | 키·몸무게를 저장하려면 건강정보 수집·이용에 동의해야 합니다. | 동의를 거둔 회원은 `consent.enforce`와 상관없이, 운동 수준도 거절 |
| `U008` `ADMIN_DELETE_CONFIRM_MISMATCH` | 400 | 확인용 이메일이 회원 이메일과 다릅니다. |  |
| `U009` `ADMIN_DELETE_ADMIN_FORBIDDEN` | 409 | 관리자 계정은 이 화면에서 삭제할 수 없습니다. |  |
| `U010` `CONSENT_COMMUNITY_REQUIRED` | 403 | 모임을 이용하려면 커뮤니티 이용 규칙에 동의해야 합니다. | `consent.enforce`를 켰을 때만. 모임 만들기·가입·공유·응원 |
| `U011` `ADMIN_SUSPEND_ADMIN_FORBIDDEN` | 409 | 관리자 계정은 정지할 수 없습니다. |  |
| `U012` `SIGNUP_AGE_RESTRICTED` | 400 | 만 14세 이상만 가입할 수 있습니다. | 생년월일은 확인만 하고 저장하지 않음 |

### 운동과 세션

| 코드 | HTTP | 메시지 | 참고 |
|---|:---:|---|---|
| `W001` `EXERCISE_NOT_FOUND` | 404 | 존재하지 않는 운동 종목입니다. |  |
| `W003` `SESSION_NOT_FOUND` | 404 | 진행 중인 운동 세션을 찾을 수 없습니다. |  |
| `W005` `SESSION_ALREADY_IN_PROGRESS` | 409 | 이미 진행 중인 운동 세션이 있습니다. | `GET /sessions/active`로 진행 중인 세션 조회 |
| `W006` `SESSION_DELETE_NOT_ALLOWED` | 409 | 진행 중인 세션은 삭제할 수 없습니다. |  |
| `W007` `EXERCISE_NOT_SUPPORTED` | 400 | 아직 분석을 지원하지 않는 운동입니다. |  |
| `W008` `SESSION_REATTACH_EXPIRED` | 410 | 재개할 수 있는 시간이 지난 세션입니다. 새로 시작해 주세요. | 새 세션을 시작 |
| `W009` `SESSION_REATTACH_UNAVAILABLE` | 503 | 지금은 이어하기를 할 수 없습니다. 잠시 후 다시 시도해 주세요. | 세션은 유지되므로 잠시 후 재시도 |
| `W010` `WITHDRAWAL_BLOCKED_BY_ACTIVE_SESSION` | 409 | 운동을 종료한 뒤 탈퇴할 수 있습니다. |  |
| `W011` `EXERCISE_DELETE_NOT_ALLOWED` | 409 | 운동 이력이 있는 종목은 삭제할 수 없습니다. |  |
| `W012` `EXERCISE_ANALYSIS_ENABLE_BLOCKED` | 400 | 기준 좌표가 없어 분석을 활성화할 수 없습니다. |  |
| `W013` `CATEGORY_NOT_FOUND` | 404 | 존재하지 않는 카테고리입니다. |  |
| `W014` `CATEGORY_NAME_DUPLICATION` | 409 | 이미 존재하는 카테고리 이름입니다. |  |
| `W015` `CATEGORY_IN_USE` | 409 | 사용 중인 카테고리는 삭제할 수 없습니다. |  |
| `W016` `INVALID_REFERENCE_VIDEO` | 400 | mp4 영상 파일만 등록할 수 있습니다. |  |
| `W017` `REFERENCE_EXTRACTION_UNAVAILABLE` | 503 | AI 서버에 연결할 수 없어 기준 영상을 등록할 수 없습니다. 잠시 후 다시 시도해 주세요. |  |
| `W018` `EXERCISE_CODE_DUPLICATION` | 409 | 이미 사용 중인 종목 코드입니다. |  |
| `W019` `EXERCISE_CODE_LOCKED` | 409 | 분석이 켜진 종목의 코드는 바꿀 수 없습니다. 분석을 끈 뒤 바꿔 주세요. |  |
| `W020` `EXERCISE_CODE_REQUIRED` | 400 | 종목 코드가 없어 분석을 활성화할 수 없습니다. |  |
| `W021` `INVALID_REFERENCE_POSES` | 400 | 기준 좌표 형식이 올바르지 않습니다 (JSON 배열, 시각은 오름차순). |  |
| `W022` `INVALID_SYNC_THRESHOLDS` | 400 | 판정 기준은 0 < 위험 기준 < 정석 기준 ≤ 100 이어야 합니다. |  |
| `W023` `REFERENCE_URL_NOT_SUPPORTED` | 400 | URL 로는 기준 영상을 등록할 수 없습니다. mp4 파일을 업로드해 주세요 (POST /admin/exercises/{id}/reference-video). |  |
| `W024` `REFERENCE_ALREADY_EXISTS` | 409 | 이미 등록된 기준이 있습니다. 바꾸려면 분석을 끄고 기준을 지운 뒤 다시 등록해 주세요. |  |
| `W025` `REFERENCE_DELETE_WHILE_SUPPORTED` | 409 | 분석이 켜진 종목은 기준을 지울 수 없습니다. 분석을 먼저 꺼 주세요. |  |
| `V004` `DATA_INTEGRITY_VIOLATION` | 422 | 전달된 좌표 데이터가 손상되었거나 형식이 맞지 않습니다. |  |

### 리포트

| 코드 | HTTP | 메시지 | 참고 |
|---|:---:|---|---|
| `R001` `REPORT_NOT_FOUND` | 404 | 리포트를 찾을 수 없습니다 |  |
| `R002` `WEEKLY_REPORT_WEEK_NOT_COMPLETED` | 400 | 아직 끝나지 않은 주의 리포트는 만들 수 없습니다 |  |

### 모임

| 코드 | HTTP | 메시지 | 참고 |
|---|:---:|---|---|
| `G001` `GROUP_NOT_FOUND` | 404 | 존재하지 않는 그룹입니다. |  |
| `G002` `NOT_GROUP_MEMBER` | 403 | 그룹 멤버만 접근할 수 있습니다. |  |
| `G003` `ALREADY_GROUP_MEMBER` | 409 | 이미 그룹에 가입되어 있습니다. |  |
| `G004` `INVITATION_NOT_FOUND` | 404 | 존재하지 않는 초대입니다. |  |
| `G005` `INVITATION_ALREADY_RESPONDED` | 409 | 이미 응답한 초대입니다. |  |
| `G006` `INVITATION_ALREADY_PENDING` | 409 | 이미 초대를 보냈습니다. |  |
| `G007` `NOT_GROUP_OWNER` | 403 | 그룹장만 할 수 있습니다. |  |
| `G008` `INVALID_INVITE_CODE` | 404 | 유효하지 않은 초대 코드입니다. |  |
| `G009` `GROUP_EVENT_NOT_FOUND` | 404 | 존재하지 않는 피드 글입니다. |  |
| `G010` `OWNER_MUST_TRANSFER_FIRST` | 409 | 그룹장은 다른 멤버에게 양도한 뒤 탈퇴할 수 있습니다. |  |
| `G011` `GROUP_MEMBER_NOT_FOUND` | 404 | 모임의 멤버가 아닌 회원입니다. |  |
| `G012` `SESSION_ALREADY_SHARED` | 409 | 이미 이 모임에 공유한 운동입니다. |  |
| `G013` `SHAREABLE_SESSION_NOT_FOUND` | 404 | 공유할 수 있는 운동 기록이 없습니다. |  |
| `G014` `INVALID_FEED_PHOTO` | 400 | 사진은 10MB 이하의 jpg · png · webp 만 올릴 수 있습니다. |  |

### 알림·재촉·응원

| 코드 | HTTP | 메시지 | 참고 |
|---|:---:|---|---|
| `N001` `NOTIFICATION_NOT_FOUND` | 404 | 존재하지 않는 알림입니다. | 다른 사람의 알림도 같은 응답 |
| `N002` `NUDGE_ALREADY_SENT_TODAY` | 409 | 오늘은 이미 재촉했습니다. |  |
| `N003` `NUDGE_SELF_NOT_ALLOWED` | 400 | 자기 자신은 재촉할 수 없습니다. |  |
| `N004` `CHEER_ALREADY_SENT_TODAY` | 409 | 오늘은 이미 응원했습니다. | 재촉과 따로 계산 |
| `N005` `CHEER_SELF_NOT_ALLOWED` | 400 | 자기 자신에게는 응원을 보낼 수 없습니다. |  |

### 트레이너와 목표

| 코드 | HTTP | 메시지 | 참고 |
|---|:---:|---|---|
| `T001` `NOT_ASSIGNED_TRAINER` | 403 | 담당 사용자가 아닙니다. |  |
| `GL001` `GOAL_NOT_FOUND` | 404 | 존재하지 않는 목표입니다. |  |
| `GL002` `GOAL_TYPE_DUPLICATION` | 409 | 이미 같은 종류의 목표가 있습니다. |  |

### 차단·신고·금칙어

| 코드 | HTTP | 메시지 | 참고 |
|---|:---:|---|---|
| `BL001` `BLOCK_SELF_NOT_ALLOWED` | 400 | 자기 자신은 차단할 수 없습니다. |  |
| `RP001` `REPORT_SELF_NOT_ALLOWED` | 400 | 자기 자신이나 내 글은 신고할 수 없습니다. |  |
| `RP002` `REPORT_TARGET_NOT_REPORTABLE` | 400 | 신고할 수 없는 대상입니다. |  |
| `RP003` `MODERATION_ACTION_NOT_SUPPORTED` | 400 | 이 대상에는 할 수 없는 조치입니다. |  |
| `RP004` `REPORT_TARGET_NOT_FOUND` | 404 | 신고 대상을 찾을 수 없습니다. |  |
| `M001` `BANNED_WORD` | 400 | 사용할 수 없는 표현이 있어요. |  |

### 문의

| 코드 | HTTP | 메시지 | 참고 |
|---|:---:|---|---|
| `IQ001` `INQUIRY_LIMIT_EXCEEDED` | 409 | 답변을 기다리는 문의가 많거나 오늘 보낼 수 있는 문의를 모두 보냈어요. 답변을 받은 뒤 다시 보내 주세요. | 답변 대기 5건 또는 24시간 10건 |
| `IQ002` `INQUIRY_NOT_FOUND` | 404 | 문의를 찾을 수 없습니다. | 관리자 |

### 관리자 설정 변경 이력

| 코드 | HTTP | 메시지 | 참고 |
|---|:---:|---|---|
| `AC001` `ADMIN_CHANGE_NOT_FOUND` | 404 | 변경 기록을 찾을 수 없습니다. | 관리자 |

### 판정 오류 신고

| 코드 | HTTP | 메시지 | 참고 |
|---|:---:|---|---|
| `VR001` `VERDICT_REP_NOT_FOUND` | 404 | 이 리포트에 없는 회차입니다. | |
| `VR002` `VERDICT_ALREADY_REVIEWED` | 409 | 이미 확인한 신고라 바꿀 수 없습니다. | 관리자가 정답을 정한 뒤 |
| `VR003` `VERDICT_REASON_MISMATCH` | 400 | 이 회차에는 고를 수 없는 이유입니다. | `SHOULD_COUNT`는 미인정 시도에만 |
| `VR004` `VERDICT_REPORT_NOT_FOUND` | 404 | 판정 오류 신고를 찾을 수 없습니다. | 관리자 |

### 공지사항

| 코드 | HTTP | 메시지 | 참고 |
|---|:---:|---|---|
| `NT001` `NOTICE_NOT_FOUND` | 404 | 공지를 찾을 수 없습니다. | 관리자 |

### 내 기록에 묻기

| 코드 | HTTP | 메시지 | 참고 |
|---|:---:|---|---|
| `RQ001` `RECORD_QUESTION_UNAVAILABLE` | 503 | 지금은 답할 수 없어요. 잠시 후 다시 시도해 주세요. | 꺼져 있거나 AI 가 답하지 못함 |
| `RQ002` `RECORD_QUESTION_LIMIT_EXCEEDED` | 429 | 오늘 물어볼 수 있는 만큼 모두 물어봤어요. 내일 다시 물어봐 주세요. | `Retry-After` 없음 |

### 전송 대기 이벤트(관리자)

| 코드 | HTTP | 메시지 | 참고 |
|---|:---:|---|---|
| `OB001` `OUTBOX_EVENT_NOT_FOUND` | 404 | 존재하지 않는 아웃박스 이벤트입니다. |  |
| `OB002` `OUTBOX_NOT_REQUEUEABLE` | 409 | 다시 보낼 수 없는 이벤트입니다(이미 다시 보냈거나 재전송 대상이 아닌 종류). |  |

### 사용하지 않는 번호

`C004`, `C005`, `A003`, `U002`, `W002`, `W004`, `V001`~`V003`, `AI001`~`AI003`, `I001`~`I003`은 실제로 쓰는 곳이 없어 2026년 9월에 삭제했습니다. 예전 앱이 다른 뜻으로 해석하지 않도록 같은 번호를 다시 쓰지 않습니다.

### 요청 횟수 제한

| 코드 | 기준 | 막으려는 것 |
|---|---|---|
| `A007` | 계정 | 여러 IP에서 한 계정의 비밀번호를 추측하는 공격. 실패만 세고, 로그인에 성공하면 초기화 |
| `A008` | IP | 한 곳에서 여러 계정을 만들거나 조회하는 공격 |

두 응답 모두 `Retry-After` 헤더에 기다릴 시간을 초 단위로 담습니다. 이 값은 남은 시간이 아니라 최대 대기 시간입니다. 제한 횟수는 [`application.yml`](../backend/src/main/resources/application.yml)의 `security.rate-limit`에 있습니다.

## 3. 코드에서 사용하기

`BusinessException`에 에러 코드를 넣어 던지면 `GlobalExceptionHandler`가 응답으로 바꿉니다.

```java
Session session = sessionRepository.findByIdAndMemberId(sessionId, currentMemberId)
    .orElseThrow(() -> new BusinessException(ErrorCode.SESSION_NOT_FOUND));
```

### 다른 사람의 데이터를 요청했을 때

요청한 사람이 그 데이터가 있다는 사실을 알아도 되는지에 따라 나눕니다.

| 데이터 | 응답 | 이유 |
|---|---|---|
| 세션, 목표, 알림, 초대처럼 한 사람의 것 | 404 | 403을 주면 해당 ID가 존재한다는 사실이 드러남 |
| 모임처럼 여러 사람이 함께 쓰는 것 | 없으면 404, 멤버가 아니면 403 | 모임이 있다는 사실은 숨길 필요가 없음 |

개인 데이터는 위 코드처럼 조회 조건에 회원 ID를 넣습니다. 먼저 조회하고 나중에 소유자를 비교하면 비교를 빠뜨렸을 때 다른 사람의 데이터가 노출됩니다. 자세한 내용은 [403과 404 구분 기준](./decisions/resource-ownership-403-vs-404.md)에 있습니다.

## 4. 백엔드·AI 내부 호출 에러

백엔드와 AI 서버 사이의 gRPC 호출은 실패하면 gRPC 상태 코드를 돌려줍니다. AI 서버는 잠시 후 성공할 수 있는 상태 코드만 다시 시도합니다.

| 상황 | 상태 | 재시도 |
|---|---|:---:|
| 내부 토큰이 다름 | `UNAUTHENTICATED` | |
| 입력값이 잘못되거나 좌표가 손상됨 | `INVALID_ARGUMENT` | |
| 세션이 없음 | `NOT_FOUND` | |
| 같은 데이터를 동시에 수정하다 충돌 | `ABORTED` | O |
| DB에 잠시 연결하지 못함 | `UNAVAILABLE` | O |
| 요청 횟수 초과 | `RESOURCE_EXHAUSTED` | O |
| 응답 시간 초과 | `DEADLINE_EXCEEDED` | O |
| 요청한 쪽이 이미 취소함 | `CANCELLED` | |
| 그 밖의 서버 오류 | `INTERNAL` | |

변환 규칙은 [`ExerciseGrpcService.java`](../backend/src/main/java/com/shadowfit/service/exercise/ExerciseGrpcService.java)에 있습니다.

## 5. 남은 일

앱은 아직 대부분의 에러를 HTTP 상태 코드로 구분합니다. `code`로 구분하는 곳은 금칙어(`M001`) 정도입니다.

## 6. 앱에서 처리하는 방법

| 응답 | 권장 동작 |
|---|---|
| 400, 422 | `message`를 그대로 표시 |
| 401 (`A001`, `A004`, `A006`) | 토큰을 재발급하고, 실패하면 로그인 화면으로 이동 |
| 403 (`A002`) | 권한이 없다고 안내 |
| 404 | 빈 화면과 새로고침 버튼 표시 |
| 429 (`A007`, `A008`) | `Retry-After`만큼 기다린 뒤 다시 시도 |
| 503 (`C009`, `W009`, `W017`) | 잠시 후 다시 시도하라고 안내하고 재시도 버튼 표시 |
| 500 (`C003`) | 잠시 후 다시 시도하라고 안내. 자동으로 다시 보내지 않음 |

## 관련 코드

- [`GlobalExceptionHandler.java`](../backend/src/main/java/com/shadowfit/global/error/GlobalExceptionHandler.java): 예외를 응답으로 변환
- [`ErrorResponseDto.java`](../backend/src/main/java/com/shadowfit/global/error/ErrorResponseDto.java): 응답 형식
- [`RateLimitExceededException.java`](../backend/src/main/java/com/shadowfit/global/error/RateLimitExceededException.java): 429와 `Retry-After`
- [`global/security/ratelimit/`](../backend/src/main/java/com/shadowfit/global/security/ratelimit/): 요청 횟수 제한
