# 프론트 전달: 회의 항목별 API 주소 (2026-09-15)

기준: `origin/main` `5ed4dd13`(2026-09-15). 아래 API는 모두 머지했습니다.

요청과 응답 예시 원본은 [`../07-api-design.md`](../07-api-design.md), 에러 코드는 [`../17-error-codes.md`](../17-error-codes.md)에 있습니다.

## 0. 공통

- 백엔드 로컬 실행: 저장소 최상위 폴더에서 `cp .env.example .env`를 실행한 뒤 `docker compose up -d`를 실행합니다. 코드가 바뀌면 `docker compose build shadowfit-backend`를 먼저 실행합니다.
- Swagger: `http://localhost:8080/swagger-ui/index.html`. compose가 `dev` 프로파일(`application-dev.yml`)로 실행하므로 바로 열립니다. `./gradlew bootRun`으로 실행하면 `--args='--spring.profiles.active=dev'`가 필요합니다.
- 인증: `POST /member/login`에서 받은 `accessToken`을 `Authorization: Bearer <token>`으로 보냅니다. 아래 API는 모두 JWT가 필요합니다.
- 소셜 기능은 **같은 모임의 ACTIVE 멤버**만 쓸 수 있습니다. 아니면 403 `G002`를 반환합니다.
- 에러 응답 형식은 `{status, message, timestamp}`(`ErrorResponseDto`)이고 **`code` 필드는 없습니다**(2026-09-17 확인). HTTP status로 구분하고, 화면에는 한국어로 된 `message`를 그대로 쓰면 됩니다.

## 1회차: 친구 운동 응원 UI

| 화면 | API | 비고 |
|---|---|---|
| 친구 목록(오늘 했는지, 연속 일수) | `GET /friends` | 내 모임들의 ACTIVE 멤버(나와 중복 제외). 응답 `[{memberId, username, profileImageUrl, attendedToday, streak}]`. 정렬: 오늘 완료 → 진행 중 → 기록 없음 |
| 재촉 버튼 | `POST /friends/{memberId}/nudge` | 201 + 만든 알림. **같은 사람에게 하루 1회**(2번째 409 `N002`), 자기 자신 400 `N003`. 서버는 «오늘 이미 완료한 상대»에게 보내는 것을 막지 않으므로 프론트에서 버튼을 숨깁니다 |
| 응원 보내기(메시지 선택, 직접 입력) | `POST /friends/{memberId}/cheer` `{message}` | 2026-09-17 추가. 1~100자. 201 + 만든 알림(`type=CHEER`, `message`). **재촉과 따로 같은 사람에게 하루 1회**(2번째 409 `N004`), 자기 자신 400 `N005`. 운동을 완료한 친구에게 보내는 기능이라 버튼을 숨기지 않습니다 |
| 알림함 | `GET /notifications?page&size` | 최신순 offset, `size` 기본 20, 최대 100. 보낸 사람이 탈퇴하면 `sender*`가 null |
| 읽음 처리 | `PATCH /notifications/{id}/read` | 다른 사람의 알림이거나 없으면 404 `N001`. «모두 읽음»은 없음 |
| 푸시 토큰 등록 | `POST /push-tokens` | `{token:"ExponentPushToken[...]", platform:"IOS"\|"ANDROID"}`. 여러 번 보내도 200. 로그인한 직후 1회 호출. 삭제 API는 없고 로그아웃할 때 지워짐 |
| 실시간 수신(선택) | `WebSocket /ws/groups/{groupId}?token={JWT}` | 재촉이 소켓으로도 옵니다. 1회차에는 알림함을 주기적으로 조회해도 충분합니다 |

재촉은 알림함에 항상 저장하고, 접속 중이면 소켓으로, 기기가 등록돼 있으면 Expo Push로도 보냅니다.

## 1회차: 커뮤니티(모임)

