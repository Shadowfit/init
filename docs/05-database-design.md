# 데이터베이스 설계

실제 스키마는 [`backend/src/main/resources/db/migration/`](../backend/src/main/resources/db/migration/)에 있는 Flyway 파일로 만듭니다. 처음 구조는 `V1__baseline.sql`이고, 바뀐 내용은 `V2`부터 순서대로 쌓여 있습니다. 모든 테이블·컬럼의 타입과 뜻은 [데이터 사전](data-dictionary.md)에 있고, 마이그레이션에서 자동으로 만들어 PR 에서 대조합니다. 이 문서는 설계 이유를 설명합니다. 문서와 마이그레이션 파일이 다르면 마이그레이션 파일이 맞습니다.

- DB: MySQL 8.4.13, InnoDB, `utf8mb4`
- 부하 측정은 MySQL 8.0에서 했습니다.

## 테이블 목록

### 회원

| 테이블 | 저장하는 내용 | 눈여겨볼 점 |
|---|---|---|
| `users` | 계정, 신체 정보, 페르소나, 음성 안내 설정 | 이메일과 `username`은 각각 UNIQUE |
| `refresh_token` | refresh 토큰 | 회원당 1건. 원문 대신 해시를 저장 |
| `social_accounts` | 회원에 연결한 구글·카카오 계정 | 제공자마다 1건. 소셜로만 가입하면 `users.password` 가 NULL |
| `password_reset_codes` | 메일로 보낸 비밀번호 재설정 코드 | 회원당 1건. 코드는 BCrypt로 저장하고 10분 뒤 못 씀 |
| `member_consents` | 약관·개인정보·건강정보·이용 기록 동의 기록 | 회원·동의 종류·문서 버전마다 1건 |
| `app_events` | 운동 화면에서 어느 단계까지 했는지 | 이용 기록 수집에 동의한 회원만. 90일 뒤 삭제 |
| `app_funnel_daily` | 위 기록의 단계별 하루 개수 | 회원 번호 없음 |
| `member_blocks` | 차단한 회원 | |
| `member_erasures` | 탈퇴한 회원의 id와 가입 시각 | 백업을 복원했을 때 탈퇴한 회원을 다시 지우려고 남김. 이메일·이름은 없음 |
| `inquiries` | 1:1 문의와 답변 | 문의 1건에 답변 하나. 본인과 관리자만 봄. 탈퇴하면 함께 삭제 |
| `notices` | 공지사항 | `published_at`이 비면 초안이거나 내린 글 |

### 운동

| 테이블 | 저장하는 내용 | 눈여겨볼 점 |
|---|---|---|
| `categories` | 운동 분류 | |
| `exercises` | 운동 종목, AI 분석 여부, 싱크로율 판정 기준 | `code`가 AI 분석기를 고르는 키 |
| `exercise_references` | 시범 자세의 관절 좌표 | 세션을 시작할 때 AI 서버로 전달 |
| `exercise_sessions` | 운동 1회의 시작·종료·상태·횟수·점수 | `version`으로 동시 수정 감지 |
| `exercise_session_sets` | 세트별 횟수와 평균 싱크로율 | 세션이 끝날 때 계산해 저장 |
| `pose_data` | 반복 동작의 프레임별 관절 좌표와 점수 | 월별 파티션, FK 없음 |
| `exercise_rejected_attempts` | 횟수로 인정하지 않은 시도 | 점수와 리포트에만 반영 |
| `exercise_feedback_templates` | 종목·자세 결함·페르소나별 안내 문구 | |
| `session_feedback_logs` | 운동 중 감지한 자세 결함 | 세션·회차·결함 종류마다 1건 |
| `verdict_reports` | «이 판정이 틀렸어요» 신고 | 회차 하나에 1건. 관리자가 정답을 적음 |

### 기록과 리포트

| 테이블 | 저장하는 내용 | 눈여겨볼 점 |
|---|---|---|
| `daily_logs` | 날짜별 메모, 기분, 운동 시간, 칼로리 | 회원·날짜마다 1건 |
| `session_reports` | 세션 리포트 | 세션당 1건 |
| `weekly_reports` | 끝난 주의 AI 총평 | 회원·주마다 1건 |
| `goals` | 주간 목표(횟수 또는 시간) | |

### 모임과 알림

