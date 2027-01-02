# 기능별 경계: 남의 표를 누가 읽고 쓰나 (#1408)

- **상태**: 진행중. 경계 표와 CI 규칙을 만들고 한 쌍(신고 → 모임)을 바꿔 비교했습니다. 나머지를 바꿀지는 정하지 않았습니다.
- **추천(미채택)**: 읽기는 그대로 둡니다. **남의 표에 쓰는 곳**만, 그 코드를 고칠 일이 생길 때 창구로 옮깁니다.

백엔드는 하나로 둡니다. 서비스를 쪼개자는 문서가 아닙니다.

## 1. 기능과 주인인 표

`model/<기능>` 아래 엔티티의 표가 그 기능의 것입니다.

| 기능 | 표 |
|---|---|
| exercise | `exercises` `categories` `exercise_sessions` `exercise_session_sets` `pose_data` `exercise_references` `exercise_rejected_attempts` `exercise_feedback_templates` `session_feedback_logs` `session_delivery` |
| member | `users` `member_blocks` `member_consents` `health_consent_withdrawals` `member_erasures` `password_reset_codes` `social_accounts`, 갱신 토큰 |
| group | `workout_groups` `group_members` `group_invitations` `group_events` `event_cheers` `event_reactions` |
| report | `session_reports` `session_report_poses` `daily_logs` `weekly_reports` |
| moderation | `content_reports` `moderation_actions` |
| notification | `notifications` `push_tokens` |
| appevent | `app_events` `app_funnel_daily` |
| 표가 한두 개인 기능 | admin `admin_changes` · audit `derived_value_changes` · coaching `trainer_assignments` · goal `goals` · inquiry `inquiries` · jobs `job_runs` · llm `llm_daily_usage` · notice `notices` · verdict `verdict_reports` |
| 공용 | outbox `outbox_events` — 여러 기능이 자기 트랜잭션 안에서 이벤트를 적재합니다. 규칙에서 뺍니다 |

## 2. 지금 넘어 다니는 곳 (2027-01-02)

**남의 표에 쓰는 곳**

| 누가 | 무엇을 | 판단 |
|---|---|---|
| moderation → group | 글·응원 숨김, 삭제, 복구 | ✅ 창구 `GroupContentAccess` 로 옮김(§3) |
| moderation → member | 정지 기한, 갱신 토큰 삭제 | 남김 |
| moderation·member → notification | 푸시 토큰 삭제 (세 군데) | 남김. 다음에 옮긴다면 여기가 먼저입니다. 같은 호출이 셋입니다 |
| admin → group | 관리자가 모임을 지움 | 남김 |
| member → appevent | 이용 분석 동의를 거두면 행동 기록 삭제 | 남김 |
| audit → exercise | 계산값을 바로잡을 때 세션·세트 저장 | 남김. 여러 표를 대조해 고치는 것이 이 기능의 일입니다 |

저장소 메서드 이름으로 찾은 목록입니다. 엔티티를 읽어 값을 바꾸는 것(변경 감지)은 빠졌을 수 있습니다.

**읽기만 하는 곳** (서비스 클래스 → 남의 저장소, 쓰는 곳 포함 전체 58개)

| 읽히는 기능 | 개수 | 주로 누가 |
|---|--:|---|
| exercise | 24 | report 7, audit 7, 나머지 통계·피드·추천 |
| member | 21 | 회원 한 명을 찾거나 참조를 거는 것이 대부분 |
| 그 밖 | 13 | group 4, report 3, notification 3, moderation·verdict·appevent 각 1 |

## 3. 한 쌍을 바꿔 본 결과: 신고 → 모임

신고 처리는 모임의 글·응원 표를 직접 읽고, 잠그고, 숨기고, 글 내용(JSON)의 모양까지 알고 있었습니다. 이것을 모임 쪽 `GroupContentAccess` 로 옮겼습니다.

| | 전 | 후 |
|---|--:|--:|
| 신고 서비스 둘의 줄 수 | 477 | 384 |
| 창구까지 합친 줄 수 | 477 | **544 (+14%)** |
| 신고 서비스 둘이 아는 모임 엔티티·저장소 | 10 import | 0 |
| 쿼리 수: 글 신고와 숨김 / 복구 / 삭제 | 6 / 4 / 4 | 같음 |
| 쿼리 수: 응원 신고와 숨김 / 복구 / 삭제 | 7 / 4 / 4 | 같음 |
| 관리자 목록 | 대상 수와 상관없이 같음 | 같음 |

- **얻은 것**: 모임 글의 JSON 모양, 작성자가 지운 응원의 뜻, 잠그고 읽어야 하는 이유가 한 파일에 모였습니다. 관리자 목록에서 글과 응원을 따로 다루던 갈래도 하나가 됐습니다.
- **잃은 것**: 코드가 67줄 늘었습니다. 신고 흐름을 따라가려면 파일을 하나 더 열어야 합니다.
- **같이 한 일**: 모임·회원이 이미 신고 기능의 금칙어 검사기를 쓰고 있어, 반대 방향을 더하자 순환이 됐습니다. 글자만 보는 검사기라 `global.validation` 으로 옮겼습니다.
- **남은 것**: 검토 대기 지표(`ModerationMetrics`)는 여전히 SQL 로 모임 표를 셉니다. 신고 표와 한 쿼리로 묶여 있어, 나누면 쿼리가 늘어납니다.

회원 한 명을 찾는 것 같은 읽기는 창구를 만들어도 `findById` 를 한 번 감쌀 뿐입니다. 이 쌍처럼 잠금이나 데이터 모양을 남이 알고 있을 때만 이득이 있습니다.

## 4. 새 위반은 CI 가 막는다

`ArchitectureTest.featureBoundaries`: `service/<기능>` 이 다른 기능의 `repository` 를 쓰면 실패합니다. 지금 있는 58개는 목록에 있고, 없앤 것을 목록에 남겨도 실패합니다.

못 막는 것: 저장소 쿼리 안의 조인, `EntityManager`·`JdbcTemplate` 으로 쓴 SQL, 남의 엔티티(`model`)를 받아 쓰는 것.

새로 필요하면 이 순서로 정합니다.

1. 그 기능의 서비스에 이미 있는 메서드를 부릅니다.
2. 없으면 그 기능 쪽에 창구를 둡니다. 트랜잭션은 부르는 쪽 것을 씁니다.
3. 순환이 되거나, 조회 한 번이 여러 번으로 나뉘면 목록에 더하고 이유를 PR 에 적습니다.
