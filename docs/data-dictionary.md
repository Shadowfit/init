# 데이터 사전

<!-- 손으로 고치지 않는다. 설명은 data-dictionary.json 에서 고치고 `python .github/scripts/data_dictionary.py` 로 다시 만든다. -->

`V72` 까지 적용한 빈 MySQL 에서 뽑았습니다. 테이블 45개, 컬럼 379개입니다. 설명은 [`data-dictionary.json`](data-dictionary.json) 이 정본이고, 설계 이유는 [데이터베이스 설계](05-database-design.md) 에 있습니다.

## 관계도

실선은 DB 의 외래 키, 점선은 외래 키 없이 값으로만 이어진 관계입니다.

```mermaid
erDiagram
    users ||--o{ app_events : "member_id"
    users ||--o{ content_reports : "target_owner_id"
    users ||--o{ content_reports : "reporter_id"
    users ||--o{ daily_logs : "member_id"
    users ||--o{ derived_value_changes : "member_id"
    exercise_sessions ||--o{ derived_value_changes : "session_id"
    group_events ||--o{ event_cheers : "event_id"
    users ||--o{ event_cheers : "member_id"
    group_events ||--o{ event_reactions : "event_id"
    users ||--o{ event_reactions : "member_id"
    exercises ||--o{ exercise_feedback_templates : "exercise_id"
    exercises ||--o{ exercise_references : "exercise_id"
    exercise_sessions ||--o{ exercise_rejected_attempts : "session_id"
    exercise_sessions ||--o{ exercise_session_sets : "session_id"
    users ||--o{ exercise_sessions : "member_id"
    exercises ||--o{ exercise_sessions : "exercise_id"
    categories ||--o{ exercises : "category_id"
    users ||--o{ goals : "member_id"
    workout_groups ||--o{ group_events : "group_id"
    users ||--o{ group_events : "sender_id"
    workout_groups ||--o{ group_invitations : "group_id"
    users ||--o{ group_invitations : "invitee_id"
    users ||--o{ group_invitations : "inviter_id"
    workout_groups ||--o{ group_members : "group_id"
    users ||--o{ group_members : "member_id"
    users ||--o{ health_consent_withdrawals : "member_id"
    users ||--o{ inquiries : "member_id"
    users ||--o{ member_blocks : "blocked_id"
    users ||--o{ member_blocks : "blocker_id"
    users ||--o{ member_consents : "member_id"
    users ||--o{ notifications : "recipient_id"
    users ||--o{ notifications : "sender_id"
    users ||--o{ password_reset_codes : "member_id"
    exercise_sessions ||..o{ pose_data : "session_id"
    users ||--o{ push_tokens : "member_id"
    users ||--o{ refresh_token : "member_id"
    exercise_sessions ||--o{ session_delivery : "session_id"
    exercise_sessions ||--o{ session_feedback_logs : "session_id"
    session_reports ||--o{ session_report_poses : "report_id"
    users ||--o{ session_reports : "member_id"
    exercise_sessions ||--o{ session_reports : "session_id"
    users ||--o{ social_accounts : "member_id"
    users ||--o{ trainer_assignments : "trainer_id"
    users ||--o{ trainer_assignments : "user_id"
    exercise_sessions ||--o{ verdict_reports : "session_id"
    users ||--o{ weekly_reports : "member_id"
    users ||--o{ workout_groups : "created_by"
```

## 등급과 보존

등급의 뜻과 DB 밖의 복사본은 [데이터 분류](27-data-classification.md)에 있습니다.