| 테이블 | 저장하는 내용 |
|---|---|
| `workout_groups` | 모임과 초대 코드 |
| `group_members` | 모임 구성원, 역할, 상태 |
| `group_invitations` | 초대 |
| `group_events` | 모임 피드. 모임 안에서 `seq` 순서로 쌓임 |
| `event_reactions` / `event_cheers` | 피드 글의 리액션 / 응원 한마디 |
| `notifications` | 재촉·응원 알림 |
| `push_tokens` | 휴대폰 푸시 토큰 |
| `trainer_assignments` | 트레이너와 회원의 담당 관계 |
| `content_reports` / `moderation_actions` | 신고 / 관리자 조치 기록 |

### 서버 운영

| 테이블 | 저장하는 내용 |
|---|---|
| `outbox_events` | 다른 서버로 보내야 할 메시지 |
| `shedlock` | 여러 서버가 같은 스케줄 작업을 동시에 실행하지 않게 막는 잠금 |
| `flyway_schema_history` | 적용한 마이그레이션 이력(Flyway가 만듦) |

## 주요 테이블

아래 SQL은 설계를 설명하려고 주요 컬럼만 추렸습니다.

### exercises

```sql
CREATE TABLE exercises (
    id                          BIGINT AUTO_INCREMENT PRIMARY KEY,
    category_id                 BIGINT,
    name                        VARCHAR(100) NOT NULL,
    code                        VARCHAR(32) NULL UNIQUE,   -- SQUAT, LUNGE 등. NULL이면 AI 분석기가 없음
    analysis_supported          BOOLEAN,                   -- AI 분석 사용 여부
    repetition_only             BOOLEAN,                   -- 횟수만 세는 종목인지(런지)
    expected_duration_minutes   INT DEFAULT 15,
    reference_video_path        VARCHAR(500),              -- 관리자가 올린 mp4 경로
    reference_extraction_status VARCHAR(16),               -- EXTRACTING, READY, FAILED. NULL이면 등록한 적 없음
    reference_extraction_error  VARCHAR(500),
    reference_extraction_at     DATETIME,
    sync_good_threshold         DECIMAL(5,2) NOT NULL DEFAULT 80.00,
    sync_warn_threshold         DECIMAL(5,2) NOT NULL DEFAULT 60.00
);
```

**판정 기준은 종목마다 한 쌍입니다.** 싱크로율이 80 이상이면 정석, 60 이상이면 교정 필요, 60 미만이면 위험으로 표시합니다. 처음에는 페르소나별 기준 4개를 두었지만 실제로 읽는 코드가 없어 `V34`에서 삭제했습니다. AI 서버와 앱은 세션을 시작할 때 같은 값을 받습니다.

**시범 자세를 등록한 결과도 저장합니다.** 관리자가 영상을 올리면 `EXTRACTING`이 되고, AI 서버가 좌표를 보내면 `READY`, 실패하면 `FAILED`로 바뀝니다. 실패해도 이전에 등록한 좌표는 지우지 않습니다. 10분 넘게 `EXTRACTING`이면 조회할 때 `FAILED`로 보여 줍니다.

### exercise_references

```sql
CREATE TABLE exercise_references (
    id                BIGINT AUTO_INCREMENT PRIMARY KEY,
    exercise_id       BIGINT NOT NULL,
    timestamp_sec     DECIMAL(10,3) NOT NULL,
    joint_coordinates JSON NOT NULL,
    created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (exercise_id) REFERENCES exercises(id) ON DELETE CASCADE,
    INDEX idx_exercise_ref_id (exercise_id)
);
```

관리자가 mp4 영상을 올리면 AI 서버가 좌표를 뽑아 저장합니다. 관리자 웹의 3D 시범 자세를 바로 등록할 수도 있습니다. YouTube 주소는 받지 않습니다.

### exercise_sessions

