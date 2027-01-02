# 처리방침 대조표

[처리방침 초안](./privacy-policy.md)의 문장마다 근거가 되는 코드와 시험을 이었습니다([#1511](https://github.com/Shadowfit/init/issues/1511)).

> 2026-12-30, 코드를 읽고 적었습니다. 운영 서버는 꺼져 있어 운영 데이터와 로그를 직접 보지는 않았습니다. 여기서 «맞음» 은 **문장이 코드와 같다**는 뜻이고 법에 맞는다는 뜻이 아닙니다.

| 결과 | 뜻 |
|---|---|
| 맞음(시험) | 자동 시험이 확인함 |
| 맞음(코드) | 코드나 설정을 읽어 확인함. 시험은 없음 |
| 다름 | 문장과 동작이 다름 |
| 확인 못 함 | 켜 보거나 외부에 물어야 알 수 있음 |

## 1. 문장별 근거

시험 이름은 백엔드 `backend/src/test`, 앱 `frontend/__tests__`·`frontend/utils` 에 있습니다.

| # | 처리방침 | 결과 | 근거 |
|---|---|---|---|
| 1-1 | 이메일, 닉네임, 비밀번호(암호화), 성별을 가입할 때 받음 | 맞음(시험) | `MemberRequestDto`, `SignupInputValidationTest`, `MemberServiceTest` |
| 1-2 | 생년월일은 확인만 하고 저장하지 않음 | 맞음(시험) | `SignupAgePolicyTest`. `users` 에 날짜 컬럼이 없음(3절) |
| 1-3 | 키, 몸무게, 운동 수준, 목표를 온보딩에서 별도 동의로 받음 | **다름** | 동의 화면은 있으나 `consent.enforce` 가 꺼져 있어 동의 없는 저장을 서버가 거절하지 않음. 켜면 거절하는 것은 `ConsentEnforcementIntegrationTest` |
| 1-4 | 운동 시간, 횟수, 싱크로율, 칼로리, 자세 좌표, 메모, 기분, 자세 인식 모델과 판정 규칙의 종류 | 맞음(코드) | `exercise_sessions`, `session_delivery`, `pose_data`, `daily_logs` |
| 1-5 | 모임 글·사진·신고·차단. 첫 출시에서는 제공하지 않음 | **다름** | 앱은 가리지만(`communityRoute`) 서버 API 는 열려 있음([서비스 정책](../26-service-policy.md) C-6) |
| 1-6 | 푸시 토큰은 첫 출시에서 등록하지 않음 | 맞음(시험) | `push.test.tsx`, `app/_layout.tsx` |
| 1-7 | 판정 오류 신고에 자세 좌표는 포함하지 않음 | 맞음(코드) | `verdict_reports` 에 좌표 컬럼이 없음 |
| 1-8 | 문의의 기기 정보는 보고 뺄 수 있음 | 맞음(시험) | `inquiryScreen.test.tsx`, `InquiryIntegrationTest` |
| 1-9 | 주간 목표 | 맞음(코드) | `goals`. 저장하는데 1절에 없어 이번에 추가함 |
| 1-10 | 카메라 화면은 휴대폰 안에서만 분석하고 보내거나 저장하지 않음 | 맞음(코드) | 사진을 받던 API 를 2026-12-20 에 삭제. AI 서버는 `POST /api/v1/pose/frames` 로 좌표만 받음(`test_pose_frames.py`). 휴대폰의 통신을 가로채 보지는 않음 |
| 1-11 | 카메라는 안내를 확인하고 허용한 경우에만 사용 | 맞음(코드) | `app/(tabs)/exercise.tsx` 권한 화면 |
| 1-12 | 이용 기록은 선택 동의한 이용자의 것만, 정해진 이름과 값만 | 맞음(시험) | `AppEventIntegrationTest`, `AppEventContractTest`, `appEvents.test.cjs` |
| 2-1 | 이용 목적 일곱 가지 | 맞음(코드) | 광고·분석 도구가 없음(`frontend/package.json`) |
| 3-1 | 계정, 건강정보, 운동 기록, 모임 활동은 탈퇴 시 삭제 | 맞음(시험) | `MemberDeletionCascadeIntegrationTest`, `GroupWithdrawalIntegrationTest`, `WithdrawalPurgeOutboxIntegrationTest` |
| 3-2 | 동의를 거둔 기록은 다시 동의하거나 탈퇴하면 삭제 | 맞음(시험) | `HealthConsentWithdrawalRaceTest` |
| 3-3 | 응원 알림의 문구는 받은 사람이 탈퇴할 때까지 | 맞음(코드) | `notifications.sender_id` 만 비움 |
| 3-4 | 조치 기록은 기한 없이 | 맞음(코드) | `moderation_actions` 를 지우는 작업이 없음 |
| 3-5 | 판정 오류 신고는 운동 기록을 지우거나 탈퇴하면 삭제 | **다름** | DB 는 맞음(FK CASCADE). 관리자가 CSV 로 내려받은 파일은 남음 |
| 3-6 | 문의는 탈퇴 시 삭제 | 맞음(코드) | FK CASCADE(V48) |
| 3-7 | 좌표 원본은 이번 달과 지난달만 | 맞음(시험) | `PoseDataPartitionMaintenanceRaceTest` |
| 3-8 | 인정하지 않은 동작의 좌표는 기록 삭제·탈퇴까지 | 맞음(코드) | `exercise_rejected_attempts` |
| 3-9 | 동의 기록은 탈퇴 시 삭제 | 맞음(코드) | FK CASCADE |
| 3-10 | 운영 기록은 7일, 실패는 90일 | 맞음(시험) | `OutboxRetentionCleanerIntegrationTest` |
| 3-11 | 운영 로그는 14일 | 맞음(코드) | `infra/terraform/ops.tf` 의 `retention_in_days` |
| 3-12 | 탈퇴 처리 기록은 40일 | **다름** | DB 는 맞음(`ErasureReplayIntegrationTest`). 같은 내용을 옮겨 둔 S3 파일의 기간은 확인 못 함 |
| 3-13 | 이용 기록은 90일. 동의를 거두거나 탈퇴하면 바로 | 맞음(시험) | `AppFunnelMySqlTest`, `AppEventIntegrationTest` |
| 4-1 | 탈퇴하면 글과 사진을 삭제 | 맞음(시험) | `GroupWithdrawalIntegrationTest` |
| 4-2 | 실패하면 성공할 때까지 다시 시도 | 맞음(시험) | `WithdrawalPurgeOutboxIntegrationTest`. 늦어지면 `member_purge_overdue` 알람 |
| 4-3 | 그룹장은 먼저 넘겨야 함 | 맞음(시험) | `GroupWithdrawalIntegrationTest` |
| 4-4 | 건강정보 동의를 거두면 키·몸무게·운동 수준·칼로리 삭제 | 맞음(시험) | `HealthConsentWithdrawalRaceTest`. **목표(페르소나)는 남음** — 문장에도 넣지 않음 |
| 4-5 | 백업에 최대 37일 남고 복원하면 다시 삭제 | 맞음(시험) | `scripts/backup/test-backup-restore.sh`, `ErasureReplayIntegrationTest`. S3 의 실제 삭제는 보지 못함 |
| 4-6 | 이용 기록 수집을 끄면 모은 기록을 삭제하고 더 모으지 않음 | 맞음(시험) | `AppEventIntegrationTest`, `usageConsent.test.tsx`. 백업을 되돌린 경우는 [복구 순서](../21-backup-and-restore.md) 5번이 지움 |
| 5-2 | Expo 에 토큰과 알림 내용 | 맞음(시험) | `OutboundPayloadTest` |
| 5-3 | 메일 업체에 이메일과 코드 | 맞음(코드) | `PasswordResetMailer`. 업체는 정하지 않음 |
| 5-4 | AWS 서울 리전 | 맞음(코드) | `infra/terraform` |
| 5-5 | Sentry 에 식별 정보를 지우고, 서버 요청 번호를 붙여 보냄 | 맞음(시험) | `sentryScrub.test.cjs`, `sentryEvent.test.cjs`. 켜 본 적은 없음 |
| 5-6 | 앱 업데이트와 파일 내려받기의 접속 | 맞음(코드) | 4절. 실제로 나가는 값은 확인 못 함 |
| 5-7 | 문의 메일은 Cloudflare 와 Gmail 을 거침 | 맞음(시험) | 2026-12-31에 시험 메일이 도착함(운영자 확인). 코드가 아니라 Cloudflare 설정 |
| 6-1 | 마이페이지와 온보딩에서 조회·수정 | 맞음(코드) | 이메일·닉네임·성별은 수정 화면이 없음. [요청 절차](../40-privacy-requests.md)로 받음 |
| 6-2 | 웹에서 이메일과 비밀번호로 삭제 | 맞음(코드) | `/account/delete`(`infra/edge/site`). 정지된 회원은 안 됨 |
| 6-3 | 요청하면 10일 안에 알림 | 확인 못 함 | 사람이 지키는 약속. 받을 주소로 메일이 오는 것은 확인함 |
| 7-1 | 비밀번호는 BCrypt, 토큰은 해시 | 맞음(시험) | `MemberServiceTest`, V7 마이그레이션 |
| 7-2 | 로그인 시도 제한 | 맞음(시험) | `AuthRateLimitTest` |
| 7-3 | 사진의 촬영 위치를 저장할 때 삭제 | 맞음(시험) | `ImageMetadataStripperTest`, `FeedPhotoStorageTest` |
| 7-4 | 통신은 HTTPS | 확인 못 함 | 앞단(nginx)과 `check-release-env.cjs` 가 강제. 서버가 꺼져 있어 접속해 보지 못함 |
| 7-5 | 접근 권한 통제, 접속 기록 보관 | 확인 못 함 | 관리자 권한은 확인됨. 접속 기록은 [#1404](https://github.com/Shadowfit/init/issues/1404) |
| 8-1 | 만 14세 미만은 가입할 수 없음 | 맞음(시험) | `SignupAgePolicyTest`. 거짓 날짜는 막지 못함 |

**47개 중 맞음 40(시험 23, 코드 17), 다름 4, 확인 못 함 3.** «다름» 4개는 동작이나 운영을 정해야 합니다. 2026-12-31에 Gemini 를 쓰지 않기로 해 5-1을 뺐습니다.

- 1-3: `consent.enforce` 를 언제 켤지([서비스 정책](../26-service-policy.md) 정할 것 2)
- 1-5: 첫 출시에서 모임 API 도 닫을지
- 3-5: 내려받은 CSV 를 언제 지울지
- 3-12: S3 의 파기 기록을 며칠 둘지

## 2. 스토어 등록 정보와 비교

[스토어 자료](../launch/store-listing.md) 4·5절과 맞춰 봤습니다. 생년월일과 문의의 기기 정보가 빠져 있어 추가했습니다. 2026-12-31에 판정 오류 신고와 운동마다 저장하는 자세 인식 모델도 추가했습니다. 주간 목표는 «피트니스 정보(목표)» 에 들어 있습니다. IP 를 «대략적인 위치» 로 신고할지는 스토어 자료의 `[확인 필요]` 로 남아 있습니다.

## 3. 회원 정보 컬럼

등급이 «개인»·«민감» 인 표의 모든 컬럼입니다. 등급과 보존 기간은 [데이터 사전](../data-dictionary.md)을 씁니다. **이 표와 다음 표는 PR 검사(`privacy_check.py`)가 읽습니다.**

| 표 | 컬럼 | 처리방침 |
|---|---|---|
| `users` | `id`, `email`, `password`, `username`, `sex`, `role`, `profile_image_url`, `height`, `weight`, `height_enc`, `weight_enc`, `workout_level`, `workout_level_changed_at`, `selected_persona`, `preferred_url`, `onboarding_completed`, `tts_enabled`, `tts_speed`, `created_at`, `updated_at`, `suspended_until`, `credentials_changed_at` | 1절 계정·건강정보·음성 안내 |
| `refresh_token` | `member_id`, `token`, `token_version`, `rotated_at` | 7절 로그인 유지 토큰 |
| `password_reset_codes` | `member_id`, `code_hash`, `expires_at`, `attempts` | 5절 재설정 메일 |
| `social_accounts` | `id`, `member_id`, `provider`, `provider_user_id`, `created_at` | 1절 소셜 로그인 |
| `member_consents` | `id`, `member_id`, `consent_type`, `version`, `agreed_at`, `withdrawn_at`, `active` | 3절 동의 기록 |
| `health_consent_withdrawals` | `member_id`, `withdrawn_at` | 3절 동의를 거둔 기록 |
| `app_events` | `id`, `member_id`, `event_id`, `attempt_id`, `name`, `choice`, `detail`, `ref_id`, `occurred_at`, `received_at`, `app_version` | 1절 이용 기록(선택) |
| `member_blocks` | `id`, `blocker_id`, `blocked_id`, `created_at` | 1절 모임 |
| `member_erasures` | `member_id`, `member_created_at`, `erased_at` | 3절 탈퇴 처리 기록 |
| `inquiries` | `id`, `member_id`, `category`, `content`, `created_at`, `answer`, `answered_at`, `answered_by`, `answer_read_at`, `diag_app_version`, `diag_os`, `diag_device`, `diag_pose_model`, `diag_fps`, `diag_network`, `diag_error_id`, `cause`, `issue_number`, `first_answered_at`, `resolved_at` | 1절 문의 |
| `trainer_assignments` | `id`, `trainer_id`, `user_id`, `created_at` | **없음.** 회원 화면이 없는 기능(담당 트레이너)이라 켤 때 추가 |
| `exercise_sessions` | `id`, `member_id`, `exercise_id`, `reference_source`, `start_time`, `end_time`, `last_active_at`, `total_reps`, `avg_sync_rate`, `max_sync_rate`, `min_sync_rate`, `calories_burned`, `difficulty_level`, `target_reps_per_set`, `target_sets`, `status`, `version`, `created_at`, `session_nonce`, `ai_instance_endpoint`, `squat_depth_mode`, `measurement_status`, `completed_without_ai`, `analysis_source`, `pose_model`, `judgement_rule` | 1절 운동 기록 |
| `exercise_session_sets` | `session_id`, `set_no`, `reps`, `avg_sync_rate`, `started_sec`, `ended_sec` | 1절 운동 기록 |
| `session_delivery` | `session_id`, `result`, `app_frames_made`, `app_frames_discarded`, `app_frames_uncertain`, `ai_frames_received`, `ai_frames_judged`, `frames_lost`, `reps_counted`, `reps_saved`, `reps_lost_to_backend`, `reps_lost_to_db`, `lost_reps`, `compared_at` | 1절 운동 기록(분석이 전달된 개수) |
| `pose_data` | `id`, `session_id`, `rep_number`, `timestamp_sec`, `joint_coordinates`, `sync_rate`, `smoothed_knee_angle`, `feedback_message`, `created_at`, `lead_leg`, `torso_tilt_deg`, `stagger_ratio` | 1절 운동 기록, 3절 좌표 원본 |
| `exercise_rejected_attempts` | `id`, `session_id`, `attempt_no`, `reason`, `sync_rate`, `min_knee_angle`, `torso_tilt_deg`, `timestamp_sec`, `joint_coordinates`, `created_at` | 3절 인정하지 않은 동작의 좌표 |
| `session_feedback_logs` | `id`, `session_id`, `rep_number`, `feedback_type`, `sync_rate_at_trigger`, `occurred_at`, `created_at` | 1절 운동 기록 |
| `verdict_reports` | `id`, `session_id`, `rep_counted`, `rep_no`, `reason`, `ai_good`, `ai_sync_rate`, `ai_knee_angle`, `ai_feedback`, `ai_reject_reason`, `created_at`, `truth`, `reviewed_at`, `reviewed_by` | 1절 판정 오류 신고 |
| `daily_logs` | `id`, `member_id`, `log_date`, `memo`, `total_exercise_time`, `total_calories`, `mood`, `created_at`, `updated_at` | 1절 운동 기록(메모·기분) |
| `session_reports` | `id`, `member_id`, `session_id`, `detailed_analysis`, `improvement_tips`, `created_at`, `updated_at` | 1절 운동 기록 |
| `session_report_poses` | `report_id`, `joint_coordinates` | 3절 리포트의 좌표 |
| `weekly_reports` | `id`, `member_id`, `period_start`, `period_end`, `summary_source`, `summary`, `cited_metrics`, `generation_model`, `prompt_version`, `fallback_reason`, `generated_at`, `created_at` | 1절 운동 기록, 5절 Gemini |
| `goals` | `id`, `member_id`, `goal_type`, `target_value`, `created_at`, `updated_at` | 1절 운동 기록(주간 목표) |
| `workout_groups` | `id`, `name`, `created_by`, `next_seq`, `created_at`, `description`, `invite_code` | 1절 모임 |
| `group_members` | `id`, `group_id`, `member_id`, `role`, `status`, `joined_at` | 1절 모임 |
| `group_invitations` | `id`, `group_id`, `inviter_id`, `invitee_id`, `status`, `created_at`, `responded_at` | 1절 모임 |
| `group_events` | `id`, `group_id`, `seq`, `event_type`, `sender_id`, `payload`, `source_id`, `created_at`, `moderation_status` | 1절 모임 |
| `event_reactions` | `id`, `event_id`, `member_id`, `kind`, `created_at` | 1절 모임 |
| `event_cheers` | `id`, `event_id`, `member_id`, `message`, `created_at`, `updated_at`, `moderation_status`, `withdrawn` | 1절 모임 |
| `notifications` | `id`, `sender_id`, `recipient_id`, `type`, `target_date`, `message`, `read_at`, `created_at` | 3절 응원 알림의 문구 |
| `push_tokens` | `id`, `member_id`, `token`, `platform`, `created_at`, `updated_at` | 1절 알림 |
| `content_reports` | `id`, `reporter_id`, `target_type`, `target_id`, `target_owner_id`, `reason`, `detail`, `status`, `created_at`, `resolved_at`, `resolved_by`, `reported_text` | 1절 모임, 3절 신고된 응원 |
| `moderation_actions` | `id`, `admin_email`, `action`, `target_type`, `target_id`, `reason`, `created_at` | 3절 조치한 기록 |
| `admin_changes` | `id`, `changed_at`, `changed_by`, `exercise_id`, `summary`, `reason` | 없음. 관리자 이메일만 있고 회원 정보는 없음 |
| `derived_value_changes` | `id`, `changed_at`, `changed_by`, `member_id`, `session_id`, `log_date`, `field`, `before_value`, `after_value` | 1절 운동 기록(점수·시간을 다시 계산한 기록. 칼로리 숫자는 남기지 않음) |
| `outbox_events` | `id`, `aggregate_type`, `aggregate_id`, `event_type`, `payload`, `correlation_id`, `status`, `retry_count`, `next_retry_at`, `locked_by`, `lock_expires_at`, `sent_at`, `created_at`, `last_error`, `requeue_count`, `last_requeued_at`, `last_requeued_by` | 3절 운영 기록 |

## 4. 외부 주소

앱, 서버, 관리자 웹의 코드에 나오는 바깥 주소 전부입니다.

| 주소 | 접속 | 쓰는 곳 | 처리방침 |
|---|---|---|---|
| `generativelanguage.googleapis.com` | 함 | 주간 리포트 문장 | 5절 |
| `exp.host` | 함 | 푸시 알림 | 5절 |
| `u.expo.dev` | 함 | 앱 업데이트 확인 | 5절 |
| `storage.googleapis.com` | 함 | 관절 모델 파일 내려받기 | 5절 |
| `cdn.jsdelivr.net` | 함(웹만) | 웹 분석 파일 내려받기 | 5절 |
| `www.googleapis.com` | 함 | 구글 로그인 토큰을 확인할 공개 키 내려받기 | 회원 정보를 보내지 않음 |
| `appleid.apple.com` | 함 | Apple 로그인 토큰을 확인할 공개 키 내려받기 | 회원 정보를 보내지 않음. 처리방침에 Apple 로그인을 적는 일은 출시 전에 남음 |
| `kapi.kakao.com` | 함 | 카카오 로그인 확인, 탈퇴 때 연결 해제 | 1절. 5절에 적을지는 `[법률 확인]` |
| `accounts.google.com` | 안 함 | 구글 토큰의 발급자 이름 비교 | — |
| `devrepo.kakao.com` | 안 함 | 앱을 만들 때 카카오 SDK 를 받는 곳 | — |
| `developers.google.com` | 안 함 | 주석 | — |
| `developers.kakao.com` | 안 함 | 주석 | — |
| `shadowpose.com` | 안 함 | 우리 도메인. 앱에 담은 처리방침 초안의 글자(웹에서 계정 삭제하는 주소) | 6절 |
| `www.youtube.com` | 안 함 | 입력 예시. 앱은 열지 않음 | — |
| `youtu.be` | 안 함 | 관리자 웹의 입력 예시 | — |
| `docs.expo.io` | 안 함 | 주석 | — |
| `lucide.dev` | 안 함 | 주석 | — |
| `pacompendium.com` | 안 함 | 주석 | — |
| `github.com` | 안 함 | 주석 | — |

코드에 주소가 없는 연결: Sentry(DSN), 메일(`MAIL_HOST`), S3(AWS SDK). 5절에 있습니다.

## 5. 휴대폰과 로그

| 어디에 | 무엇이 | 처리방침 |
|---|---|---|
| 휴대폰 보안 저장소 | 로그인 토큰, 이메일, 온보딩을 마친 회원 정보 | 서버로 보내는 것이 아니라 적지 않음 `[법률 확인]` |
| 휴대폰 일반 저장소 | 카메라 확인·건강 안내·공지를 본 표시, 끝내지 못한 운동 번호, 고른 관절 모델 | 같음 |
| 서버 로그 | 접속 주소, 요청 경로, 회원 번호. 이메일·토큰은 `log_pii_check.py` 가 시험 로그에서 막음 | 1절 자동 수집, 3절 |
| 관리자 조회 기록 | 운동 시간표를 연 관리자 번호와 세션 번호(#1508) | 로그와 같이 14일 |

일부 API 는 경로에 이메일이 들어가(`/member/{email}`) 앞단 접속 로그에 남을 수 있습니다. 앞단 로그를 직접 보지는 않았습니다 `[확인 필요]`.

## 6. PR 에서 알리는 방법

`privacy-check.yml` 이 다음 경우에 실패합니다. 실패하면 **처리방침, 이 표, 스토어 자료**를 함께 확인하고 3·4절에 한 줄을 더합니다.

- 등급이 «개인»·«민감» 인 표에 컬럼이 생겼는데 3절에 없음. 지운 컬럼이 3절에 남아도 실패합니다.
- 코드에 새 바깥 주소가 생겼는데 4절에 없음.

못 잡는 것: 표의 등급을 «내부» 로 잘못 적은 경우, 새 라이브러리가 스스로 만드는 연결, 이미 있는 연결에 값을 더 싣는 경우(Gemini·Expo 는 `OutboundPayloadTest` 가 잡음), 로그에 새로 찍는 값.