| 테이블 | 등급 | 책임지는 기능 | 보존 기간과 이유 | 지우는 작업 |
|---|---|---|---|---|
| `admin_changes` | 개인 | admin | 기한 없음. 설정 변경 기록 | 지우는 작업 없음 |
| `app_events` | 개인 | appevent | 90일 | 90일 뒤 삭제(AppFunnelService). 동의를 거두면 바로, 탈퇴 때 users 삭제에 따라 삭제(FK CASCADE) |
| `app_funnel_daily` | 내부 | appevent | 계속(하루 최대 11행) | 지우는 작업 없음 |
| `categories` | 공개 | exercise | 기한 없음 — 서비스 설정 값 | 관리자가 지울 때 |
| `content_reports` | 개인 | moderation | 탈퇴까지(처리방침 3절). 기간은 [법률 확인] | 신고자나 피신고자 탈퇴 |
| `daily_logs` | 민감 | report | 탈퇴까지(처리방침 3절) | 탈퇴 때 users 삭제에 따라 삭제(FK CASCADE) |
| `derived_value_changes` | 개인 | audit | 탈퇴·세션 삭제까지 | 탈퇴·세션 삭제 때 함께 삭제(FK CASCADE) |
| `event_cheers` | 개인 | group | 탈퇴까지(처리방침 3절) | 탈퇴 때 users 삭제에 따라 삭제(FK CASCADE), 작성자 삭제 |
| `event_reactions` | 개인 | group | 탈퇴까지(처리방침 3절) | 탈퇴 때 users 삭제에 따라 삭제(FK CASCADE) |
| `exercise_feedback_templates` | 공개 | exercise | 기한 없음 — 서비스 설정 값 | 관리자가 지울 때 |
| `exercise_references` | 공개 | exercise | 기한 없음 — 서비스 설정 값. 시범자의 좌표이며 회원 정보가 아님 | 시범 교체·종목 삭제 |
| `exercise_rejected_attempts` | 민감 | exercise | 세션 삭제·탈퇴까지. pose_data 와 달리 월 만료가 없음 | 세션 삭제·탈퇴 때 FK CASCADE |
| `exercise_session_sets` | 민감 | exercise | 세션 삭제·탈퇴까지 | 세션 삭제·탈퇴 때 FK CASCADE |
| `exercise_sessions` | 민감 | exercise | 세션 삭제·탈퇴까지 | 세션 삭제·탈퇴 |
| `exercises` | 공개 | exercise | 기한 없음 — 서비스 설정 값 | 관리자가 지울 때 |
| `goals` | 개인 | goal | 탈퇴까지(처리방침 3절) | 탈퇴 때 users 삭제에 따라 삭제(FK CASCADE) |
| `group_events` | 개인 | group | 모임이 있는 동안. 탈퇴한 회원의 글은 지움 | 탈퇴(GroupDetachment)·모임 해산 |
| `group_invitations` | 개인 | group | 탈퇴까지(처리방침 3절) | 탈퇴 때 users 삭제에 따라 삭제(FK CASCADE) |
| `group_members` | 개인 | group | 탈퇴까지(처리방침 3절). 나간 뒤에도 LEFT 행이 남음 | 탈퇴 때 users 삭제에 따라 삭제(FK CASCADE) |
| `health_consent_withdrawals` | 개인 | member | 다시 동의하거나 탈퇴할 때까지 | 다시 동의하면 삭제. 탈퇴 때 users 삭제에 따라 삭제(FK CASCADE) |
| `inquiries` | 개인 | inquiry | 탈퇴까지(처리방침 3절). 기간은 [법률 확인] | 탈퇴 때 users 삭제에 따라 삭제(FK CASCADE) |
| `job_runs` | 내부 | jobs | 계속(1년 약 2천 행) | 지우는 작업 없음 |
| `llm_daily_usage` | 내부 | llm | 계속(하루 1행) | 지우는 작업 없음 |
| `member_blocks` | 개인 | moderation | 탈퇴까지(처리방침 3절) | 탈퇴 때 users 삭제에 따라 삭제(FK CASCADE) |
| `member_consents` | 개인 | member | 탈퇴까지(처리방침 3절). 동의를 증명하려고 고치지 않음. 법정 보관 의무는 [법률 확인] | 탈퇴 때 users 삭제에 따라 삭제(FK CASCADE) |
| `member_erasures` | 개인 | member | 40일(2026-12-17 사용자 확정). 백업 복원 뒤 다시 지우려고 남김. 기간은 [법률 확인] | ErasureReplayService(매일 04:40) |
| `moderation_actions` | 개인 | moderation | 기한 없음. 관리자 조치 감사 기록 | 지우는 작업 없음 |
| `notices` | 공개 | notice | 기한 없음 — 서비스 설정 값 | 관리자가 지울 때 |
| `notifications` | 개인 | notification | 받는 회원이 탈퇴할 때까지. 보낸 회원이 탈퇴해도 문구는 남음 | 받는 회원 탈퇴 |
| `outbox_events` | 개인 | outbox | 보낸 것 7일, 실패 90일 | OutboxRetentionCleaner(1시간마다) |
| `password_reset_codes` | 개인 | member | 코드는 10분 뒤 못 씀. 만료된 행을 지우는 작업은 없음 | 다음 요청이 덮어씀·탈퇴 |
| `pose_data` | 민감 | exercise | 이번 달과 지난달(파티션). 원본 좌표는 오래 두지 않음 | 매일 04:00 파티션 DROP, 탈퇴 때 비동기 삭제 |
| `push_tokens` | 개인 | notification | 로그아웃·탈퇴까지 | 로그아웃·탈퇴 |
| `refresh_token` | 개인 | member | 토큰 만료 7일. 행은 다음 로그인·탈퇴까지 남음(해시) | 로그아웃·탈퇴 |
| `session_delivery` | 민감 | exercise | 세션 삭제·탈퇴까지 | 세션 삭제·탈퇴 때 FK CASCADE |
| `session_feedback_logs` | 민감 | exercise | 세션 삭제·탈퇴까지 | 세션 삭제·탈퇴 때 FK CASCADE |
| `session_report_poses` | 민감 | report | 세션 삭제·탈퇴까지. pose_data 만료 뒤에도 그림을 보여주려고 둠 | 세션 삭제·탈퇴 때 FK CASCADE |
| `session_reports` | 민감 | report | 세션 삭제·탈퇴까지 | 세션 삭제·탈퇴 때 FK CASCADE |
| `shedlock` | 내부 | config | 작업마다 한 줄, 덮어씀 | 지우는 작업 없음 |
| `social_accounts` | 개인 | member | 탈퇴할 때까지 | 탈퇴(회원 행과 함께 지워짐) |
| `trainer_assignments` | 개인 | coaching | 배정 해제·탈퇴까지 | 탈퇴 때 users 삭제에 따라 삭제(FK CASCADE) |
| `users` | 민감 | member | 탈퇴까지(처리방침 3절) | MemberService.deleteAccount |
| `verdict_reports` | 민감 | report | 세션 삭제·탈퇴까지 | 세션 삭제·탈퇴 때 FK CASCADE |
| `weekly_reports` | 민감 | report | 탈퇴까지(처리방침 3절) | 탈퇴 때 users 삭제에 따라 삭제(FK CASCADE) |
| `workout_groups` | 개인 | group | 모임이 해산될 때까지 | 모임 해산 |

## 회원

### app_events

운동 화면에서 어느 단계까지 했는지. 이용 기록 수집에 동의한 회원의 것만 있다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `member_id` | bigint |  |  | 인덱스, FK → users.id | 회원 |
| `event_id` | char(36) |  |  |  | 앱이 만든 무작위 번호. 회원 안에서 유일해 다시 보내도 한 번만 저장 |
| `attempt_id` | char(36) |  |  |  | 운동 화면을 열 때마다 새로 만드는 무작위 번호 |
| `name` | varchar(40) |  |  |  | 이벤트 이름. api/app-events.json 에 있는 것만 |
| `choice` | varchar(20) | O |  |  | 정해진 낱말. 예: denied |
| `detail` | varchar(20) | O |  |  | 카메라 위치 확인의 마지막 안내. 예: OUT_OF_FRAME |
| `ref_id` | bigint | O |  |  | 종목 번호나 세션 번호. 외래 키 없음 |
| `occurred_at` | datetime |  |  | 인덱스 | 휴대폰 시각. 받은 시각보다 5분 넘게 앞서면 받은 시각 |
| `received_at` | datetime |  |  |  | 서버가 받은 시각 |
| `app_version` | varchar(20) | O |  |  | 앱 버전 |

### health_consent_withdrawals

건강정보 동의를 거둔 상태인 회원. 백업을 복원한 뒤 건강정보를 다시 지우는 데 쓴다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `member_id` | bigint |  |  | PK, FK → users.id | 동의를 거둔 회원(기본 키) |
| `withdrawn_at` | timestamp |  |  |  | 거둔 시각 |

### inquiries

1:1 문의와 답변. 본인과 관리자만 본다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `member_id` | bigint |  |  | 인덱스, FK → users.id | 문의한 회원 |
| `category` | varchar(20) |  |  |  | 문의 분류(InquiryCategory) |
| `content` | varchar(1000) |  |  |  | 문의 내용 |
| `created_at` | datetime |  |  | 인덱스 | 문의한 시각 |
| `answer` | varchar(1000) | O |  |  | 답변. NULL = 답변 대기. 다시 답하면 덮어쓴다 |
| `answered_at` | datetime | O |  | 인덱스 | 답한 시각 |
| `answered_by` | varchar(100) | O |  |  | 답한 관리자 이메일. 회원에게 보내지 않는다 |
| `answer_read_at` | datetime | O |  |  | 회원이 답변을 읽은 시각. NULL = 안 읽음 |
| `diag_app_version` | varchar(20) | O |  |  | 앱 버전. 회원이 화면에서 보고 함께 보낸 기기 정보(이하 diag_). NULL = 보내지 않음 |
| `diag_os` | varchar(40) | O |  |  | 운영체제와 버전 |
| `diag_device` | varchar(60) | O |  |  | 기기 모델 이름 |
| `diag_pose_model` | varchar(20) | O |  |  | 관절 모델(full, lite, unsupported) |
| `diag_fps` | decimal(5,1) | O |  |  | 모델을 고를 때 잰 초당 처리 장수 |
| `diag_network` | varchar(20) | O |  |  | 연결 종류(wifi, cellular, none, other) |
| `diag_error_id` | varchar(64) | O |  |  | 마지막 서버 오류의 문의 번호(X-Request-Id) |
| `cause` | varchar(20) | O |  |  | 관리자가 고른 원인(InquiryCause). NULL = 아직 안 고름 |
| `issue_number` | int | O |  |  | 이어진 GitHub 이슈 번호 |
| `first_answered_at` | datetime | O |  |  | 처음 답한 시각. NULL = 답변 전이거나 V62 전에 답함 |
| `resolved_at` | datetime | O |  |  | 원인이 해결된 시각. NULL = 아직 |