```sql
CREATE TABLE exercise_sessions (
    id                   BIGINT AUTO_INCREMENT PRIMARY KEY,
    member_id            BIGINT NOT NULL,
    exercise_id          BIGINT NOT NULL,
    start_time           DATETIME NOT NULL,
    end_time             DATETIME,
    last_active_at       DATETIME,                -- 마지막으로 동작 데이터가 들어온 시각
    total_reps           INT DEFAULT 0,
    avg_sync_rate        DECIMAL(5,2),
    max_sync_rate        DECIMAL(5,2),
    min_sync_rate        DECIMAL(5,2),
    calories_burned      DECIMAL(7,2),            -- 체중을 모르면 NULL
    target_reps_per_set  INT NULL,
    target_sets          INT NULL,                -- NULL이면 세트 수를 정하지 않음
    squat_depth_mode     VARCHAR(10),             -- FULL, HALF
    session_nonce        VARCHAR(64),             -- 앱이 AI 서버에 좌표를 보낼 때 쓰는 값
    ai_instance_endpoint VARCHAR(128),
    measurement_status   VARCHAR(30) NULL,        -- 측정하지 못한 이유. NULL이면 정상
    analysis_source      VARCHAR(10) NULL,        -- 관절을 찾은 곳
    pose_model           VARCHAR(30) NULL,
    judgement_rule       VARCHAR(40) NULL,        -- 횟수·자세를 판정한 규칙. 예: r1-80-60
    status               ENUM('IN_PROGRESS','COMPLETED','CANCELLED','FAILED'),
    version              BIGINT NOT NULL DEFAULT 0,
    FOREIGN KEY (member_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (exercise_id) REFERENCES exercises(id)
);
```

- **동시 수정:** AI 서버의 완료 결과와 타임아웃 스케줄러가 같은 세션을 동시에 수정할 수 있습니다. `version`으로 충돌을 감지하고, 완료 처리는 최대 3회 다시 시도합니다.
- **타임아웃:** `last_active_at`에서 10분이 지나면 세션을 정리합니다. 아직 한 회도 하지 않은 세션은 시작 시각, 예상 운동 시간, 30분을 더한 시각을 기준으로 봅니다. 자세한 내용은 [세션 타임아웃](./15-session-timeout-guide.md)에 있습니다.

### exercise_session_sets

세션이 끝나면 Spring이 `pose_data`의 회차를 `ceil(rep_number / target_reps_per_set)`로 묶어 세트별 결과를 저장합니다. 기본키는 `(session_id, set_no)`이고, 횟수만 세는 종목은 `avg_sync_rate`가 NULL입니다.

`pose_data`에는 세트 번호를 따로 넣지 않았습니다. 목표 횟수에 도달할 때마다 세트가 바뀌어 회차 번호로 계산할 수 있기 때문입니다. `pose_data`는 보존 기간이 지나면 삭제하므로 세트 결과는 별도 테이블에 남깁니다. 설계 과정은 [런지와 세트 설계](./decisions/lunge-and-set-backend.md) §7에 있습니다.

### pose_data

```sql
CREATE TABLE pose_data (
    id                  BIGINT AUTO_INCREMENT,
    session_id          BIGINT NOT NULL,
    rep_number          INT NOT NULL DEFAULT 0,          -- 1부터 시작. 0이면 알 수 없음
    timestamp_sec       DECIMAL(10,3) NOT NULL,
    joint_coordinates   JSON NOT NULL,
    sync_rate           DECIMAL(5,2) NULL,               -- 같은 회차의 프레임은 값이 같음
    smoothed_knee_angle DECIMAL(5,2) NOT NULL DEFAULT 0.00,
    lead_leg            VARCHAR(5) NULL,                 -- 런지에서 앞에 둔 다리
    torso_tilt_deg      DOUBLE NULL,
    stagger_ratio       DOUBLE NULL,
    feedback_message    VARCHAR(500),
    created_at          TIMESTAMP NOT NULL,
    PRIMARY KEY (id, created_at),
    UNIQUE KEY uk_pose_event (session_id, rep_number, timestamp_sec, created_at),
    INDEX idx_session_timestamp (session_id, timestamp_sec)
) PARTITION BY RANGE (UNIX_TIMESTAMP(created_at)) (...);
```

한 회가 끝날 때마다 AI 서버가 그 회차의 프레임을 묶어 보냅니다. 같은 묶음이 다시 와도 `uk_pose_event` 때문에 중복으로 저장되지 않습니다.

**FK를 뺀 이유:** MySQL에서는 FK가 있는 테이블을 파티션으로 나눌 수 없습니다. 오래된 좌표를 `DELETE` 대신 `DROP PARTITION`으로 지우려고 FK를 뺐습니다. 세션이 있는지는 `PoseDataService`가 확인하고, 회원이 탈퇴하면 애플리케이션이 좌표를 지웁니다. 비교한 방법은 [파티션과 FK 결정](./decisions/pose-data-partition-fk-tradeoff.md)에 정리했습니다.