| 화면 | API | 비고 |
|---|---|---|
| 모임 만들기 | `POST /groups` `{name, description}` | 201, 응답 `inviteCode`(8자). 만든 사람 = OWNER |
| 코드로 참여 | `POST /groups/join` `{inviteCode}` | 대소문자와 공백 무시. 승인 없이 바로 ACTIVE → 201. 코드 없음 404 `G008`, 이미 멤버 409 `G003` |
| 내 모임 / 상세 | `GET /groups/mine` · `GET /groups/{groupId}` | 상세에 `members[]`(memberId·username·role·status·joinedAt) |
| 초대 보내기 | `POST /groups/{groupId}/invitations` `{inviteeId}` | 이미 초대했으면 409 `G006` |
| 받은 초대 / 수락·거절 | `GET /invitations/mine` · `POST /invitations/{id}/accept` · `/decline` | 이미 응답했으면 409 `G005` |
| 초대 코드 재발급 | `POST /groups/{groupId}/invite-code` | OWNER만 가능(403 `G007`). 이전 코드는 바로 쓸 수 없음 |
| 탈퇴 | `DELETE /groups/{groupId}/members/me` | 남긴 글과 리액션은 유지 |
| 구성원 현황 | `GET /groups/{groupId}/members/status` | 모임 하나만 조회. 항목과 정렬은 `/friends`와 같음 |
| 출석 캘린더 | `GET /groups/{groupId}/attendance?year&month` | 날짜별 `attendedCount` / `activeMemberCount`. 칸의 색 농도는 프론트에서 처리 |
| 피드 | `GET /groups/{groupId}/feed?beforeSeq&size` | 최신순 keyset. `beforeSeq`를 빼면 최신 글부터. 응답의 `nextBeforeSeq`를 다음 요청에 사용(null이면 끝). `size` 기본 20, 최대 100 |
| 운동 공유(사진, 한마디) | `POST /groups/{groupId}/shares`(multipart) · `GET /groups/shares?sessionId` | 2026-10-06 추가. 같은 운동을 같은 모임에 다시 공유하면 409 `G012`. 사진은 `GET /feed-photos/{name}`(인증 없음) |
| 피드 글 응원 한마디 | `PUT` / `DELETE /groups/{groupId}/events/{seq}/cheers` `{message}` | 2026-10-06 추가. 회원당 하나이며 다시 보내면 바뀜. 피드 항목의 `cheers[]`에 포함 |
| 리액션 달기 / 취소 | `PUT` / `DELETE /groups/{groupId}/events/{seq}/reactions/{kind}` | `kind` = `HEART` \| `FIRE`. **둘 다 여러 번 보내도 200**. 응답 `{reactions:{HEART,FIRE}, myReactions:[]}`. 글 없음 404 `G009` |
| 소켓을 다시 연결한 뒤 빠진 글 받기 | `GET /groups/{groupId}/events?afterSeq` | 오래된 순, 페이징 없음. 피드 화면용이 아님 |

서버가 만드는 피드 항목 `type`은 `SESSION_COMPLETED`(payload `{sessionId, memberId, username, exerciseName}`)와 `MEMBER_JOINED`(`{memberId, username}`)입니다. `payload`는 **JSON 문자열**이라 파싱해야 합니다. 소켓으로 보낸 다른 type도 같은 테이블에 저장되므로 **모르는 type은 무시해야 합니다.** 리액션은 소켓으로 알리지 않아 다시 조회해야 반영됩니다.

## 메인 화면: 스트릭 카드 (2026-09-18 추가, PR 머지 후 사용 가능)

| 화면 | API | 비고 |
|---|---|---|
| 스트릭 카드 | `GET /attendance/mine` | 파라미터 없음(서버의 오늘 기준). 응답 `{today, attendedToday, currentStreak, currentStreakStart, longestStreak, longestStreakStart, longestStreakEnd, thisWeek:[{date, attended}×7]}`. `thisWeek`는 항상 월~일 7개이고 오늘 이후는 `false`. 기록이 없으면 0과 null |

문구는 프론트에서 만듭니다. «오늘 운동하면 N+1일째»는 `!attendedToday && currentStreak>0`, «최고 기록 갱신 중»은 `currentStreak == longestStreak && longestStreakEnd ≥ 어제`일 때 표시합니다. 달력 `GET /reports/calendar`의 `consecutiveDays`도 같은 코드로 계산한 값이라 그대로 쓸 수 있습니다.

## 2회차: AI 리포트