### member_blocks

회원 차단. 저장은 한 방향이고 가림은 양방향이다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `blocker_id` | bigint |  |  | 인덱스, FK → users.id | 차단한 회원. 해제는 이 사람만 |
| `blocked_id` | bigint |  |  | 인덱스, FK → users.id | 차단당한 회원 |
| `created_at` | datetime |  |  |  | 만든 시각 |

### member_consents

약관·개인정보·건강정보 동의 기록. 고치지 않고 개정되면 새 행을 쌓는다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `member_id` | bigint |  |  | 인덱스, FK → users.id | 동의한 회원 |
| `consent_type` | varchar(30) |  |  |  | 동의 종류: TERMS, PRIVACY, HEALTH_INFO, COMMUNITY |
| `version` | varchar(20) |  |  |  | 동의한 문서 버전 |
| `agreed_at` | datetime |  |  |  | 동의한 시각 |
| `withdrawn_at` | datetime | O |  |  | 동의를 거둔 시각. NULL = 거두지 않음 |
| `active` | tinyint(1) | O | `1` |  | 1 = 살아 있는 동의, NULL = 거둔 동의. 같은 버전에 다시 동의한 행이 UNIQUE 에 걸리지 않게 한다 |

### member_erasures

탈퇴한 회원의 기록. 백업을 복원한 뒤 다시 지우려고 남기며 이름·이메일은 없다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `member_id` | bigint |  |  | PK | 지운 회원의 id. users 행이 없으므로 외래 키가 없다 |
| `member_created_at` | timestamp | O |  |  | 그 회원의 가입 시각. 복원 뒤 같은 id 를 받은 다른 사람을 지우지 않으려고 본다 |
| `erased_at` | timestamp |  |  | 인덱스 | 지운 시각 |

### notices

공지사항.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `title` | varchar(100) |  |  |  | 제목 |
| `content` | varchar(2000) |  |  |  | 본문 |
| `pinned` | tinyint(1) |  | `0` |  | 1 = 목록 위에 고정 |
| `published_at` | datetime | O |  |  | 게시 시각. NULL = 초안이거나 내린 글(회원에게 안 보임) |
| `created_at` | datetime |  |  |  | 만든 시각 |
| `updated_at` | datetime |  |  |  | 마지막으로 고친 시각 |
| `updated_by` | varchar(100) |  |  |  | 마지막으로 고친 관리자 이메일. 회원에게 보내지 않는다 |

### password_reset_codes

메일로 보낸 비밀번호 재설정 코드. 회원당 한 줄이고 다시 요청하면 덮어쓴다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `member_id` | bigint |  |  | PK, FK → users.id | 회원. 기본 키 |
| `code_hash` | varchar(255) |  |  |  | 6자리 코드의 BCrypt 해시 |
| `expires_at` | datetime |  |  |  | 이 시각이 지나면 못 쓴다 |
| `attempts` | int |  | `0` |  | 확인을 시도한 횟수 |

### refresh_token

refresh 토큰. 회원당 한 줄이라 새 로그인이 이전 로그인을 끊는다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `member_id` | bigint |  |  | PK, FK → users.id | 회원. 기본 키 |
| `token` | varchar(512) |  |  |  | 토큰의 SHA-256 해시(원문 아님) |
| `token_version` | bigint |  | `0` |  | 회전 세대 번호. 직전 세대인지 가리는 데만 쓴다 |
| `rotated_at` | datetime | O |  |  | 마지막 회전 시각. NULL = 회전한 적 없음(유예 없음) |

### social_accounts

회원에 연결한 구글·카카오 계정. 회원 한 명이 제공자마다 하나씩만 가진다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `member_id` | bigint |  |  | 인덱스, FK → users.id | 회원 |
| `provider` | varchar(20) |  |  | 인덱스 | 제공자: GOOGLE, KAKAO |
| `provider_user_id` | varchar(255) |  |  |  | 제공자가 준 회원 식별자(구글 sub, 카카오 회원번호) |
| `created_at` | datetime |  |  |  | 연결한 시각 |

### trainer_assignments

트레이너와 회원의 담당 관계. 회원 한 명의 트레이너는 한 명.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `trainer_id` | bigint |  |  | 인덱스, FK → users.id | 트레이너 회원 |
| `user_id` | bigint |  |  | UNIQUE, FK → users.id | 담당받는 회원. 중복 불가 |
| `created_at` | datetime |  | `CURRENT_TIMESTAMP` |  | 만든 시각 |

### users

계정, 신체 정보, 설정. 회원당 한 줄이고 탈퇴하면 행을 지운다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `email` | varchar(100) |  |  | UNIQUE | 로그인 이메일. 중복 불가 |
| `password` | varchar(255) | O |  |  | BCrypt 해시. 바꾸는 길은 MemberRepository.updatePassword 하나. NULL = 구글·카카오로만 가입 |
| `username` | varchar(50) |  |  | UNIQUE | 닉네임. 중복 불가 |
| `sex` | enum('MALE','FEMALE','NONE') | O | `NONE` |  | 성별: MALE, FEMALE, NONE. NULL = 아직 입력 안 함 |
| `role` | varchar(20) | O | `USER` |  | 권한: USER, ADMIN, TRAINER |
| `profile_image_url` | varchar(500) | O |  |  | 프로필 사진 주소. NULL = 없음 |
| `height` | decimal(5,1) | O |  |  | 키(cm). NULL = 입력 안 함 |
| `weight` | decimal(5,1) | O |  |  | 몸무게(kg). NULL = 입력 안 함 |
| `workout_level` | varchar(20) | O |  |  | 운동 숙련도: STARTER, BEGINNER, INTERMEDIATE, ADVANCED, EXPERT. NULL = 온보딩 전 |
| `selected_persona` | enum('BEGINNER','ADVANCED','DIET','REHAB') |  | `BEGINNER` |  | 안내 말투: BEGINNER, ADVANCED, DIET, REHAB. 자세 판정 기준과는 무관 |
| `preferred_url` | varchar(500) | O |  |  | 회원이 고른 참고 영상 주소. 세션 시작 조건이 아니고 AI 는 읽지 않는다 |
| `onboarding_completed` | tinyint(1) | O | `0` |  | 1 = 온보딩을 마침 |
| `tts_enabled` | tinyint(1) |  | `1` |  | 1 = 음성 안내 켬 |
| `tts_speed` | decimal(3,1) |  | `1.0` |  | 음성 안내 빠르기(배) |
| `created_at` | timestamp | O | `CURRENT_TIMESTAMP` | 인덱스 | 가입 시각. 복원 뒤 재삭제가 같은 회원인지 가릴 때도 쓴다 |
| `updated_at` | timestamp | O | `CURRENT_TIMESTAMP` |  | 마지막으로 고친 시각 |
| `suspended_until` | datetime | O |  | 인덱스 | 정지가 풀리는 시각. NULL = 정지된 적 없음, 과거 = 만료, 아주 먼 미래 = 영구 정지 |
| `credentials_changed_at` | datetime | O |  |  | 비밀번호를 마지막으로 바꾼 시각. 이보다 먼저 발급한 토큰은 거절. NULL = 바꾼 적 없음 |
| `workout_level_changed_at` | datetime | O |  |  | 운동 수준을 마지막으로 바꾸거나 지운 시각. 추천은 이보다 먼저 시작한 세션의 난이도를 잇지 않음. NULL = 바꾼 적 없음 |
| `height_enc` | varchar(100) | O |  |  | height 의 암호문(AES-256-GCM, v1: 접두). 지금은 쓰기만 한다 |
| `weight_enc` | varchar(100) | O |  |  | weight 의 암호문(AES-256-GCM, v1: 접두). 지금은 쓰기만 한다 |