**보존 기간:** 이번 달과 직전 달의 데이터만 남기고 오래된 파티션은 매월 자동으로 삭제합니다.

### exercise_rejected_attempts

```sql
CREATE TABLE exercise_rejected_attempts (
    id                BIGINT AUTO_INCREMENT PRIMARY KEY,
    session_id        BIGINT NOT NULL,
    attempt_no        INT NOT NULL,            -- 세션 안에서 1부터 시작
    reason            VARCHAR(32) NOT NULL,    -- DEPTH_NOT_CONFIRMED, SPLIT_STANCE
    sync_rate         DECIMAL(5,2) NOT NULL,
    min_knee_angle    DECIMAL(5,2) NULL,
    torso_tilt_deg    DOUBLE NULL,
    timestamp_sec     DECIMAL(10,3) NOT NULL,
    joint_coordinates JSON NULL,
    created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_rejected_attempt (session_id, attempt_no),
    FOREIGN KEY (session_id) REFERENCES exercise_sessions(id) ON DELETE CASCADE
);
```

앉았다 일어났지만 자세가 기준에 못 미쳐 횟수로 세지 않은 시도입니다. AI 서버가 가장 깊이 앉은 순간의 값을 보냅니다. 횟수와 세트에는 넣지 않고 평균 싱크로율과 리포트에만 반영합니다.

- `pose_data`에 구분 컬럼을 추가하지 않았습니다. 이전 버전의 백엔드가 구분 값을 모르면 인정하지 않은 시도까지 횟수로 저장하기 때문입니다.
- 저장할 때는 세션의 `last_active_at`을 먼저 수정하고 INSERT합니다. 순서를 바꾸면 같은 요청이 동시에 들어왔을 때 데드락이 발생합니다. MySQL에서 직접 재현해 확인했습니다.
- 설계 과정은 [횟수와 점수의 기준](./decisions/counted-reps-vs-scored-attempts.md)에 있습니다.

### session_reports

```sql
CREATE TABLE session_reports (
    id                       BIGINT AUTO_INCREMENT PRIMARY KEY,
    member_id                BIGINT NOT NULL,
    session_id               BIGINT NOT NULL,
    detailed_analysis        JSON,    -- 회차별 점수, 깊이, 상체 기울기 등
    improvement_tips         TEXT,
    created_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at               DATETIME NULL,
    FOREIGN KEY (member_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (session_id) REFERENCES exercise_sessions(id) ON DELETE CASCADE,
    UNIQUE KEY uk_report_session (session_id)
);
```

원래 이름은 `reports`였고 주간·월간 리포트도 함께 담으려 했습니다. 하지만 세션 id가 필수라 주간·월간 데이터를 넣을 수 없었습니다. `V16`에서 이름을 바꾸고 `report_type`을 지웠습니다. 늘 비어 있던 `summary`·`comparison_with_previous`는 `V66`에서 지웠습니다. 주간 통계는 조회할 때 계산하고, 주간 AI 총평만 `weekly_reports`에 저장합니다.

### session_report_poses

리포트에 그리는 자세는 가장 아쉬웠던 회차의 대표 프레임 **한 장**입니다. 세션을 완료할 때 그 좌표를 `pose_data`에서 이 표로 복사합니다. `pose_data`는 이번 달과 지난달 것만 남기므로, 복사하지 않으면 리포트는 남고 자세 그림만 사라집니다([결정 문서](./decisions/representative-frame-copy-and-raw-retention.md)).

- 대표 프레임이 없는 세션은 행이 없습니다. `V45` 이전에 완료된 세션도 행이 없으며, 원본이 남아 있는 동안만 `pose_data`에서 읽습니다.
- 배포를 되돌린 동안 옛 버전이 완료한 세션은 행이 빠집니다. 매일 03:30에 `ReportPoseRecovery`가 원본에서 채웁니다.
- `session_reports`의 열로 넣지 않은 이유: 좌표 JSON(약 2.6KB)이 행 안에 저장되어, 리포트를 훑는 주간 집계의 행이 그만큼 커집니다.

```sql
CREATE TABLE session_report_poses (
    report_id         BIGINT NOT NULL,
    joint_coordinates JSON   NOT NULL,   -- 대표 프레임의 관절 좌표
    PRIMARY KEY (report_id),             -- 리포트당 한 장
    FOREIGN KEY (report_id) REFERENCES session_reports(id) ON DELETE CASCADE  -- 리포트를 지우면 함께 삭제
);
```