| 화면 | API | 비고 |
|---|---|---|
| 지난 주 리포트 + AI 총평 | `GET /reports/weekly-report?week=YYYY-MM-DD` | `week`에는 그 주의 아무 날짜나 넣습니다(기본값은 지난주). **처음 조회하면 `aiSummarySource=PENDING`**(생성 시작)이고, 다시 조회하면 `LLM` 또는 `TEMPLATE_FALLBACK`입니다. 이번 주와 미래는 400 `R002` |
| 이번 주 요약(기존) | `GET /reports/weekly-summary` | 이미 연결함 |
| 세션 리포트(기존) | `GET /reports/session/{sessionId}` | 이미 연결함 |
| 패턴 | `GET /patterns/periodicity` · `/patterns/intensity-trend` · `/patterns/consistency` | 4주 이상의 데이터가 있어야 의미가 있음 |
| 다음 세션 추천 | `GET /recommendations/next-session` | |
| 목표 | `GET`/`POST /goals`, `PATCH`/`DELETE /goals/{goalId}` | 조회할 때 진행률을 계산하므로 프론트에서 갱신을 요청하지 않아도 됨 |

`weekly-report`는 2026-09-14에 머지했습니다(#758). 백엔드를 최신 main으로 실행해야 쓸 수 있습니다. PENDING일 때 보여 줄 화면(«분석 중…» + 다시 조회)이 필요합니다.

## 2회차: 종목 선택, 런지, 운동 set (2026-09-22 갱신. 종목 목록 API는 있고 런지와 세트는 나중에 진행)

| 항목 | 현재 | 필요한 작업 |
|---|---|---|
| **종목 선택**(지금 가능, AI 서버와 무관) | `GET /exercises`(2026-09-22 추가)가 `id·code·name·categoryName·analysisSupported…`를 반환합니다. 프론트는 `exercise.tsx`에 고정한 `exerciseId=1`과 `exerciseTypeOf()` switch를 응답의 `id`·`code`로 바꿉니다 | `analysisSupported=false`면 «준비 중»으로 표시합니다(숨길지는 화면에서 결정). 이 종목으로 세션을 시작하면 W007 |
| 런지(나중에) | DB에 종목은 있지만 `analysis_supported=FALSE`이고, AI 분석기는 `squat_analyzer.py` 하나뿐입니다 | AI 서버에 런지 분석기를 만든 뒤 `PATCH /admin/exercises/{id}/analysis-support`로 켭니다. 프론트에서 위 목록을 연결해 두면 켜는 즉시 보입니다. 설계: [`../decisions/lunge-and-set-backend.md`](../decisions/lunge-and-set-backend.md) |
| 운동 set | 구현 전입니다(BE-09). `SetSummaryFormatter`가 항상 «1세트 × N회»를 출력해 화면에만 세트처럼 보입니다 | proto, DB, API를 새로 만들어야 합니다. AI 서버의 세트 인식(AI-03)도 함께 필요합니다 |

런지와 세트는 2026-09-11에 **이번 학기 범위에서 뺐습니다**(발표는 스쿼트만, [`24-semester2-plan.md`](./24-semester2-plan.md) «뺀 것»). 2회차에 넣으려면 이 결정을 바꾸고 AI 서버 작업도 함께 계획해야 합니다. 프론트 화면만 먼저 만들면 연결할 API가 없습니다.

## 나중에: 관리자 페이지

`GET /admin/stats/overview` · `GET /admin/members` · `GET /admin/sessions` · `GET/POST/PATCH/DELETE /admin/exercises` · `/admin/categories` · `PATCH /admin/exercises/{id}/thresholds` · `/analysis-support`. ADMIN 토큰이 필요합니다. 관리자로 바꾸는 API는 없으므로 DB에서 `users.role='ADMIN'`으로 직접 바꾼 뒤 다시 로그인합니다.

## 일정

1차 사용자 테스트(10/12~16)에 **모임 기능이 있어야** 테스트하는 의미가 있습니다. 1회차 두 항목을 그 전에 끝내야 하고, 일정이 밀리면 리액션과 1:1 실시간 기능부터 뺍니다(재편성 표).