## 운동

### categories

운동 분류. 관리자가 만들고 지운다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `name` | varchar(50) |  |  | UNIQUE | 분류 이름. 중복 불가 |
| `created_at` | datetime |  | `CURRENT_TIMESTAMP` |  | 만든 시각 |
| `updated_at` | datetime |  | `CURRENT_TIMESTAMP` |  | 마지막으로 고친 시각 |

### exercise_feedback_templates

종목·자세 결함·말투별 안내 문구.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `exercise_id` | bigint |  |  | 인덱스, FK → exercises.id | 종목 |
| `feedback_type` | varchar(30) |  |  |  | 자세 결함 종류(FeedbackType, 예: KNEE_IN) |
| `persona` | varchar(10) | O |  |  | 말투. NULL = 말투별 문구가 없을 때 쓰는 공통 문구 |
| `persona_key` | varchar(10) | O |  |  | persona 의 NULL 을 빈 문자열로 바꾼 생성 컬럼. 유일 제약 전용 |
| `message` | varchar(200) |  |  |  | 안내 문구 |
| `priority` | int |  | `100` |  | 여러 결함이 겹칠 때의 순서(작을수록 먼저) |
| `created_at` | timestamp | O | `CURRENT_TIMESTAMP` |  | 만든 시각 |

### exercise_references

시범 자세의 관절 좌표. 세션을 시작할 때 AI 서버로 보낸다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `exercise_id` | bigint |  |  | 인덱스, FK → exercises.id | 종목 |
| `timestamp_sec` | decimal(10,3) |  |  |  | 시범 영상 안의 시각(초) |
| `joint_coordinates` | json |  |  |  | 그 시각의 관절 좌표(JSON) |
| `created_at` | timestamp | O | `CURRENT_TIMESTAMP` |  | 만든 시각 |

### exercise_rejected_attempts

횟수로 인정하지 않은 시도. 가장 깊이 앉은 순간 한 장이고 점수·리포트에만 반영한다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `session_id` | bigint |  |  | 인덱스, FK → exercise_sessions.id | 세션 |
| `attempt_no` | int |  |  |  | 세션 안 미인정 시도 번호(1부터) |
| `reason` | varchar(32) |  |  |  | DEPTH_NOT_CONFIRMED, SPLIT_STANCE |
| `sync_rate` | decimal(5,2) |  |  |  | 인정 반복과 같은 식의 싱크로율(0~100) |
| `min_knee_angle` | decimal(5,2) | O |  |  | 그 순간의 무릎각(도). NULL = 모름 |
| `torso_tilt_deg` | double | O |  |  | 그 순간의 몸통 기울기(도). 0 = 직립 |
| `timestamp_sec` | decimal(10,3) |  |  |  | 세션 안 경과 시간(초). pose_data 와 같은 원점 |
| `joint_coordinates` | json | O |  |  | 그 순간의 관절 좌표(JSON) |
| `created_at` | datetime |  | `CURRENT_TIMESTAMP` |  | 만든 시각 |

### exercise_session_sets

세트별 결과. 세션이 완료될 때 pose_data 에서 계산한다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `session_id` | bigint |  |  | PK, FK → exercise_sessions.id | 세션 |
| `set_no` | int |  |  | PK | 세트 번호(1부터) |
| `reps` | int |  |  |  | 그 세트의 반복 수. 마지막 세트만 목표에 못 미칠 수 있다 |
| `avg_sync_rate` | decimal(5,2) | O |  |  | rep 가중 평균. NULL = 채점된 rep 없음(횟수만 세는 종목) |
| `started_sec` | double |  |  |  | 세트 첫 프레임의 timestamp_sec(초) |
| `ended_sec` | double |  |  |  | 세트 마지막 프레임의 timestamp_sec(초) |

### exercise_sessions