### exercise_feedback_templates

```sql
CREATE TABLE exercise_feedback_templates (
    id            BIGINT AUTO_INCREMENT PRIMARY KEY,
    exercise_id   BIGINT NOT NULL,
    feedback_type VARCHAR(30) NOT NULL,
    persona       VARCHAR(10) NULL,       -- NULL이면 공통 문구
    persona_key   VARCHAR(10) AS (COALESCE(persona, '')) VIRTUAL,
    message       VARCHAR(200) NOT NULL,
    priority      INT NOT NULL DEFAULT 100,
    FOREIGN KEY (exercise_id) REFERENCES exercises(id) ON DELETE CASCADE,
    UNIQUE KEY uk_exercise_feedback_persona_key (exercise_id, feedback_type, persona_key)
);
```

MySQL의 UNIQUE는 NULL을 서로 다른 값으로 봅니다. `persona`를 그대로 UNIQUE에 넣었을 때는 공통 문구가 여러 건 저장될 수 있었습니다. NULL을 빈 문자열로 바꾼 `persona_key`를 만들어 공통 문구도 한 건만 저장되게 했습니다.

### session_feedback_logs

운동 중 감지한 자세 결함을 AI 서버가 `ReportFeedbackBatch`로 보내면 저장합니다. `(session_id, rep_number, feedback_type)`이 UNIQUE라 같은 결함을 다시 보내도 한 건만 남습니다. 세션별 피드백 조회와 집계에 씁니다.

### outbox_events

```sql
CREATE TABLE outbox_events (
    id              BIGINT AUTO_INCREMENT PRIMARY KEY,
    aggregate_type  VARCHAR(50) NOT NULL,
    aggregate_id    BIGINT NOT NULL,
    event_type      VARCHAR(50) NOT NULL,      -- STOP_ANALYSIS, PUSH_NOTIFICATION, GENERATE_WEEKLY_REPORT 등
    payload         JSON NOT NULL,
    correlation_id  VARCHAR(64) NULL,
    status          ENUM('PENDING','PROCESSING','SENT','FAILED') NOT NULL DEFAULT 'PENDING',
    retry_count     INT NOT NULL DEFAULT 0,
    next_retry_at   DATETIME NULL,
    locked_by       VARCHAR(64) NULL,
    lock_expires_at DATETIME NULL,
    last_error      VARCHAR(500) NULL,
    requeue_count   INT NOT NULL DEFAULT 0,
    sent_at         DATETIME NULL,
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

세션 종료를 DB에 저장한 뒤 AI 서버에 바로 알리면, 저장은 됐는데 알림만 실패할 수 있습니다. 세션 변경과 보낼 메시지를 한 트랜잭션에 저장하고, `OutboxPublisher`가 1초마다 읽어 보내게 했습니다. 실패하면 간격을 늘려 가며 최대 10회 재시도합니다. 끝까지 실패하면 `FAILED`로 남고, 관리자 웹에서 확인한 뒤 다시 보낼 수 있습니다.

| 설계 | 이유 |
|---|---|
| `aggregate_id`에 FK를 걸지 않음 | FK를 걸면 한 테이블의 이벤트만 담을 수 있고, 세션을 지울 때 전송 기록도 함께 사라짐 |
| `correlation_id`를 저장 | 전송은 별도 스레드에서 나중에 실행함. 요청 번호를 저장해야 원래 요청의 로그와 이어서 볼 수 있음 |
| `locked_by`, `lock_expires_at`을 저장 | 서버가 여러 대여도 같은 메시지를 동시에 보내지 않음. 처리하던 서버가 멈추면 잠금이 만료된 뒤 다른 서버가 이어받음 |

전송 실패 실험과 비교한 방법은 [메시지 전달 결정](./decisions/outbox-reliable-messaging.md)에 있습니다.

## 데이터 저장 전략

- **좌표:** 완료한 회차의 프레임을 줄여서 저장합니다. 모든 카메라 프레임을 저장하지 않습니다.
- **사진과 영상:** 운동 중인 사용자의 사진과 영상은 서버로 보내지 않습니다. 앱이 찾은 관절 좌표만 받습니다.
- **점수:** AI 서버가 회차마다 계산하고, 세션의 평균·최고·최저 점수는 Spring이 DB에 저장된 값으로 계산합니다.
- **좌표 형식:** MediaPipe 관절 33개를 JSON으로 저장합니다.

```json
{
  "landmarks": [
    {"id": 0, "name": "nose", "x": 0.51, "y": 0.32, "z": -0.12, "visibility": 0.99},
    {"id": 11, "name": "left_shoulder", "x": 0.62, "y": 0.45, "z": -0.08, "visibility": 0.95},
    {"id": 23, "name": "left_hip", "x": 0.58, "y": 0.72, "z": 0.01, "visibility": 0.92},
    {"id": 25, "name": "left_knee", "x": 0.57, "y": 0.88, "z": 0.05, "visibility": 0.88}
  ]
}
```

위 예시는 구조를 보여 주려고 관절 4개만 적었습니다.

## 인덱스 현황

### `exercise_sessions`

| 인덱스 | 컬럼 | 쓰는 곳 |
|---|---|---|
| `idx_session_member_status_start` | `(member_id, status, start_time)` | 진행 중인 세션 확인, 주간 리포트, 달력 |
| `idx_session_member_exercise_status_start` | `(member_id, exercise_id, status, start_time)` | 같은 운동의 직전 기록 비교 |
| `idx_session_status_starttime` | `(status, start_time)` | 관리자 세션 목록 |
| `idx_session_starttime_member` | `(start_time, member_id)` | 관리자 대시보드의 활성 회원 집계 |

**회원 인덱스 두 개를 하나로 합쳤습니다**([#110](https://github.com/Shadowfit/init/issues/110)). 기존의 `(member_id, start_time)`과 `(member_id, status)`로는 진행 중인 세션을 찾을 때 회원의 모든 세션을 읽고 정렬했습니다. `(member_id, status, start_time)`으로 합친 뒤에는 세션이 2,000건인 회원도 2,001행 대신 1행만 읽습니다. 대신 주간 리포트가 읽는 행은 14행에서 20행으로 늘었습니다. 늘어난 시간은 0.03ms라 그대로 두었습니다.

**관리자 대시보드 인덱스를 추가했습니다.** 활성 회원 집계가 355ms에서 13.6ms로 줄었습니다. 인덱스를 추가했을 때의 쓰기 시간은 1.007배였습니다. 이 값은 회원 인덱스를 합치기 전에 잰 것이라 현재 구성의 쓰기 비용은 아닙니다.

회원당 세션 수에 따라 주간 리포트의 실행 계획이 달라질 수 있습니다. 세션이 50건일 때는 51행, 0.04ms가 걸렸습니다. 측정 조건은 [세션 인덱스 결정](./decisions/session-index-composition.md)과 [관리자 화면 범위](./decisions/admin-page-scope.md) §4-5-1에 있습니다.

### `users`

`idx_users_created_at (created_at)`은 관리자 회원 목록을 가입일 순으로 보여 줄 때 씁니다. 측정한 필터 조합 6가지에서 모두 별도 정렬이 사라졌습니다. 읽는 행까지 줄어든 것은 가입일로 범위를 정한 경우뿐입니다.

## 스키마는 이제 Flyway 가 적용한다

백엔드가 시작할 때 아직 적용하지 않은 마이그레이션 파일을 순서대로 실행합니다. 적용 상태는 관리 포트에서 확인합니다.

```bash
curl http://localhost:9090/actuator/flyway
```

- 스키마를 바꿀 때는 다음 번호로 새 파일을 추가합니다.
- 이미 적용한 파일은 고치지 않습니다. 파일 내용이 달라지면 백엔드가 시작되지 않습니다.
- 부하 테스트용 DB도 `V1__baseline.sql`로 만듭니다.
- `mysql/dev-seed.sql`에는 테스트 계정과 더미 세션이 있습니다. 운영에 들어가지 않도록 마이그레이션에서 뺐고, 필요할 때 직접 넣습니다.
- 누가 DB에서 직접 `ALTER TABLE`을 실행하면 Flyway는 알 수 없습니다. 이런 변경을 찾는 기능은 아직 없습니다.

도입 과정은 [스키마 변경 이력 관리](./decisions/schema-migration-tracking.md)에 있습니다.

## 관련 문서

- [세션 타임아웃](./15-session-timeout-guide.md)
- [백업·복구](./21-backup-and-restore.md)
- [MySQL 실험 기록](./portfolio/realmysql-experiments.md)