운동 1회. 점수는 0~100 이고 완료될 때 채운다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `member_id` | bigint |  |  | 인덱스, FK → users.id | 운동한 회원 |
| `exercise_id` | bigint |  |  | 인덱스, FK → exercises.id | 종목 |
| `reference_source` | varchar(500) | O |  |  | 시작할 때의 참고 영상 주소. 비어 있을 수 있다 |
| `start_time` | datetime |  |  | 인덱스 | 시작 시각(초 단위). pose_data.created_at 과 같은 값이어야 한다 |
| `end_time` | datetime | O |  |  | 끝난 시각. NULL = 진행 중 |
| `last_active_at` | datetime | O |  |  | 마지막 rep 이 들어온 시각. NULL = 아직 rep 없음. 타임아웃과 탈퇴 판정에 쓴다 |
| `total_reps` | int | O | `0` |  | 인정한 반복 수 |
| `avg_sync_rate` | decimal(5,2) | O |  |  | 평균 싱크로율(미인정 시도 포함). NULL = 측정 안 됨 |
| `max_sync_rate` | decimal(5,2) | O |  |  | 최고 싱크로율 |
| `min_sync_rate` | decimal(5,2) | O |  |  | 최저 싱크로율 |
| `calories_burned` | decimal(7,2) | O |  |  | 소모 칼로리(kcal). NULL = 계산 전 |
| `difficulty_level` | int | O | `1` |  | 세션 시작 때 추천한 난이도 |
| `target_reps_per_set` | int | O |  |  | 세트당 목표 횟수. NULL = 세트 도입 전 세션. 도중에 바꾸지 않는다 |
| `target_sets` | int | O |  |  | 목표 세트 수. NULL = 열린 세트 |
| `status` | enum('IN_PROGRESS','COMPLETED','CANCELLED','FAILED') | O | `IN_PROGRESS` | 인덱스 | IN_PROGRESS, COMPLETED, CANCELLED, FAILED |
| `version` | bigint |  | `0` |  | 낙관적 락 번호. AI 완료 통보와 타임아웃의 동시 수정을 막는다 |
| `created_at` | timestamp | O | `CURRENT_TIMESTAMP` |  | 만든 시각 |
| `session_nonce` | varchar(64) | O |  |  | 세션 소유 확인용 비밀값. 로그에 남기지 않는다. NULL = 도입 전 세션 |
| `ai_instance_endpoint` | varchar(128) | O |  |  | 배정한 AI 워커(host:port). NULL = 도입 전 세션 |
| `squat_depth_mode` | varchar(10) |  | `FULL` |  | 스쿼트 깊이 기준: FULL, HALF. 다른 종목에서는 읽지 않는다 |
| `measurement_status` | varchar(30) | O |  |  | 측정이 안 된 이유: NO_POSE, NOT_FULLY_VISIBLE, NO_REP. NULL = 측정됨이거나 도입 전 세션 |
| `completed_without_ai` | tinyint(1) |  | `0` |  | 1 = AI 완료 통보 없이 저장된 프레임만으로 완료 |
| `analysis_source` | varchar(10) | O |  |  | 프레임 입력 방식: SERVER(사진), DEVICE(좌표). NULL = 모름 |
| `pose_model` | varchar(30) | O |  |  | DEVICE 일 때 앱이 알린 관절 모델. 그 밖은 NULL |
| `judgement_rule` | varchar(40) | O |  |  | 횟수·자세를 판정한 규칙. NULL = 모름 |

### exercises

운동 종목과 AI 분석 설정. 서버가 1시간 캐시하므로 SQL 로 직접 바꾸면 늦게 반영된다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `name` | varchar(100) |  |  |  | 종목 이름 |
| `code` | varchar(32) | O |  | UNIQUE | AI 분석기를 고르는 키(SQUAT, LUNGE 등). NULL = 분석기 없는 종목 |
| `category_id` | bigint |  |  | 인덱스, FK → categories.id | 분류 |
| `description` | text | O |  |  | 설명. NULL 가능 |
| `preferred_url` | varchar(500) | O |  |  | 종목의 참고 영상 주소. NULL = 없음 |
| `reference_video_path` | varchar(500) | O |  |  | 기준 좌표를 뽑은 업로드 영상의 상대 경로. NULL = 업로드한 적 없음 |
| `target_joints` | json | O |  |  | 살펴볼 관절 목록(JSON). NULL 가능 |
| `expected_duration_minutes` | int | O | `15` |  | 예상 운동 시간(분). 활동이 없는 세션의 타임아웃 계산에 쓴다 |
| `analysis_supported` | tinyint(1) |  | `0` |  | 1 = AI 분석을 지원. 0 이면 세션을 열 수 없다 |
| `created_at` | timestamp | O | `CURRENT_TIMESTAMP` |  | 만든 시각 |
| `repetition_only` | tinyint(1) |  | `0` |  | 1 = 점수 없이 횟수만 세는 종목 |
| `sync_good_threshold` | decimal(5,2) |  | `80.00` |  | 싱크로율이 이 값 이상이면 정석(0~100) |
| `sync_warn_threshold` | decimal(5,2) |  | `60.00` |  | 이 값 이상이면 교정 필요, 미만이면 위험(0~100) |
| `reference_extraction_status` | varchar(16) | O |  |  | 기준 좌표 등록의 최근 상태: EXTRACTING, READY, FAILED. NULL = 등록 시도 없음 |
| `reference_extraction_error` | varchar(500) | O |  |  | FAILED 사유. 다른 상태에서는 NULL |
| `reference_extraction_at` | datetime | O |  |  | 위 상태가 바뀐 시각 |

### pose_data

인정한 반복의 프레임별 좌표와 점수. 월별 파티션이라 외래 키가 없다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키의 일부(created_at 과 함께) |
| `session_id` | bigint |  |  | 인덱스, → exercise_sessions.id | 세션 |
| `rep_number` | int |  | `0` |  | 회차(1부터). 0 = 모름 |
| `timestamp_sec` | decimal(10,3) |  |  |  | 세션 안 경과 시간(초) |
| `joint_coordinates` | json |  |  |  | 관절 좌표(JSON) |
| `sync_rate` | decimal(5,2) | O |  |  | 회차 점수. 한 회차의 모든 프레임이 같은 값. NULL = 횟수만 세는 종목 |
| `smoothed_knee_angle` | decimal(5,2) |  | `0.00` |  | 최근 3프레임으로 평활한 무릎각(도). 런지는 앞다리. 0 = 모름 |
| `feedback_message` | varchar(500) | O |  |  | AI 가 준 실시간 안내 문구 |
| `created_at` | timestamp |  | `CURRENT_TIMESTAMP` | PK | 세션 시작 시각(적재 시각이 아니다). 파티션 키이자 멱등 키의 일부 |
| `lead_leg` | varchar(5) | O |  |  | 런지의 앞다리: left, right. 그 밖은 NULL |
| `torso_tilt_deg` | double | O |  |  | 몸통이 수직에서 기운 각도(도). 0 = 직립. NULL = 도입 전 행 |
| `stagger_ratio` | double | O |  |  | 런지 보폭: 발목 거리 / 어깨-엉덩이 길이. 그 밖은 NULL |

### session_delivery

세션의 프레임과 회차가 휴대폰에서 DB 까지 오며 빠진 구간. 완료될 때 한 번 비교한다(#1454).

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `session_id` | bigint |  |  | PK, FK → exercise_sessions.id | 세션 |
| `app_frames_made` | int | O |  |  | 앱이 보내려고 만든 프레임 수. NULL = 옛 앱이거나 앱을 껐다 켠 세션 |
| `app_frames_discarded` | int | O |  |  | 그중 앱이 일부러 버린 수(일시정지·종료 때 남은 것, AI 배정 전) |
| `app_frames_uncertain` | int | O |  |  | 멈추거나 끝낼 때 보내던 중이라 닿았는지 모르는 수 |
| `ai_frames_received` | int | O |  |  | AI 가 받은 프레임 수. 다시 보낸 것은 한 번만 센다 |
| `ai_frames_judged` | int | O |  |  | 그중 판정에 쓴 수 |
| `reps_counted` | int | O |  |  | AI 가 센 총 횟수 |
| `reps_saved` | int | O |  |  | 완료 순간 pose_data 에 있던 회차 수 |
| `frames_lost` | int | O |  |  | 휴대폰→AI 에서 잃은 프레임 수. NULL = 모름 |
| `reps_lost_to_backend` | int | O |  |  | AI→백엔드에서 잃은 회차 수. NULL = 모름 |
| `reps_lost_to_db` | int | O |  |  | 백엔드→DB 에서 잃은 회차 수. NULL = 모름 |
| `lost_reps` | varchar(255) | O |  |  | 빠진 회차와 구간. 예: 3:AI_TO_BACKEND |
| `result` | varchar(10) | O |  |  | OK / LOST / UNKNOWN. NULL = 아직 비교 전 |
| `compared_at` | datetime(6) | O |  | 인덱스 | 비교한 시각 |

### session_feedback_logs

운동 중 AI 가 판정한 자세 결함. 세션·회차·종류마다 한 줄.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `session_id` | bigint |  |  | 인덱스, FK → exercise_sessions.id | 세션 |
| `rep_number` | int |  |  |  | 회차(1부터) |
| `feedback_type` | varchar(30) |  |  |  | 자세 결함 종류(FeedbackType) |
| `sync_rate_at_trigger` | decimal(5,2) | O |  |  | 판정 순간의 싱크로율 |
| `occurred_at` | datetime |  |  |  | 판정 시각. 표시·정렬용 |
| `created_at` | timestamp | O | `CURRENT_TIMESTAMP` |  | 만든 시각 |

### verdict_reports

«이 판정이 틀렸어요» 신고. 회차 하나에 한 건.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `session_id` | bigint |  |  | 인덱스, FK → exercise_sessions.id | 세션. 회원은 세션에서 알 수 있다 |
| `rep_counted` | tinyint(1) |  |  |  | 1 = rep_no 는 인정 회차, 0 = 미인정 시도 번호 |
| `rep_no` | int |  |  |  | 회차 또는 시도 번호 |
| `reason` | varchar(20) |  |  |  | SCORE_TOO_LOW, SCORE_TOO_HIGH, WRONG_FEEDBACK, NOT_A_REP, SHOULD_COUNT |
| `ai_good` | tinyint(1) |  |  |  | 신고 시점에 AI 가 좋은 자세로 봤는가 |
| `ai_sync_rate` | decimal(5,2) |  |  |  | 신고 시점의 AI 점수 |
| `ai_knee_angle` | decimal(5,2) | O |  |  | 신고 시점의 무릎각(도) |
| `ai_feedback` | varchar(200) | O |  |  | 그 회차의 교정 알림 종류. 여럿이면 쉼표 |
| `ai_reject_reason` | varchar(32) | O |  |  | 미인정 사유. 인정 회차면 NULL |
| `created_at` | datetime |  |  |  | 신고 시각 |
| `truth` | varchar(20) | O |  | 인덱스 | 관리자가 확인한 정답: GOOD, BAD, NOT_A_REP, UNKNOWN. NULL = 확인 전 |
| `reviewed_at` | datetime | O |  |  | 확인한 시각 |
| `reviewed_by` | varchar(100) | O |  |  | 확인한 관리자 이메일. 회원·라벨 파일에 내보내지 않는다 |

## 기록과 리포트

### daily_logs

날짜별 메모·기분·운동량. 회원·날짜마다 한 줄.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `member_id` | bigint |  |  | 인덱스, FK → users.id | 회원 |
| `log_date` | date |  |  |  | 날짜 |
| `memo` | text | O |  |  | 회원이 쓴 메모 |
| `total_exercise_time` | int | O | `0` |  | 그날 운동 시간 합(분) |
| `total_calories` | decimal(7,2) | O | `0.00` |  | 그날 소모 칼로리 합(kcal) |
| `mood` | enum('GREAT','GOOD','NORMAL','BAD','TERRIBLE') | O |  |  | 기분: GREAT, GOOD, NORMAL, BAD, TERRIBLE. NULL = 선택 안 함 |
| `created_at` | timestamp | O | `CURRENT_TIMESTAMP` |  | 만든 시각 |
| `updated_at` | timestamp | O | `CURRENT_TIMESTAMP` |  | 마지막으로 고친 시각 |

### goals

주간 목표. 달성량은 저장하지 않고 조회할 때 최근 7일로 계산한다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `member_id` | bigint |  |  | 인덱스, FK → users.id | 회원 |
| `goal_type` | enum('WEEKLY_SESSIONS','WEEKLY_MINUTES') |  |  |  | WEEKLY_SESSIONS(횟수), WEEKLY_MINUTES(분). 회원당 종류별 한 줄 |
| `target_value` | int |  |  |  | 목표값(횟수 또는 분) |
| `created_at` | datetime |  | `CURRENT_TIMESTAMP` |  | 만든 시각 |
| `updated_at` | datetime |  | `CURRENT_TIMESTAMP` |  | 마지막으로 고친 시각 |

### session_report_poses

리포트의 대표 프레임 좌표 한 장. pose_data 파티션을 지운 뒤에도 남긴다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `report_id` | bigint |  |  | PK, FK → session_reports.id | 리포트. 기본 키 |
| `joint_coordinates` | json |  |  |  | 가장 나빴던 회차의 대표 프레임 좌표(JSON) |

### session_reports

세션 리포트. 세션당 한 줄.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `member_id` | bigint |  |  | 인덱스, FK → users.id | 회원 |
| `session_id` | bigint |  |  | UNIQUE, FK → exercise_sessions.id | 세션 |
| `detailed_analysis` | json | O |  |  | 상세 분석(JSON). NULL = 조회할 때 다시 계산 |
| `improvement_tips` | text | O |  |  | AI 안전 리포트 자리. 아직 넣는 코드가 없어 늘 NULL |
| `created_at` | timestamp | O | `CURRENT_TIMESTAMP` |  | 만든 시각 |
| `updated_at` | datetime | O |  |  | 마지막으로 고친 시각 |

### weekly_reports

끝난 주의 AI 총평. 회원·주마다 한 줄이며 통계는 저장하지 않는다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `member_id` | bigint |  |  | 인덱스, FK → users.id | 회원 |
| `period_start` | date |  |  |  | 그 주 월요일 |
| `period_end` | date |  |  |  | 다음 주 월요일(이 날은 포함하지 않음) |
| `summary_source` | varchar(20) |  |  |  | PENDING, LLM, TEMPLATE_FALLBACK |
| `summary` | text | O |  |  | LLM 이 쓴 문장. 템플릿으로 대체했으면 NULL |
| `cited_metrics` | json | O |  |  | 검증을 통과한 인용 숫자(JSON) |
| `generation_model` | varchar(100) | O |  |  | 생성 모델 이름 |
| `prompt_version` | varchar(50) | O |  |  | 프롬프트 버전 |
| `fallback_reason` | varchar(100) | O |  |  | 템플릿으로 대체한 이유 |
| `generated_at` | datetime | O |  |  | PENDING 을 벗어난 시각 |
| `created_at` | datetime |  | `CURRENT_TIMESTAMP` |  | 만든 시각 |

## 모임과 알림

### content_reports

신고. 같은 사람은 같은 대상을 한 번만 신고한다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `reporter_id` | bigint |  |  | 인덱스, FK → users.id | 신고한 회원 |
| `target_type` | varchar(20) |  |  | 인덱스 | FEED_POST, CHEER, MEMBER |
| `target_id` | bigint |  |  |  | target_type 에 따라 group_events / event_cheers / users 의 id. 외래 키 없음 |
| `target_owner_id` | bigint |  |  | 인덱스, FK → users.id | 신고당한 회원 |
| `reason` | varchar(30) |  |  |  | 신고 사유(ReportReason) |
| `detail` | varchar(300) | O |  |  | 덧붙인 설명 |
| `status` | varchar(20) |  | `OPEN` | 인덱스 | OPEN, ACTIONED, DISMISSED |
| `created_at` | datetime |  |  |  | 신고 시각 |
| `resolved_at` | datetime | O |  |  | 처리 시각. NULL = 처리 전 |
| `resolved_by` | varchar(100) | O |  |  | 처리한 관리자 |
| `reported_text` | varchar(100) | O |  |  | 신고 당시 응원 문구. 응원이 아니면 NULL |

### event_cheers

피드 글의 응원 한마디. 글마다 회원당 한 줄.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `event_id` | bigint |  |  | 인덱스, FK → group_events.id | 피드 글 |
| `member_id` | bigint |  |  | 인덱스, FK → users.id | 응원한 회원 |
| `message` | varchar(100) |  |  |  | 응원 문구 |
| `created_at` | datetime |  | `CURRENT_TIMESTAMP` |  | 만든 시각 |
| `updated_at` | datetime |  | `CURRENT_TIMESTAMP` |  | 마지막으로 고친 시각 |
| `moderation_status` | varchar(20) | O |  |  | NULL = 정상, HIDDEN = 신고 누적 숨김, REMOVED = 관리자 삭제 |
| `withdrawn` | tinyint(1) |  | `0` |  | 1 = 신고가 걸린 응원을 작성자가 지움(행은 남기고 안 보임). 다시 쓰면 풀린다 |

### event_reactions

피드 글의 리액션. 글·회원·종류마다 한 줄.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `event_id` | bigint |  |  | 인덱스, FK → group_events.id | 피드 글 |
| `member_id` | bigint |  |  | 인덱스, FK → users.id | 누른 회원 |
| `kind` | varchar(20) |  |  |  | HEART, FIRE |
| `created_at` | datetime |  | `CURRENT_TIMESTAMP` |  | 만든 시각 |

### group_events

모임 피드. 모임 안에서 seq 순서로 쌓인다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `group_id` | bigint |  |  | 인덱스, FK → workout_groups.id | 모임 |
| `seq` | bigint |  |  |  | 모임 안 순번. 끊긴 뒤 이어 받는 기준 |
| `event_type` | varchar(50) |  |  |  | 글 종류(예: MEMBER_JOINED, SESSION_COMPLETED) |
| `sender_id` | bigint | O |  | 인덱스, FK → users.id | 보낸 회원. NULL = 시스템 글 |
| `payload` | text |  |  |  | 글 내용(JSON 문자열) |
| `source_id` | bigint | O |  |  | 자동 글의 원천 id(SESSION_COMPLETED 면 세션 id). 중복 발행 방지용, 외래 키 없음 |
| `created_at` | datetime |  | `CURRENT_TIMESTAMP` |  | 만든 시각 |
| `moderation_status` | varchar(20) | O |  |  | NULL = 정상, HIDDEN = 신고 누적 숨김, REMOVED = 관리자 삭제 |

### group_invitations

모임 초대.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `group_id` | bigint |  |  | 인덱스, FK → workout_groups.id | 모임 |
| `inviter_id` | bigint |  |  | 인덱스, FK → users.id | 초대한 회원 |
| `invitee_id` | bigint |  |  | 인덱스, FK → users.id | 초대받은 회원 |
| `status` | varchar(20) |  |  |  | PENDING, ACCEPTED, DECLINED |
| `created_at` | datetime |  | `CURRENT_TIMESTAMP` |  | 만든 시각 |
| `responded_at` | datetime | O |  |  | 응답한 시각. NULL = 응답 전 |

### group_members

모임 가입 관계. 다시 들어오면 새 행 없이 되살린다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `group_id` | bigint |  |  | 인덱스, FK → workout_groups.id | 모임 |
| `member_id` | bigint |  |  | 인덱스, FK → users.id | 회원 |
| `role` | varchar(20) |  |  |  | OWNER, MEMBER |
| `status` | varchar(20) |  |  |  | ACTIVE, LEFT |
| `joined_at` | datetime |  | `CURRENT_TIMESTAMP` |  | 가입 시각 |

### moderation_actions

관리자 조치 감사 기록. 지우지 않는다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `admin_email` | varchar(100) |  |  |  | 조치한 관리자 이메일 |
| `action` | varchar(30) |  |  |  | REMOVE_CONTENT, RESTORE_CONTENT, DISMISS_REPORT, SUSPEND, UNSUSPEND |
| `target_type` | varchar(20) |  |  | 인덱스 | FEED_POST, CHEER, MEMBER |
| `target_id` | bigint |  |  |  | 대상 id. 종류에 따라 다른 표, 외래 키 없음 |
| `reason` | varchar(300) | O |  |  | 조치 사유 |
| `created_at` | datetime |  |  |  | 조치 시각 |

### notifications

재촉·응원 알림. 하루에 같은 사람에게 종류별 한 번.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `sender_id` | bigint | O |  | 인덱스, FK → users.id | 보낸 회원. 탈퇴하면 NULL |
| `recipient_id` | bigint |  |  | 인덱스, FK → users.id | 받는 회원 |
| `type` | varchar(50) |  |  |  | NUDGE, CHEER |
| `target_date` | date |  |  |  | 하루 한 번을 가르는 날짜(서버 날짜) |
| `message` | varchar(100) | O |  |  | 응원 본문. NUDGE 는 NULL |
| `read_at` | datetime | O |  |  | 읽은 시각. NULL = 안 읽음 |
| `created_at` | datetime |  | `CURRENT_TIMESTAMP` |  | 만든 시각 |

### push_tokens

휴대폰 푸시 토큰. 토큰은 마지막으로 등록한 계정 것이다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `member_id` | bigint |  |  | 인덱스, FK → users.id | 회원 |
| `token` | varchar(255) |  |  | UNIQUE | Expo 푸시 토큰. 중복 불가 |
| `platform` | varchar(10) |  |  |  | IOS, ANDROID. 진단용 |
| `created_at` | datetime |  | `CURRENT_TIMESTAMP` |  | 만든 시각 |
| `updated_at` | datetime | O |  |  | 마지막으로 등록한 시각. 만료 판정에 쓰지 않는다 |

### workout_groups

모임.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `name` | varchar(100) |  |  |  | 모임 이름 |
| `created_by` | bigint |  |  | 인덱스, FK → users.id | 만든 회원 표시. 탈퇴하면 그룹장에게 옮긴다(안 옮기면 모임이 함께 지워진다) |
| `next_seq` | bigint |  | `0` |  | 다음 피드 글에 줄 seq. 행 잠금으로 늘린다 |
| `created_at` | datetime |  | `CURRENT_TIMESTAMP` |  | 만든 시각 |
| `description` | varchar(255) | O |  |  | 한 줄 소개. NULL 가능 |
| `invite_code` | char(8) |  |  | UNIQUE | 참여 코드 8자리. 모임당 하나, 그룹장이 새로 만들 수 있다 |

## 서버 운영

### admin_changes

관리자 웹에서 바꾼 판정 설정의 이력. 이유만 나중에 고칠 수 있다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `changed_at` | datetime |  |  | 인덱스 | 바꾼 시각 |
| `changed_by` | varchar(100) | O |  |  | 바꾼 관리자 이메일. NULL = 관리자 요청 밖에서 바뀜 |
| `exercise_id` | bigint |  |  |  | 대상 종목. 종목을 지워도 남도록 외래 키 없음 |
| `summary` | varchar(300) |  |  |  | 무엇을 무엇으로 바꿨나 |
| `reason` | varchar(300) | O |  |  | 이유. NULL = 아직 안 적음 |

### app_funnel_daily

운동 화면에서 멈춘 단계의 하루 개수. 회원 번호가 없다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `counted_on` | date |  |  | 인덱스 | 운동 화면을 연 날(서울 날짜) |
| `stage` | varchar(30) |  |  |  | 가장 멀리 간 단계(AppFunnelStage) |
| `attempts` | int |  |  |  | 그날 이 단계까지 간 횟수 |

### derived_value_changes

저장해 둔 점수·세트·일지 합계를 관리자가 다시 계산해 바꾼 기록. 값 하나에 한 줄이고 고치지 않는다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `changed_at` | datetime |  |  |  | 바꾼 시각 |
| `changed_by` | varchar(100) |  |  |  | 다시 계산한 관리자 이메일 |
| `member_id` | bigint |  |  | 인덱스, FK → users.id | 값의 주인 |
| `session_id` | bigint | O |  | 인덱스, FK → exercise_sessions.id | 세션 값을 바꿨을 때의 세션. NULL = 일지 |
| `log_date` | date | O |  |  | 일지 합계를 바꿨을 때의 날짜. NULL = 세션 |
| `field` | varchar(40) |  |  |  | 바꾼 값(avg_sync_rate, set_3, total_exercise_time 등) |
| `before_value` | varchar(100) | O |  |  | 바꾸기 전 값. NULL = 비어 있었음. 칼로리는 늘 NULL |
| `after_value` | varchar(100) | O |  |  | 바꾼 뒤 값. NULL = 비움. 칼로리는 늘 NULL |

### job_runs

하루 한 번 도는 작업의 실행 기록. 같은 날짜를 다시 돌리면 한 줄 더 생긴다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `job_name` | varchar(64) |  |  | 인덱스 | 작업 이름(DailyJob) |
| `target_date` | date |  |  |  | 어느 날 치인가(서울 날짜) |
| `status` | varchar(20) |  |  |  | RUNNING, SUCCESS, FAILED, ABANDONED(시작만 있고 끝이 없다) |
| `started_at` | datetime(6) |  |  |  | 시작 시각 |
| `finished_at` | datetime(6) | O |  |  | 끝난 시각. 도중에 죽으면 NULL |
| `affected_count` | bigint | O |  |  | 처리하거나 찾은 건수. 실패하면 NULL |
| `error` | varchar(100) | O |  |  | 예외 종류만. 메시지는 남기지 않는다 |

### llm_daily_usage

하루치 LLM 호출 수와 비용. 하루 상한을 재시작과 상관없이 지키는 데 쓴다. 회원별이 아니라 서비스 전체 합이다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `usage_date` | date |  |  | PK | 서울 날짜. 기본 키 |
| `calls` | int |  |  |  | 부르기 전에 올린 호출 수. 실패와 재시도도 센다 |
| `cost_micro_usd` | bigint |  |  |  | 100만분의 1달러. 토큰 수 × 설정한 단가라 실제 청구액과 다를 수 있다 |

### outbox_events

다른 서버로 보낼 메시지. 도메인 변경과 같은 트랜잭션에 넣고 발행기가 보낸다.

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint |  | 자동 증가 | PK | 기본 키 |
| `aggregate_type` | varchar(50) |  |  |  | 대상 종류 이름표(SESSION, NOTIFICATION 등) |
| `aggregate_id` | bigint |  |  |  | 대상 id. 종류에 따라 다른 표, 외래 키 없음 |
| `event_type` | varchar(50) |  |  | 인덱스 | STOP_ANALYSIS, REATTACH_ANALYSIS, PUSH_NOTIFICATION, SESSION_COMPLETED, GENERATE_WEEKLY_REPORT, PURGE_MEMBER_DATA, UNLINK_KAKAO |
| `payload` | json |  |  |  | 메시지 본문(JSON) |
| `correlation_id` | varchar(64) | O |  |  | 원 요청의 추적 id |
| `status` | enum('PENDING','PROCESSING','SENT','FAILED') |  | `PENDING` | 인덱스 | PENDING, PROCESSING, SENT, FAILED |
| `retry_count` | int |  | `0` |  | 재시도 횟수 |
| `next_retry_at` | datetime | O |  |  | 다음 시도 시각. NULL = 바로 대상 |
| `locked_by` | varchar(64) | O |  |  | 선점한 발행기의 인스턴스 id |
| `lock_expires_at` | datetime | O |  |  | 선점 만료. 지난 PROCESSING 은 다시 가져간다 |
| `sent_at` | datetime | O |  |  | 보낸 시각. NULL = 아직 |
| `created_at` | timestamp | O | `CURRENT_TIMESTAMP` |  | 만든 시각 |
| `last_error` | varchar(500) | O |  |  | 마지막 실패 원인 |
| `requeue_count` | int |  | `0` |  | 관리자가 FAILED 를 다시 보낸 횟수 |
| `last_requeued_at` | datetime | O |  |  | 마지막으로 다시 보낸 시각 |
| `last_requeued_by` | varchar(100) | O |  |  | 다시 보낸 관리자 |

### shedlock

예약 작업이 여러 서버에서 겹쳐 돌지 않게 하는 잠금(ShedLock).

| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |
|---|---|---|---|---|---|
| `name` | varchar(64) |  |  | PK | 작업 이름 |
| `lock_until` | timestamp(3) |  |  |  | 이 시각까지 잠금(DB 시계) |
| `locked_at` | timestamp(3) |  | `CURRENT_TIMESTAMP(3)` |  | 잡은 시각 |
| `locked_by` | varchar(255) |  |  |  | 잡은 서버 |
