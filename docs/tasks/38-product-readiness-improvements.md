# 제품 수준(Product-level) 개선사항: 코드 점검 결과

2026-12-11 기준으로 **출시 전에 꼭 필요한 P0는 약 73%, 베타 전에 필요한 P1은 약 63%** 끝났습니다. 남은 P0는 대부분 도메인, 법률 검토처럼 사람이 정해야 하는 일입니다. 최신 상태는 «현재 상태» 표에 있고, 그 아래 P0~§8은 11-18에 점검한 내용입니다.

작성: 2026-11-18
갱신: **2026-12-11**(«현재 상태» 표에 12-06 이후 머지 반영) · 2026-12-07(«2026-12-07 추가 점검» 절 추가) · 2026-12-06(`origin/main` `baedb048` 기준, 직전 갱신 12-04 `6ac1c8f5`)
점검 방법: 백엔드 / AI 서버 / 프론트·관리자 / 인프라·문서로 나눠 코드를 읽었습니다. **앱·서버·테스트는 실행하지 않았습니다.** 근거는 파일을 읽거나 grep으로 찾은 것이고, 확인하지 못한 것은 "미확인"으로 적었습니다.
검증: 이 문서를 쓰기 직전에 세 항목을 직접 다시 확인했습니다. `JwtUtil.java:80` 이메일 로그, 토큰 종류 claim이 없는 것(`JwtUtil.java:75-97`), `deleteByStatusAndCreatedAtBefore`를 호출하는 곳 0건입니다. 나머지는 점검 에이전트가 보고한 그대로이고 하나씩 다시 확인하지 않았습니다.
관련 문서: [`44-improvement-candidates-2026-12-26.md`](./44-improvement-candidates-2026-12-26.md)(운동 중 경험 고도화 후보) · [`31-production-readiness-plan.md`](./31-production-readiness-plan.md)(운영 완성도 점수 계획) · [`../portfolio/failure-modes.md`](../portfolio/failure-modes.md)(2026-06-08 초안, 항목별 현재 상태는 아래 §6)

표기: 🔴 차단/높음 · 🔶 부분 · ✅ 해결됨 · 근거 경로는 `E:\init` 기준.

---

## 0. 한 줄 요약

서버의 **데이터 정합성 설계는 이미 잘 되어 있습니다**(outbox, 멱등, 낙관락, 세션 소유권). 제품으로 내놓으려면 코드를 더 정교하게 만드는 것보다 네 가지를 먼저 해결해야 합니다. **(1) 사용자가 앱을 쓰는 데 필요한 개인정보 동의·탈퇴·빌드 식별자·도메인, (2) 인증 결함, (3) 운영 호스트와 알람, (4) 정확도 근거**입니다.

---

## 현재 상태 (2026-12-11 갱신)

**확인 방법.** 11-18에 점검한 항목을 `origin/main`(`fa83eff3`)의 코드·이력과 다시 비교했습니다(`git grep`·파일 읽기). 이후 세 번 더 비교하면서 새로 머지된 PR과 관련된 행만 고쳤고, 고친 행 끝에 날짜를 달았습니다.

- **12-04** `6ac1c8f5`: 11-26 이후 머지된 #943·#954·#959~#968과 관련된 행. «(12-04)»
- **12-06** `baedb048`: 12-04 이후 머지된 #969~#989 중 운영 호스트·TLS 앞단·알람·백업·복구 훈련·B-4·신고와 관련된 행. «(12-06)»
- **12-11** `origin/main` `7e736d8`: 12-06 이후 머지된 #990~#1050 중 배포 중단·복구, 폰 관절 인식, 앱 테스트·로그와 관련된 행. «(12-11)»

호스트 쪽은 코드 외에 Actions «Deploy — prod 호스트» 실행 기록, PR 본문의 `terraform apply` 기록, [`21-backup-and-restore.md`](../21-backup-and-restore.md) 복구 훈련 기록으로 확인했습니다(AWS 콘솔은 직접 조회하지 않았습니다). PR 제목이 아니라 main 코드에서 직접 확인한 것만 상태를 올렸습니다. **앱·서버를 실행해 확인한 것은 아닙니다.** 표기: ✅ 해결 · 🔶 부분 · ❌ 시작 안 함 · ❓ 이번에 다시 확인하지 못함(코드에 흔적이 없거나 사람이 확인할 항목). 아래 본문(P0~§8)은 11-18에 쓴 내용이라, 해결된 항목도 «할 일»로 남아 있습니다.

**P0 22개: ✅ 13 · 🔶 6 · ❌ 1 · ❓ 2** (✅=1·🔶=0.5로 세면 약 73%, 12-04는 약 64%, 11-26은 약 57%). 12-11에는 바뀐 것이 없습니다. 남은 P0는 대부분 사람이 정할 일입니다(아래 경고). 12-06에 바뀐 것: B4 🔶→✅, C1 🔶→✅, C2 ❌→✅. (12-04에 바뀐 것: A8 ❌→🔶, B5 ❓→✅.)

**P1 28개: ✅ 14 · 🔶 7 · ❌ 1 · ❓ 6** (같은 셈으로 약 63%, 12-06은 약 59%, 12-04는 약 55%). 12-11에 F3 🔶→✅, F5 ❌→🔶. 12-06에 G1 🔶→✅, G3 ❌→🔶. (11-26 이후 D2·D6·D7·D8·E7이 ✅로 바뀌었습니다.)

**P0·P1 50개를 합치면 약 67%**(12-06 약 65%). ❓는 0으로 셌습니다.

11-26에 적은 P0는 ✅ 9 · 🔶 7 · ❌ 3 · ❓ 3이었습니다. 그때 **A3를 «부분»으로 본 것은 틀렸습니다.** #860(11-19)으로 이미 해결돼 있었는데 `MemberService` 안에서만 찾았습니다.

> ⚠️ **코드가 있다고 바로 출시할 수 있는 것은 아닙니다.** 12-05에 운영 호스트(EC2 1대)를 만들었고, 자동 배포·공개 TLS·알람·복구 훈련이 실제 AWS에서 동작했습니다(C1·C2·C3·C4, 12-06). 하지만 **실제 도메인(지금은 sslip.io 임시 주소), 처리방침 법률 검토, Sentry DSN**은 사람이 정해야 하고, 스토어 제출과 베타는 아직 하지 않았습니다. 위 퍼센트는 코드와 인프라만 센 값이라 실제 출시 준비는 이보다 덜 되어 있습니다.

### P0

| # | 상태 | 현재 근거 |
|---|---|---|
| A1 | 🔶 | 동의 화면(`consent.tsx`)·`V36`·`ConsentService`·`HEALTH_INFO` 동의·처리방침/약관 **초안**(`docs/legal/`)이 있습니다. 처리방침은 «초안 — 법률 검토 전, 게시·배포 금지», `[확인 필요]` 남음. 스토어 제출용 공개 URL 없음 |
| A2 | ✅ | 마이페이지 탈퇴 연결(`mypage.tsx`) |
| A3 | ✅ | **#860(11-19)**: 그룹 생성자 CASCADE 차단·그룹장 양도 가드·작성 글·사진 삭제, `MemberPurgeService`로 pose_data·사진 삭제를 outbox에 같은 트랜잭션으로 적재(재시도). 11-24 `GroupWithdrawalIntegrationTest` 5건·`MemberPurgeServiceTest` 9건 통과 확인. 남은 것: outbox 페이로드 PII 여부 미확인, 삭제 FAILED 알람은 코드만(C4) |
| A4 | 🔶 | `eas.json`(development·preview·production, `autoIncrement`)·`name`/`slug`/`scheme` ✅. `bundleIdentifier`·`package`는 `com.shadowpose.app`로 정함(2026-12-31, `91b4786e`) |
| A5 | ✅ | 카메라 권한 문구 + 영구 거부 시 `Linking.openSettings`(`exercise.tsx:545`) |
| A6 | 🔶 | 빌드 때 `EXPO_PUBLIC_API_BASE_URL` 주입·릴리스 http 차단(#877), 가짜 `api.shadowfit.com` 제거. **운영 도메인은 `shadowpose.com`(2026-12-31), 서버 연결 전** |
| A7 | ✅ | 가짜 재설정 화면·진입 링크 제거(`reset-password.tsx` 없음). 12-11: 마이페이지 «문의하기»(`utils/support.ts`, 메일 주소는 `EXPO_PUBLIC_SUPPORT_EMAIL` — 주소는 `support@shadowpose.com`으로 정함(2026-12-31), 빌드 값에는 아직 안 넣음). 2026-12-24 앱 안 1:1 문의([문서 42](42-inquiry.md)) |
| A8 | 🔶 | **#960(12-02)**: `@sentry/react-native`·`expo-updates` 도입(`frontend/lib/sentry.ts`). 익명 에러만(`sendDefaultPii: false`, 세션 추적·화면 캡처 끔, `utils/sentryScrub`가 본문·토큰·이메일·사진 제거). **`EXPO_PUBLIC_SENTRY_DSN`이 없으면 꺼진 채 빌드됩니다. 계정·DSN은 2026-12-31에 만들었지만 그 값으로 빌드한 적이 없어 실제로는 켜져 있지 않습니다.** 처리방침 위탁·국외이전 항목에 Sentry 추가 필요(39 D-7) (12-04) |
| B1 | ✅ | `JwtUtil` `typ` claim, `JwtAuthFilter`가 refresh를 거부 |
| B2 | ✅ | 계정 없음·비밀번호 불일치를 같은 코드로, 더미 해시로 응답 시간도 맞춤(`MemberService`) |
| B3 | ✅ | `JwtUtil`에 이메일 로그 없음 |
| B4 | ✅ | **세션 소유권(nonce) 대조·`compare_digest`·«세션 없음»과 같은 거절 응답** 구현(#187 안 d, 2단계 강제). **정적 공개 토큰(`AI_PUBLIC_TOKEN`) 제거 ✅ (12-04, B-4)** — `/pose`는 세션 nonce로만, 그 밖은 내부 토큰. 보관 nonce 없는 세션도 거절. ~~`limit_req` 는 미확인~~ → **#943**: 프레임 경로 `limit_req`(`nginx-ai/default.conf`, 키당 20r/s), 소유권 대조를 디코딩 앞으로, 내부 토큰 상수 시간 비교(`hmac.compare_digest`·`MessageDigest.isEqual`) (12-04). **#985 머지 확인** — `AI_PUBLIC_TOKEN`은 코드·compose에서 주석으로만 남았습니다. 남은 것은 사람 절차(SSM `/shadowfit/prod/AI_PUBLIC_TOKEN`·EAS `EXPO_PUBLIC_AI_PUBLIC_TOKEN` 옛 값 삭제)와 운영 호스트에서 `/pose` 직접 확인 (12-06) |
| B5 | ✅ | 세션 없는 `/pose`는 **기본 거절**됩니다. `POSE_ALLOW_STATELESS: bool = False`(`ai-server/app/config.py`), 꺼져 있으면 디코딩 전에 «session_id 가 필요합니다»로 돌려보냅니다(`pose.py` 사전 검사). 켜는 것은 측정할 때뿐입니다. 프레임 경로 `limit_req`(#943)도 앞에 있습니다 (12-04) |
| B6 | ✅ | `/video/analyze` 제거(`router.py:11`) |
| B7·B8 | ❓ | **사람이 확인할 항목**(토큰 폐기·교체) — 코드로 해결할 수 없습니다 |
| B9 | ✅ | 코드에는 원래 문제가 없었습니다(서버가 `USER`로 고정). `REQUIREMENTS.md` §9 문서 정정 여부는 미확인 |
| C1 | ✅ | **운영 호스트 1대 가동(12-05).** Terraform state를 S3 로(#980). `deploy.yml`이 CD 이미지 성공 뒤 자동으로 돌아(GitHub OIDC → S3 번들 → SSM으로 `deploy.sh`) 헬스체크·스모크 후 실패 시 직전 태그로 되돌립니다. 12-05 자동 배포 성공 기록 있음(그 전에는 `DEPLOY_ENABLED`가 꺼져 skipped). 번들 커밋 문제(#986)·복구 훈련의 수작업 4건(#988, 인스턴스를 태그로 찾기 등) 고침. 자동 롤백이 실제로 발동한 기록은 확인하지 못함. 단일 노드(HA 없음) (12-06). **12-07~12-11 배포 중단**: `deploy.yml`이 12-07부터 실패(S3 AccessDenied·호스트 내려감). 12-11 새 인스턴스로 `terraform apply` 뒤 05:56 UTC부터 다시 성공(#1046·#1049 운영 반영). 4일 동안 알림이 없었습니다. 배포 결과 알림(decisions/automation-and-data-pipeline-candidates.md §1-13)이 아직 없습니다 (12-11) |
| C2 | ✅ | **#979**: 앞단 Caddy(`infra/edge/Caddyfile`)가 80·443만 게시하고 `api.`·`ai.`·`admin.<SITE_DOMAIN>`으로 나눠 넘깁니다(인증서 자동). 백엔드 8080·AI 8000·관리자 웹 8090은 `127.0.0.1`에만 게시, 보안 그룹에서 8080·8000 제거. 백엔드 `FORWARD_HEADERS_STRATEGY: framework`(prod compose). `ai.`의 `/metrics`는 앞단에서 404. **도메인은 아직 sslip.io 임시 주소**(A6·39 D-1) (12-06) |
| C3 | 🔶 | `scripts/backup`(mysqldump+복구 검증, #895)·일일 systemd timer(#909). **12-05 복구 훈련**(#983, `docs/21`): 인스턴스·데이터 EBS를 실제로 지우고 S3 덤프로 복구, RTO 6분 16초. 백업 없음 알람(`backup-missing`, #982). **binlog 반출·PITR 없음(RPO=1일) 그대로** (12-06) |
| C4 | 🔶 | **AWS에 적용됨**(12-05~06 `terraform apply`). outbox FAILED·지표 끊김(#915), `api`·`ai` 다운(밖에서 HTTPS `/health`)·인스턴스 상태·디스크·백업 없음(#982), EC2 자동 복구·재부팅·월 예산(#989). 복구 훈련 때 다운 알람이 약 3.5~4분 뒤 Discord로 왔습니다. **남은 것**: 5xx 비율·pending 지연·낙관락 소진·Hikari 대기·AI 활성 세션 같은 앱 지표 알람, 대시보드(`obs` 프로파일). 예산 알림이 실제로 오는지는 확인하지 못함 (12-06) |
| C5 | ❌ | staging 없음 |

### P1

| # | 상태 | 현재 근거 |
|---|---|---|
| D1 | ✅ | `OutboxRetentionCleaner`(SENT 7일·FAILED 90일, #868). 38번 원문의 «호출처 0건»은 옛 쿼리 메서드 얘기였습니다 |
| D2 | ✅ | **#968**: 실패 원인 기록 + 관리자 화면(`admin-web/src/pages/OutboxFailed.tsx`, `AdminOutboxController` `/admin/outbox`) 목록·다시 보내기. 알람(#915)은 코드만, AWS 미적용 그대로(C4) (12-04) |
| D3 | ✅ | `session_reaper`(60초 주기, `reap_idle`) |
| D4 | ✅ | `StartAnalysis` 멱등(`create_if_absent`, 중복이면 기존 상태 유지) |
| D5 | 🔶 | `entrypoint.sh`가 **죽은 워커만 다시 띄웁니다**(60초 안 5번 넘게 죽으면 예전처럼 컨테이너 종료, SIGTERM은 워커 전부에 전달). prod healthcheck도 워커 전부를 봅니다. 가짜 uvicorn 시험 9건(`ai-server/tests/entrypoint_supervise_test.sh`, CI). **실컨테이너 재측정(`loadtest/measure_ai_worker_kill_recovery.sh`)은 아직** |
| D6 | ✅ | **#965**: `@Async` 큐 상한(application.yml) + 넘치면 `CallerRunsPolicy`(유실 없음, 대신 작업을 넘긴 쪽이 느려짐) + 횟수 집계(`AsyncConfig`). pose_data 적재 자체의 rate limit은 프레임 경로 `limit_req`(#943)가 앞에서 막습니다 (12-04) |
| D7 | ✅ | **#967**: ShedLock(`SchedulerLockConfig`) — `SessionTimeoutScheduler`·`OutboxRetentionCleaner`·`PoseDataPartitionScheduler`·`PoseDataOrphanMonitor`에 `@SchedulerLock` (12-04) |
| D8 | ✅ | 데드락 재시도 소진은 gRPC `ABORTED`(#276 ②). **#966**: 콜백의 예상하지 못한 예외를 나눠 경합은 `ABORTED`, DB 일시 장애는 `UNAVAILABLE`로 — `INTERNAL`(영구 실패로 오인) 대신 재시도 가능한 상태로 돌려줍니다(`ExerciseGrpcService`) (12-04) |
| D9·D10·E2·E5·E6 | ❓ | 이번에 재확인하지 못함 |
| E7 | ✅ | **#961**: 분석하지 않는 종목을 스쿼트로 처리하지 않습니다(`exerciseTypeOf` 기본값 문제). 런지 점수(기준 대비)는 이 항목 범위 밖 그대로 (12-04) |
| D11 | ✅ | 에러 응답에 `code` 필드, 405·415·필수 파라미터 누락 핸들러(11-19) |
| E1 | 🔶 | 정확도 비교 스크립트(`ai-server/scripts/accuracy_report.py`, #903)가 생김. **실영상 라벨 확대·측정은 아직** |
| E3 | ✅ | «측정 안 됨» 계약(`MeasurementStatus`, #899·#900·#902) — 0회 세션을 출석·연속·일지에서 제외 |
| E4 | 🔶 | «왜 0 인가»는 구분됨. 응답 단위 신뢰도 필드는 없음(`visibility`는 관절 단위) |
| F1 | 🔶 | CI node 테스트 + **jest 단계**(`frontend-test.yml`). **#927 머지**: jest-expo+RNTL 화면 테스트(`frontend/__tests__/` 운동 화면 뒤로가기·오프라인·미지원 종목), **#963**: 토큰 재발급·경합 11건 (12-04). 12-11: 화면 테스트가 리포트·홈·모임 상세로 늘었습니다(#1026~#1028, jest 55건), node 시험은 파일을 찾아 전부 돕니다(#1033), 실행 수가 기준보다 줄면 CI가 실패합니다(#1035), oxlint(#1018). 로그인·마이페이지·관리자 웹 화면 테스트는 아직 없습니다 (12-11) |
| F2 | ✅ | 오프라인 배너(netinfo)·복귀 시 재시도·`LoadError` 확산(#926). **#959**: 운동 중 연결 끊김 — 프레임 전송을 멈추고 배너로 알리고, 돌아오면 이어서, 30초 넘으면 묻습니다. **마이페이지·출석 달력 로딩 실패는 재확인하지 못함** (12-04) |
| F3 | ✅ | 앱 코드(`app`·`components`·`services`)의 `console.log`는 모두 `__DEV__` 안에 있습니다. 프레임 로그는 운동 화면 분리(#1025) 뒤 `components/exercise/screen/usePoseStream.ts`·`usePoseFrameStream.ts`에서 `__DEV__` 가드. `lib/motion/*.cjs`는 앱 번들이 아니라 node 시험·조사 스크립트 (12-11) |
| F4 | 🔶 | 운동 중 뒤로가기(소프트·하드)가 종료 확인을 거칩니다(`handleBack`). 격자·전체화면 버튼은 다시 확인하지 못함 |
| F5 | 🔶 | **폰에서 관절 찾기**(ADR-0014): `frontend/modules/pose-camera`(Expo 로컬 모듈, MediaPipe Pose Landmarker 15fps)로 좌표만 묶어 보냅니다(#1042), 미리보기 속도로 full → lite → 사진 방식을 고릅니다(#1043), 서버 쪽 좌표 입력 `POST /pose/frames`(#1038)·입력 방식 기록(#1039). 사진 방식은 대체 경로로 남았습니다. **확인된 것은 iOS 시뮬레이터 빌드까지** — 실기기 속도·발열·iOS 실제 동작은 미확인(Apple 개발자 계정 필요) (12-11) |
| F6 | 🔶 | 접근성 라벨 41곳(`accessibilityLabel`, `app`·`components`; 11-26: 28곳, 11-18: 약 9곳). **#962**: 이름 없던 아이콘 버튼 22개·입력창·스위치 (12-04) |
| F7 | ✅ | 목업이 다 없어졌습니다. Q&A는 1:1 문의([문서 42](42-inquiry.md)), 공지는 실제 공지([문서 43](43-notices.md), 2026-12-24)로 바꿨습니다. 아래는 그 전 기록입니다. 진입점은 `__DEV__`, **딥링크 차단은 #936으로 머지됨**(릴리스에서 `DevOnlyRoute`가 홈으로 리다이렉트, 실제 릴리스 빌드에서 딥링크를 열어 본 적은 없음). |
| G1 | ✅ | **#964**: 관리자 웹 배포 구성 — 이미지(`admin-web/Dockerfile`·`Caddyfile`), 운영 compose `admin-web`(`127.0.0.1:8090`에만 게시), 배포 스크립트 (12-04). 앞단 Caddy의 `admin.<SITE_DOMAIN>`으로 공개(C2), 12-05 «CD — admin-web 이미지» 성공 뒤 자동 배포 성공 (12-06) |
| G3 | 🔶 | **#976**: 신고·누적 자동 숨김·관리자 검수 API(`AdminModerationController`)와 조치 기록(`moderation_actions`). 회원 정지·해제(문서 40 R4, 2026-12-24). 문의 답변 화면(문서 42), 공지 관리(문서 43). 권한 변경 없음, 조치 기록 밖의 관리자 감사 로그 없음 (12-06) |
| G2 | ❓ | 다시 확인하지 못함 |

### 2026-12-07 추가 점검: 위 표에 없던 항목

**방법.** 실제 화면(시드 계정 `jiho`, 웹 정적 빌드)으로 UX를 보고, GitHub 보안 알림·Trivy·설정 파일·코드를 읽었습니다. 기존 ID와 겹치는 것은 그 ID를 적었습니다. 상세와 근거는 [`../decisions/on-device-pose-detection.md`](../decisions/on-device-pose-detection.md)(정확도·서버 비용), [`../decisions/architecture-improvement-candidates.md`](../decisions/architecture-improvement-candidates.md)(구조·코드 설계).

**운영 — 먼저**

| 상태 | 항목 | 근거 |
|---|---|---|
| 🔴 | **자동 배포 실패 중** — 12-07 #990 머지 뒤 `deploy.yml`이 S3 `PutObject` AccessDenied. Terraform `iam.tf`에는 권한이 있어 실제 IAM과 다른 것으로 보입니다 | `shadowfit-prod-github-deploy` 역할, 번들 업로드 단계 |
| ✅ | 월 예산 알람이 $100(t3.large 기준 주석)인데 기본 인스턴스 c7i.xlarge는 월 약 $163 — 매달 울립니다 → 2026-12-11 기본값 $220(실제 80% = $176). **`terraform apply`는 사람이** | `ops.tf` `monthly_budget_usd`, `variables.tf` `instance_type` |
| 🔶 | GitHub 비밀 정보 검사(secret scanning)가 꺼져 있습니다. public이라 무료 | 저장소 설정 |
| 🔴 | **(12-09) 운영에서 피드 사진이 재배포 때 사라집니다.** 운영 compose 백엔드에 `FEED_PHOTO_DIR`·볼륨이 없어 사진이 컨테이너 안에 쌓입니다. 자동 배포마다 컨테이너가 새로 만들어집니다. 코드·설정으로 본 결론, 호스트 미확인 | `docker-compose.prod.yml` `shadowfit-backend`, [`../decisions/automation-and-data-pipeline-candidates.md`](../decisions/automation-and-data-pipeline-candidates.md) §2-1 |
| 🔶 | **(12-09)** pose_data 파티션 스케줄러가 멈추면 행이 `pfuture`로 들어가 보존 기간이 지나도 안 지워집니다. 감시 없음. 피드 사진·기준 영상 폴더는 백업 대상이 아닙니다 | 같은 문서 §4-1·§4-2 |

**UX — 화면으로 확인**

| 상태 | 항목 | 근거 |
|---|---|---|
| ✅ | 온보딩·마이페이지가 «목표 몸무게»로 묻는 값을 칼로리 계산이 **현재 체중**으로 썼습니다 → 2026-12-23 두 화면이 «현재 몸무게»를 묻고 보여 줍니다. 목표 체중을 쓰는 기능이 없어 컬럼은 나누지 않았습니다 | `CalorieEstimator`(`members.weight`) |
| 🔶 | 보고서 회차별 그래프 x축 숫자가 겹칩니다. 같은 내용(최저 회차)이 세 번 반복되고 «Worst»만 영어. «지난번 대비» 작은 감소도 빨간색, 칼로리 단위 없음 | `report/[id].tsx` |
| 🔶 | 홈 달력만 영어(«December 2026», Sun/Mon). 라임색으로 채운 버튼이 5개라 가장 중요한 버튼이 눈에 띄지 않습니다. 데이터 오기 전 0일·0%로 보입니다 | `(tabs)/index.tsx` |
| 🔶 | 마이페이지 스위치 손잡이가 팔레트 밖 청록색, 탭인데 뒤로가기 화살표, 라벨 #666 작은 글씨(대비 3.4) | `mypage.tsx` |
| 🔶 | 공용 Button이 접근성 트리에서 button이 아닙니다(F6 관련). 운동 화면 싱크로율·피드백 글씨 15px(2~3m 거리) | `components/`, `exercise.tsx` |

**새로 넣을 UX** — 운동 화면 세트 목표·휴식 타이머(추천 카드에는 나오는데 기능이 없습니다), ~~화면 꺼짐 방지(keep-awake 없음)~~ → 2026-12-11 운동 중에만 켬(`useKeepScreenOn`), 첫 운동 카메라 위치 안내, 주 단위 연속 기록, 몇 주 싱크로율 추세.

**(12-09) 기술 한계를 UX로 보완할 후보** — 소리 템포 유도(프레임 수 부족 대응), 전신 확인 전 시작 잠금, 테두리 색 신호, «판정 보류»·«틀렸어요» 버튼(정확도 라벨 수집과 연결), AI 불가 시 직접 기록 모드, 분석 없는 종목의 타이머·기록. 상세: [`../decisions/ux-mitigations-for-technical-limits.md`](../decisions/ux-mitigations-for-technical-limits.md).

**출시·제품**

| 상태 | 항목 | 근거 |
|---|---|---|
| 🔶 | 푸시가 실제로 안 갑니다. 백엔드 발송(`ExpoPushClient`)·토큰 API(`PushTokenController`)는 있는데 앱이 토큰을 등록하지 않습니다(`expo-notifications` 없음) → 12-12 앱이 로그인·동의·온보딩 뒤 토큰 등록, 알림 누르면 알림함. **남은 것(사람): EAS 프로젝트 ID·안드로이드 FCM 자격 증명, 실기기 수신 확인** | `frontend/lib/push.ts` |
| 🔶 | 문의 창구 없음(A7의 «대체 안내»와 같은 문제) → 12-11 마이페이지 «고객 지원»에 «문의하기»(메일) → 2026-12-24 앱 안 1:1 문의([문서 42](42-inquiry.md)). 메일은 로그인할 수 없는 사람용으로 남습니다. **받을 메일 주소는 사람이 정해 빌드 env에 넣을 것**. 소셜 로그인을 넣으면 iOS는 Apple 로그인도 필요 | `frontend/utils/support.ts` |
| ✅ | 건강 면책 문구가 약관에만 있습니다. «재활» 페르소나가 의료 서비스로 보일 수 있어 앱 안에도 필요 → 12-11 첫 운동 전 한 번 확인 + 마이페이지 «건강 관련 안내» | `frontend/lib/healthNotice.ts` |
| 🔶 | 분석 가능한 종목이 스쿼트·런지 둘. 플랭크는 DB에 있지만 분석기가 없습니다(`analyzer_registry.py` `{1: squat, 2: lunge}`) | 아키텍처 후보 §6 «종목을 규칙 데이터로» |
| ✅ | ~~사용자 행동 분석 없음(Sentry는 오류만) — 가입 → 첫 운동 → 7일 재방문을 못 봅니다~~ → 2026-12-26 관리자 대시보드에서 가입한 주별로 봅니다. 앱을 열기만 한 것과 탈퇴한 회원은 못 셉니다 | `AdminActivationService` |

**정확도(E1 관련)** — 병목은 모델이 아니라 프레임 수입니다. 실기기에서 사진 간격 1.3~2초(`exercise.tsx` 주석)라 rep을 놓칩니다. F5(`vision-camera`)와 함께 ADR-0014(관절 인식은 폰, 판정은 서버)로 다룹니다.

**보안**

| 상태 | 항목 | 근거 |
|---|---|---|
| 🔶 | spring-webmvc CRITICAL 2건(XsltView, SSE view) — 해당 경로를 안 써 영향은 낮습니다. 수정본은 7.0.9(Spring Boot 4) | Dependabot |
| 🔶 | caddy:2.10-alpine(admin-web) CRITICAL — Trivy CI 6건 | #995 |
| 🔶 | 웹 버전 토큰이 localStorage(앱은 SecureStore). `/feed-photos/**` 인증 없이 공개(UUID 이름) | `secureStorage`, `SecurityConfig` whitelist |
| — | 프론트 알림 약 25건은 대부분 Expo 빌드 도구 하위 의존성이라 앱 번들 밖. overrides로 정리 | Dependabot |
| ✅ | **(12-09) AI 프레임 경로 `limit_req`가 운영에서 꺼져 있었습니다.** 앞단 Caddy(#979) 뒤라 ai-nginx가 보는 출발지가 도커 내부 주소(사설 대역)이고, 사설 대역은 제한 면제였습니다. **12-11 `real_ip` 추가(#1044). 로컬 재현(수정 전 100건 전부 200 → 수정 후 52건 429)과 운영 확인(100건 중 55건 429, XFF 위조 무효)** | `nginx-ai/default.conf` `geo $ai_limit_exempt`, [`../decisions/attack-surface-review-2026-12-09.md`](../decisions/attack-surface-review-2026-12-09.md) §1 |
| 🔶 | **(12-09)** 관리자 웹이 인터넷 전체에 열려 있고 비밀번호 하나로만 막습니다(IP 허용 목록·2단계 인증 없음). 관리자 API는 `api.`로도 닿습니다 | 같은 문서 §2 |
| ✅ | **(12-09) 저장소 이력의 `INTERNAL_API_TOKEN`·`JWT_SECRET` 평문이 운영 값과 같은지** — 12-11 CloudShell 안에서 이력 값(12개·10개)과 운영 SSM 값을 비교, **일치 없음**(교체 불필요). 커밋 안 된 로컬 `.env`(B7)는 범위 밖 | `.gitleaks.toml` 머리말, [`../decisions/attack-surface-review-2026-12-09.md`](../decisions/attack-surface-review-2026-12-09.md) §8-1 |
| ✅ | **(12-09)** backend·ai-server·admin-web 컨테이너가 root로 실행됩니다(Dockerfile에 `USER` 없음) → 12-12 세 이미지 모두 UID 10001, 쓰기 폴더(피드 사진·기준 영상)는 `deploy.sh`가 소유자를 맞춥니다. 운영 배포 뒤 사진 업로드 확인 필요 | 같은 문서 §8-3 |

### 2026-12-09 Spring(backend)에 남은 일

**방법.** `origin/main`(`cae8df0`, #1010) 코드를 `grep`·파일 읽기로 확인했습니다. 서버를 띄워 보지는 않았습니다. 핵심 흐름(인증·세션·gRPC 콜백·outbox·리포트·신고·차단)은 갖춰져 있고, 아래는 **출시 전에 Spring에서 직접 만들거나 고쳐야 하는 것**만 모았습니다. 푸시는 백엔드 발송(`ExpoPushClient`)·토큰 API(`PushTokenController`)가 이미 있어 남은 일이 프론트 쪽이라 여기서 뺐습니다.

**출시 차단 — 스토어 심사·법적 요구**

| 상태 | 항목 | 근거 |
|---|---|---|
| ✅ | 금칙어 필터(문서 40 R5) — 캡션·응원·닉네임·모임 이름·설명 저장 때 거절. Apple 1.2의 «부적절 콘텐츠를 거르는 수단» | `ProfanityFilter` + `resources/moderation/banned-words.txt`·`allowed-words.txt`. 가입 닉네임·모임 생성·공유 캡션·피드 응원·친구 응원 5곳에서 400 `M001`. 가입 화면은 아이디 칸 아래, 나머지는 기존 실패 팝업에 서버 문구가 뜹니다 |
| ✅ | ~~회원 기간 정지·해제(문서 40 R4)~~ → 2026-12-24 7일·30일·영구, 관리자 웹 회원 상세·신고 화면에서. 실제 서버에서는 아직 안 눌러 봤습니다 | `AdminModerationService.suspend`, V46 |
| ✅ | ~~커뮤니티 약관 동의(문서 40 R6)~~ → 2026-12-24 모임 첫 진입 때 앱이 받고 서버도 확인합니다(`consent.enforce` 켰을 때). 규칙 문구는 미확정 | `ConsentType.COMMUNITY`, `CommunityConsentGate.tsx` |
| ✅ | 문의 창구·공지·QnA 서버 API(A7·F7과 같은 문제) | 문의는 2026-12-24 앱 안 1:1 문의([문서 42](42-inquiry.md)). 공지도 같은 날([문서 43](43-notices.md)) |
| 🔶 | 비밀번호 재설정 — 2026-12-24 서버·앱 구현. **메일 발송 업체를 정해 `MAIL_*`를 넣어야 동작합니다**(그 전에는 503). 실제 메일은 아직 안 보내 봤습니다 | [`41-password-reset.md`](41-password-reset.md), V47 |

**결함**

| 상태 | 항목 | 근거 |
|---|---|---|
| 🔴 | 운영에서 피드 사진이 재배포 때 사라집니다. 위 «운영 — 먼저» 표의 같은 항목. Spring 코드가 아니라 운영 compose 설정입니다 | [`../decisions/automation-and-data-pipeline-candidates.md`](../decisions/automation-and-data-pipeline-candidates.md) §2-1 |
| ✅ | 현재·목표 체중이 안 나뉩니다. 위 «UX» 표의 같은 항목. 2026-12-23 `members.weight`를 «현재 체중»으로 정하고 앱 문구를 맞췄습니다. 목표 체중 기능을 만들 때 컬럼을 추가합니다 | `Member.weight` 한 칸, `CalorieEstimator` |

**운영 보강 — 출시는 막지 않음**

| 상태 | 항목 | 근거 |
|---|---|---|
| 🔶 | 앱 지표가 운영에서 안 보입니다. 고아 행·`@Async` 큐 넘침·주간 리포트 `TEMPLATE_FALLBACK` 비율·outbox `PENDING` 나이·`pfuture` 행 수. 운영은 Prometheus가 꺼져 있고 알람은 호스트 스크립트 → CloudWatch 경로뿐(C4) | 같은 문서 §2-3·§4-1 |
| 🔶 | 고아 사진 파일 청소 없음 — 삭제가 `deleteQuietly`라 실패하면 파일이 남습니다 | 같은 문서 §2-2 |
| 🔶 | 관리자 감사 로그 — 신고 조치 기록(`moderation_actions`) 밖의 관리자 행동(글·모임 삭제, 권한 변경)은 안 남습니다(G3) | |
| 🔶 | spring-webmvc CRITICAL 2건 — 위 «보안» 표의 같은 항목. 수정본이 Spring Boot 4에만 있어 메이저 업그레이드가 필요합니다 | Dependabot, [`../decisions/major-version-upgrade-policy.md`](../decisions/major-version-upgrade-policy.md) |

**정리.** Spring에 남아 있던 큰 작업 둘은 끝났습니다. 체중 문제는 2026-12-23에, 문서 40 ③(정지·필터·커뮤니티 동의)은 2026-12-24에 끝냈습니다. 문의도 같은 날 끝났습니다(문서 42). Spring에서 출시 전에 남은 일은 비밀번호 재설정에 쓸 메일 업체를 정하는 것뿐입니다(문서 41).

**admin-web 쪽 (같은 날 확인)**

| 상태 | 항목 | 근거 |
|---|---|---|
| ✅ | ~~신고 검수 화면이 없다~~ → **2026-12-12 관리자 웹 «신고 검수»(`admin-web/src/pages/Reports.tsx`, 메뉴 «커뮤니티»).** 신고를 대상 단위로(검토 대기·조치함·기각, 피드 글·응원·회원) 내용·사진·작성자·모임·사유별 건수·지금 상태(자동 숨김·삭제됨·공개 중·이미 지워짐)와 함께 보여 줍니다. 첫 신고 뒤 **24시간 넘은 건은 빨간 표시**(Apple 1.2 «제때 대응»). 삭제·복구(기각)·회원 신고 기각에 사유(선택, 300자)를 남기고, 지운 글은 «조치함»에서 다시 복구합니다. 대상별 조치 기록 창과 «최근 조치 기록». 가짜 API로 화면·버튼 흐름 확인(요청 경로·본문 포함), 실제 백엔드로는 아직 안 눌러 봤습니다. 회원 정지는 2026-12-24에 더했습니다 | `admin-web/src/pages/Reports.tsx` |
| ❌ | 자동 숨김 알림(문서 40 R7) 미구현 — 알람 스크립트는 outbox 실패·호스트 지표뿐 | `infra/host/alarm/`, [`../decisions/automation-and-data-pipeline-candidates.md`](../decisions/automation-and-data-pipeline-candidates.md) §5-7 |

**DB 쪽 (같은 날 확인)**

| 상태 | 항목 | 근거 |
|---|---|---|
| 🔴 | 운영 MySQL이 `mysql:8.0` 태그(버전 고정 없음)이고 **8.0은 2026년 4월 공식 지원 종료**. compose 이미지(`mysql`·`nginx`·앞단 `caddy`)는 Dependabot이 안 봅니다(Dockerfile 경로만 등록) | `docker-compose.prod.yml`, `.github/dependabot.yml`, [`../decisions/automation-and-data-pipeline-candidates.md`](../decisions/automation-and-data-pipeline-candidates.md) §4-5 |
| ✅ | 백엔드 Spring 6.2.x의 패치 없는 치명 경고 CVE-2026-47890(SSE + view fragment)·47884(XsltView) — **해당 없음 확인(2026-12-09).** SSE는 문자열·DTO만 보내고 view fragment·템플릿 엔진·WebFlux가 없습니다. 6.2 라인은 앞으로도 패치가 없을 수 있어 Boot 4 이전 시기는 사용자 결정 | [`../decisions/automation-and-data-pipeline-candidates.md`](../decisions/automation-and-data-pipeline-candidates.md) §1-E |
| 🔶 | 열린 보안 경고 29개(치명 4·높음 14, 가장 오래된 것 2026-09-01)와 Dependabot PR 13개가 처리되지 않았습니다 | 같은 문서 §1-25·1-26 |
| 🔶 | 탈퇴 회원 데이터 파기를 확인하는 점검이 없습니다(A3의 outbox 페이로드 PII 미확인과 함께) | 같은 문서 §4-8 |
| ❓ | 관리자 조치 기록이 일반 로그로만 남고 14일 뒤 지워집니다. 개인정보 안전성 확보조치 기준의 접속기록 보관(1년, 민감정보 2년)·정기 점검 대상인지 **법률 검토(A1) 때 확인** 필요 | `ops.tf` `retention_in_days = 14`, [`../decisions/automation-and-data-pipeline-candidates.md`](../decisions/automation-and-data-pipeline-candidates.md) §1-22 |
| 🔶 | API 설계 문서(`07-api-design.md`, 37절)가 실제 엔드포인트 104개와 다릅니다(예: 문서 `/auth/register`, 실제 `/member/signup`). 운영은 springdoc이 꺼져 정확한 계약 문서가 없습니다 | [`../decisions/automation-and-data-pipeline-candidates.md`](../decisions/automation-and-data-pipeline-candidates.md) §2-8 |

---

## P0: 출시 전에 반드시 (차단)

### A. 법적·스토어 심사 차단

| # | 항목 | 근거 | 할 일 |
|---|---|---|---|
| A1 | 개인정보 동의·약관·처리방침 화면 없음. 앱이 약 3fps로 **얼굴이 담길 수 있는 프레임을 서버에 전송**하는데 고지가 없습니다 | `frontend/app/(tabs)/exercise.tsx`(당시 341-408번째 줄), `app/(auth)/login.tsx:185-300`, 문서 0건 | 처리방침·약관 작성, 가입 동의 체크, 영상 전송·보관 고지, 키·몸무게 별도 동의 |
| A2 | 회원 탈퇴 UI 없음 (API만 있고 호출하는 곳 0) — 앱스토어 5.1.1(v) 반려 사유 | `frontend/services/authService.ts:23-24`, `mypage.tsx` | 탈퇴 버튼·확인 화면 연결 |
| A3 | 탈퇴가 개인정보를 완전히 못 지움 | 아래 A3 상세 | 아래 참조 |
| A4 | `eas.json` 없음, bundle id/package/buildNumber 없음, name·slug가 `frontend` 템플릿 그대로 | `frontend/app.json:1-37` | EAS 프로파일, 식별자, 앱 이름·아이콘 |
| A5 | 카메라 권한 문구(`expo-camera` 플러그인) 없음, 영구 거부 시 설정 이동(`Linking.openSettings`) 없음 | `app.json`, `exercise.tsx:500-514` | 한국어 목적 문구, 거부 분기 |
| A6 | 프로덕션 API 주소가 가짜(`api.shadowfit.com`), 주입 경로 없음. AI 쪽은 https 필수인데 `aiService.ts`와 입장 불일치 | `frontend/services/api.ts:35`, `aiService.ts:287-311` | 실제 도메인 확정 후 `EXPO_PUBLIC_*`로 주입 |
| A7 | 비밀번호 재설정이 **가짜 성공**(`setTimeout` 후 "변경 완료" 표시) | `frontend/app/(auth)/reset-password.tsx:42,65,88` | 실구현하거나 화면 제거 |
| A8 | 크래시 리포팅·OTA 없음 | `frontend/package.json` | Sentry 등 + `expo-updates` |

**A3 상세 (탈퇴할 때 남는 문제 3개)**
- 피드 사진 파일이 안 지워짐: `FeedPhotoStorage.deleteQuietly`는 있으나 탈퇴 경로에서 호출 없음 (`MemberService.java:344-379`)
- **그룹장이 탈퇴하면 그룹 전체가 CASCADE 삭제**되어 다른 멤버의 피드·멤버십도 사라짐 (`V12__add_group_tables.sql:13`). `leaveGroup`에는 양도 가드가 있으나 `deleteAccount`에는 없음 (`GroupService.java:203-206`)
- pose_data 비동기 삭제는 실패해도 재시도 없음. 실패하면 월 파티션 TTL이 지나야 지워져 최대 약 2개월 남을 수 있음 (`PoseDataCleanupService.java:29-36`)

### B. 인증·보안

| # | 항목 | 근거 | 할 일 |
|---|---|---|---|
| B1 | **refresh 토큰을 access 토큰으로 사용 가능.** 토큰 종류 claim이 없어 7일짜리 refresh가 API 접근에 그대로 통합니다 | `JwtAuthFilter.java`(당시 220-231번째 줄), `JwtUtil.java:75-97` | `typ` claim 추가 + 필터에서 access만 허용 + 테스트 |
| B2 | 로그인이 계정 존재 여부를 노출 (없으면 404 `U001`, 틀리면 401 `A005`) | `MemberService.java:112,115` | 동일 응답으로 통일 |
| B3 | 토큰 생성마다 **이메일을 INFO 로그**에 남김 | `JwtUtil.java:80` | 로그 제거 (`JwtAuthFilter`는 #411로 이미 제거됨) |
| B4 | AI 서버 `/pose` 인증이 **앱 번들에 들어가는 공개 토큰 하나** — 누구나 호출 가능. 토큰 비교가 상수시간이 아님. rate limit 없음 | `ai-server/app/middleware/auth.py:49-59`, `config.py:79-87`, 이슈 #187 | 사용자 JWT 기반 인증 또는 세션 발급 토큰, `hmac.compare_digest`, nginx `limit_req` |
| B5 | 세션 없는 `/pose` 요청이 검출기 풀 상한을 우회(스레드 로컬 검출기) | `pose.py:221`, `mediapipe_detector.py:112-117` | 세션 필수화 또는 풀 편입 |
| B6 | deprecated `/api/v1/video/analyze`가 남아 있음: 무제한 업로드 + 이벤트 루프 블로킹 | `ai-server/app/**/video.py:23-38`, `router.py:11` | 라우트 제거 |
| B7 | 앱 `.env`에 옛 내부 토큰 변수가 남아 있음. 번들에 들어간 적 있으면 교체 필요 | `frontend/.env` (값은 문서에 옮기지 않음) | **본인 확인 후 교체** |
| B8 | 커밋된 EC2 부트스트랩 로그 3곳에 토큰 형태 문자열 (폐기 여부 미확인, git 이력에도 남음) | `loadtest/results/ai-worker-load-soak-2026-08-28/bootstrap_target.log:23-24`, `.../coresidency-aws-b-2026-08-16/bootstrap_target.log:14-15`, `.../e2e-interaction-aws-2026-08-30/userdata-target.sh:9-10` | 현재 운영 토큰과 다른지 확인, 같다면 교체 |
| B9 | ~~관리자 role을 가입 시 클라이언트가 지정 가능~~ → **정정: 코드에는 문제가 없습니다.** 이슈 #138 이후 서버가 `USER`로 고정하고 회귀 테스트가 있습니다(`MemberRequestDto` 주석, `MemberService.java:294-296`). `REQUIREMENTS.md` §9 설명만 옛 내용입니다 | `docs/REQUIREMENTS.md` | 문서 정정 |

### C. 운영 기반

| # | 항목 | 근거 |
|---|---|---|
| C1 | **운영 호스트가 0대.** CD는 GHCR 이미지 푸시에서 끝나고, prod compose는 실호스트 검증 0회 | `.github/workflows/cd-backend.yml` 하단, `docs/19-deployment.md` §3 |
| C2 | TLS·리버스 프록시 없음. 8080/8000이 평문 직접 노출. nginx `location /`가 전 경로를 통과시켜 `/metrics`도 외부에 닿을 수 있어 보임(실행 확인하지 못함) | `nginx-ai/default.conf`, `docker-compose.prod.yml:218-219` |
| C3 | 백업 **자동화** 없음(복구 시간 측정만 있음). 주기·보존 기간 숫자 미정 | `docs/decisions/rpo-rto-targets.md`, `19-deployment.md` §4.2 |
| C4 | 알람 규칙 0건, 스케줄러·outbox 상태를 보는 HealthIndicator 0건 | `monitoring/prometheus.yml`, `SessionTimeoutScheduler.java:133-135` |
| C5 | staging 환경 없음 | 관련 파일 0건 |
| C6 | **저장소 비공개 전환과 CI 러너 이전**(2027-01-02 사용자 결정: 출시 전에 한다). 그때까지는 공개 저장소와 GitHub 러너를 유지한다. 할 일은 아래 C6 상세 | 저장소 설정, `.github/workflows/` |

**C6 상세 (비공개로 바꾸기 전에 할 일)**
- 요금제를 정한다(미정). 비공개 저장소는 무료 플랜에서 규칙셋·자동 병합·머지 큐·CodeQL 을 못 쓴다. Team 은 규칙셋과 자동 병합이 되고, 머지 큐는 Enterprise Cloud 여야 한다
- 머지 큐를 «최신 main 을 합친 PR 만 병합» 규칙으로 바꾸고, 머지 큐의 실행 결과를 찾는 `cd-backend.yml`·`cd-ai-server.yml` 을 고친다
- 러너를 직접 띄운다. 2027-01-01 하루의 실행 1,947건 중 1,000건만 표본으로 추정해도 약 4,400분이라 무료 분(월 2,000분)으로는 안 된다. 머지 관문이 다른 검사를 기다리며 러너를 차지하므로 하나로는 멈출 수 있다
- CodeQL 을 대신할 검사를 정한다(후보 Semgrep)
- `loadtest/aws/bootstrap.sh` 를 로그인 없이 내려받는 EC2 측정 절차를 바꾼다
- 공개로 남는 분리 저장소(`backend`·`frontend`·`ai-server`)와 포크를 어떻게 할지 정한다

---

## P1: 첫 사용자(베타) 받기 전에

### D. 데이터·정합성에서 남은 문제

| # | 항목 | 근거 |
|---|---|---|
| D1 | **outbox 테이블 무한 증가** — purge 쿼리가 정의만 있고 호출하는 곳 0건 (직접 확인) | `OutboxEventRepository.java:179-180` |
| D2 | FAILED가 된 STOP_ANALYSIS 행은 사람이 볼 수단·알림이 없음 | `AbstractOutboxPublisher.java:172,183` |
| D3 | **AI 서버 방치 세션 정리 장치 없음.** 상태가 프로세스 메모리에만 있고 `StopAnalysis`가 안 오면 검출기(약 100MB)가 재기동까지 남아 신규 세션이 `RESOURCE_EXHAUSTED`로 막힘 | `ai-server/app/grpc/session_state.py:346-514`, `exercise_servicer.py:443` |
| D4 | AI `StartAnalysis`가 비멱등 — 중복 호출이 진행 중 세션을 덮어써 초기화 | `session_state.py:372-387` |
| D5 | 워커 1개 장애 시 컨테이너 전체 재기동(측정 24초, 활성 세션 전부 소실). 서버 2대 이상이면 세션 라우팅 구조가 성립 안 함 | `ai-server/entrypoint.sh:30-33`, `docs/decisions/ai-horizontal-scaling.md` |
| D6 | pose_data 적재에 백프레셔·rate limit 없음, `@Async` 큐 상한 추정 불가(Boot 기본값 추론) | `AsyncConfig.java:30-32` |
| D7 | 타임아웃 스케줄러 ShedLock 없음(데이터는 상태 가드·`@Version`으로 안전, 낭비만 발생). IN_PROGRESS 전체를 매 tick 읽음 | `SessionTimeoutScheduler.java:55,73-74` |
| D8 | 낙관락 3회 소진 시 INTERNAL로 응답 — AI가 다시 시도해도 안 되는 실패로 잘못 볼 수 있음. AI 쪽 `_RETRYABLE_CODES` 대응은 미확인 | `ExerciseGrpcService.java:352-355` |
| D9 | AI→Spring 프레임 배치 전송이 요청 스레드에서 최악 약 19초 블로킹. 전송이 끝까지 실패해도 AI 쪽 rep 카운트는 진행 → DB와 어긋남 | `ai-server/app/.../pose.py:502,534-547` |
| D10 | 디코드 실패·미지원 `exercise_type`이 500으로 나감(클라이언트 오류가 서버 오류로 보임) | `image_utils.py:22`, `angle_calculator.py:38-40` |
| D11 | 405·415·필수 파라미터 누락이 `Exception.class`로 떨어져 500 가능성(실제 동작 미확인). PR #809가 이미 이를 다루는 중 | `GlobalExceptionHandler.java:183-187` |

### E. 정확도·품질 (제품 신뢰의 핵심)

| # | 항목 | 근거 |
|---|---|---|
| E1 | 실영상 라벨 데이터가 소수(6개 영상). `squat_front_01`은 5회 중 1회만 검출, 원인 미해결(3fps 표본화 한계) | `docs/verification/2026-09-21-verification-report.md` |
| E2 | 정확히 3fps로 전송 시 서버 유입 상한(300ms)에 걸려 rep이 4/5로 과소 집계(재현 2회), 2.5fps는 5/5. 클라이언트 간격과 서버 상한 여유가 30ms뿐 | 검증 보고서 §7-3, `session_state.py:71` |
| E3 | 점수 계산 예외·기준 각도 부재 시 **조용히 0점** → "즉시 자세 수정 필요"로 매핑 | `squat_analyzer.py:127-133,266-268` |
| E4 | 응답에 신뢰도 필드 없음, 판정할 수 없는 경우를 구분하지 못함 | `ai-server/app/models/pose.py:112-145` |
| E5 | 임계값(rep 판정 4/15/60, 하프 스쿼트, DTW τ·허용오차)이 소수 영상으로 손으로 맞춘 값, 코드가 미검증이라고 인정 | `session_state.py:28-71`, `squat_counter.py:65-81`, `config.py:59-64` |
| E6 | 기준 좌표 추출이 비결정적(같은 영상·코드인데 결과가 갈림, 이슈 #224) | `exercise_servicer.py:137-146` |
| E7 | 런지는 횟수만 셈, 기준 대비 점수 없음. `exerciseTypeOf` 기본값이 `'squat'`이라 미지원 종목이 스쿼트로 처리됨 | `exercise_servicer.py:41-42`, `exercise.tsx:36-47` |

### F. 앱 품질

| # | 항목 | 근거 |
|---|---|---|
| F1 | 앱 테스트 사실상 0건, 인증 경합 로직(`api.ts`, `sessionVersion.ts`)에 테스트 없음. `lib/motion/run-tests.cjs`(약 105개)는 CI에 연결 안 됨 | `frontend/components/__tests__`, `lib/motion/` |
| F2 | 오프라인 감지 없음, 화면 다수가 `console.warn`만 남기고 사용자에게 아무 표시 없음, 자동 재시도 없음 | `groups.tsx:48`, `index.tsx:97` 등 |
| F3 | 로그가 `__DEV__` 가드 없이 서버 응답 본문을 출력 | `login.tsx:228`, `exercise.tsx:263` 등 |
| F4 | 운동 중 뒤로가기가 세션을 종료하지 않음, 격자·전체화면 버튼은 눌러도 동작하지 않음 | `exercise.tsx`(당시 530-540번째 줄) |
| F5 | 정지 사진 촬영 방식이라 프레임 속도·배터리에 한계. 실기기 성능 검증 결과 **미확인**(`react-native-vision-camera` 도입 미결정) | `exercise.tsx`(당시 341-408번째 줄), `docs/20-eas-build-guide.md` |
| F6 | 접근성 라벨 거의 없음 | 전체 약 9곳 |
| F7 | TODO 5건: 비밀번호 재설정 3건, 공지·QnA 더미 데이터 2건 | `reset-password.tsx`, `app/board/notice.tsx:24`, `qna.tsx:27` |

### G. 관리자(admin-web)

| # | 항목 | 근거 |
|---|---|---|
| G1 | 프로덕션 배포 구성 없음(정적 호스팅·`/api` 라우팅·compose 서비스 0). 빌드가 `frontend/` 소스에 의존 | `admin-web/src/api.ts:57`, `components/MannequinReferenceModal.tsx:2` |
| G2 | 🔶 토큰이 localStorage(XSS 노출). CSP는 2027-01-02에 **기록만** 하는 헤더(Report-Only)를 넣음. 아직 막지는 않음: 3D 시범의 인라인 스크립트를 따로 뗀 뒤 막기로 바꿈 | `admin-web/src/api.ts`, `admin-web/Caddyfile` |
| G3 | 회원 정지·권한 변경, 공지·QnA 관리, 신고 처리, 감사 로그 없음 | `admin-web/src/App.tsx:352-359` |

---

## P2: 서비스 규모를 키울 때

- **다중 인스턴스**: AI 서버 어피니티 라우팅 방식 미결정, 인메모리 rate limiter·WebSocket 레지스트리가 단일 인스턴스 전제(`FixedWindowCounter.java:22`, `GroupSocketRegistry.java:21-22`), nginx map이 워커 0~9만 지원
- **백엔드 2대(배포 겹침 구간 포함)** 🔶: 실시간 전달·그룹 연결 끊기·시도 제한·로컬 캐시가 서버마다 따로입니다(2027-01-01 EC2 2대로 재현, [`spring-two-instances.md`](../decisions/spring-two-instances.md)). 나간 회원의 그룹 WebSocket 이 계속 받던 것은 2027-01-02 수정 ✅, 나머지는 그대로
- **전송 구간 암호화**: gRPC 평문(`ExerciseAnalysisService.java:116`, `ai-server/app/grpc/server.py:93`), DB `useSSL=false`(`application.yml:43`). 같은 도커 네트워크 안이면 허용 가능한 선택일 수 있으나 결정을 문서로 남길 것
- gRPC reflection 기본 ON(`application.yml:159`), CORS `*`(`WebConfig.java:84`, `ai-server/config.py:108`), AI `DEBUG` 기본 True(`config.py:7`)
- 가입 입력 검증(이메일 형식·비밀번호 정책·username 길이)이 `@NotBlank`뿐(`MemberRequestDto.java`), 앱도 6자 이상만 확인(`login.tsx:210`)
- 컨테이너 root 실행·`HEALTHCHECK` 없음(backend·ai-server Dockerfile), ai-server 이미지에 `analysis_data/`(51MB) 등 데이터 포함, `requirements.txt` lock·해시 없음(`grpcio>=1.83.1`은 범위 지정), mediapipe 0.10.21에 묶여 업그레이드 막힘
- 로깅이 평문 콘솔(JSON 구조화·수집 없음), `/health`가 gRPC 서빙만 보고 검출기 풀은 안 봄, AI 지표 일부가 기본 설정에서 비노출(`main.py:131-141`)
- 에러코드 문서 불일치: enum에만 있는 코드 21개(C006, C007, G012~G014, GL001, GL002, R002, T001, W011~W022), 응답에 `code` 필드 없음(PR #809가 다루는 중), 만료 토큰과 잘못된 토큰 구분 불가(`TOKEN_EXPIRED` 미사용)
- WebSocket 토큰이 쿼리스트링(`JwtHandshakeInterceptor.java:96-97`), `/feed-photos/**` 무인증(UUID 파일명에만 의존)
- 테스트: 기본 H2 / MySQL 고유 동작은 `race` 프로파일에서만 검증, jacoco 없음, AI 서버 gRPC 통합 테스트 없음
- DB: 롤백 스크립트 없음(Flyway Community), `baseline-version: 2`, 무중단 마이그레이션 도구 미확인

---

## 5. 정책·사업 결정이 필요한 것 (코드로 해결할 수 없음)

**갱신 (2026-11-26).** 문서 39에서 도메인·스토어 계정·호스트 등 일부를 확정했습니다([39 «확정 내역»](./39-p0-launch-blockers-design.md)). 아래 번호별 상태는 다음과 같습니다.

- ① YouTube 기준 영상: 아직 정하지 않았습니다(#800에서 URL 입력을 400으로 거절하게만 했습니다).
- ② 타깃·범위: README를 제품 소개 중심으로 다시 썼습니다(#876). PRD·REQUIREMENTS를 갱신했는지는 확인하지 않았습니다.
- ③ 수익·비용 모델: 호스트는 **AWS EC2 단일 호스트**로 정했고(39 D-3), 수익 모델 문서는 없습니다.
- ④ Gemini 프롬프트: **집계 숫자만 보내는 것을 확인했습니다**(`WeeklyReportPrompt` 머리말, 키/몸무게/이름/이메일 grep 0건).
- ⑤ `analysis_data/`·`reference_data/` 촬영 동의: 아직 확인하지 않았습니다.

1. **YouTube 기준 영상 수집**: 코드에는 다운로드 로직이 없고 ToS 때문에 의도적으로 거부합니다(`exercise_servicer.py:564-571`). 설계 문서는 "결정 전"(`docs/decisions/youtube-coordinate-harvest.md`). 대안(CC 라이선스·자체 촬영)과 함께 결정 필요. 법률 검토는 이 점검 범위 밖
2. **타깃 사용자와 범위**: PRD가 옛 내용입니다. 만들지 않겠다고 적은 소셜·런지·목표·트레이너 기능이 이미 마이그레이션(V11·V12·V13·V17·V18·V20·V27·V28)에 들어가 있습니다. PRD·REQUIREMENTS를 코드 기준으로 갱신하거나 기능을 접을지 결정
3. **수익·비용 모델**: 문서 없음. PRD §6은 "졸업작품 겸 포트폴리오"라고 명시. 상용 서비스로 갈지에 따라 P0 범위가 달라짐
4. **Gemini로 보내는 프롬프트의 신체 수치 포함 여부**와 처리방침상 제3자 제공 고지(**미확인**)
5. 저장소에 포함된 실사용자 촬영 영상 기반 `analysis_data/`·`reference_data/`(`kkw`, `60kg_squat` 등)의 촬영 동의·공개 범위(**미확인**)

---

## 6. failure-modes.md(2026-06-08 초안) 항목별 현재 상태

해결된 것: **S3**(deadline 5초) · **I1**(단일 트랜잭션 batchUpdate) · **I2**(UNIQUE `uk_pose_event`(session_id, rep_number, timestamp_sec, created_at) + ODKU. 초안이 제안한 2컬럼 키는 아님. 파티션 때문에 `created_at` 포함) · **E1**(outbox로 at-least-once) · **D3**(파티션 2개월분 자동 생성) · **A1**(refresh 회전·재사용 감지) · C1·C2·T1(원래 ✅ 유지)

부분 해결: **S1**(실패 통지·FAILED 전환됨, 재시도는 의도적으로 없음) · **S2**(활성화 시점 검증은 있고 세션 시작 경로엔 없음) · **E2**·**C3**·**C4**(타임아웃 후 StopAnalysis로 결과 재수신하는 경로는 있으나 DLQ 없음, AI 세션 상태가 남아 있어야 성립) · **T3**(ShedLock 없음, 데이터는 안전) · D1

아직 없는 것: **I3**(백프레셔·rate limit 0) · **T2**(스케줄러 다운 감지 수단 0)

이 문서의 갱신본이 `E:\init-wt-failure-modes`(`docs/failure-modes-refresh`)에 미커밋으로 있으므로, 위 표와 대조해 반영할 것.

---

## 7. 미확인 (이번 점검의 한계)

**갱신 (2026-11-26) 추가분.** 이번에도 코드와 이력만 비교했고 **실행하지 않았습니다.** 새로 확인이 필요한 것은 다음과 같습니다. ⓐ #915 알람이 **실제 AWS에서 울리는지** ⓑ #926 `LoadError`·복귀 재시도가 **실기기·로그인 상태에서 렌더링되는지**(웹에서 오프라인 배너 렌더링만 확인) ⓒ #906 리포트 응답에 `jointCoordinates`가 실제로 실려 오는지 ⓓ 카메라 권한 문구가 «보관하지 않습니다» 라고 단정하는 근거 — AI 서버 코드에 디스크 쓰기는 grep 0건이지만 **전수 조사는 아니고**, 중계 프록시의 임시 파일(처리방침 초안 `[확인 필요]`)은 확인하지 못했습니다.

**갱신 (2026-12-31) 추가분.** ✅ Spring↔AI HTTP 전환(ADR-0015) 뒤 장애 주입을 1판씩 돌려 데이터 유실은 보지 못했습니다(완료 콜백이 끊긴 채 끝나는 경우는 ❓). 🔶 끝난 세션의 자동 재부착이 아웃박스 `FAILED` 로 남아 헛알람이 날 수 있습니다([#1710](https://github.com/Shadowfit/init/issues/1710)). 근거: [`grpc-vs-webclient.md`](../decisions/grpc-vs-webclient.md) §9-3.

**갱신 (2027-01-01) 추가분.** ❓ 2026-12-31 EC2 에서 135세션 p95 가 약 520ms 였습니다(c7i.xlarge, 프로파일을 켠 1판). 12-17 의 175ms 보다 나쁜데 원인은 확인하지 않았습니다. 🔶 #1703 의 `Landmark` 일괄 생성은 서버에서 효과를 확인하지 못했습니다([12-31 프로파일](../../loadtest/results/ai-cpu-profile-2026-12-31/README.md)).

**갱신 (2027-01-01) 추가분.** 🔶 기준 영상 추출이 도는 동안 운동 판정 p95 가 약 300~500ms 까지 올라갑니다(c7i.xlarge·126세션, #1476). AI 메모리는 최고 611MiB 로 한도 1,024MiB 안이었습니다. ❓ 추출 성공 경로의 메모리는 재지 않았습니다. 상세는 [`ai-load-budget.md` §9](../decisions/ai-load-budget.md).

**갱신 (2027-01-02) 추가분.** ✅ 탈퇴 회원의 좌표를 지우는 동안 다른 회원의 저장이 최대 34.7초 밀리던 것을 0.38초로 줄였습니다(#1361). ✅ 로그인이 초당 20건을 넘으면 운동 저장과 조회가 밀려, 비밀번호 계산을 동시에 2개로 막았습니다(#1360, PR #1755. 2027-01-02 사용자 확정). ✅ 본문을 천천히 보내는 연결 200개로 모두가 멈추던 것을 한 IP 50개로 제한했습니다(#1218, PR #1770. 2027-01-02 사용자 확정). 🔶 여러 IP 에서 나눠 보내는 것은 막지 못합니다. ✅ AI 워커를 줄이면 이어지지 못하던 운동을 앱이 재연결하게 했습니다(#1559, PR #1779). 나머지 점검도 끝났습니다. ❓ 운영 서버에서는 재지 않았습니다. 상세는 [`failure-bottleneck-checks.md`](../decisions/failure-bottleneck-checks.md).

- 앱·서버·테스트를 **실행하지 않았습니다.** 테스트 개수(AI 약 279개, 백엔드 `@Test` 1,136개)는 grep 집계이고 통과 여부는 미확인
- AI 서버가 업로드 프레임을 디스크에 저장하는지(grep에선 없었으나 전수 조사 아님), EAS 빌드 산출물의 실제 권한 문구, 릴리스 빌드의 라우팅 가드·실기기 성능
- GitHub 브랜치 보호·Secrets 설정, prod compose의 healthcheck·리소스 제한, `cd-backend.yml` 전체
- 그룹·피드·알림 서비스의 소유권(IDOR) 검사 전수, 관리자 컨트롤러 6개 외 `@PreAuthorize` 적용 여부
- 서버 쪽 로그인 rate limit 외의 보호, Spring 기본 보안 헤더 적용 여부
- 워크트리 비교는 로컬 main이 origin/main보다 7커밋 뒤처진 상태 기준이라 ahead/behind 수치가 부정확할 수 있습니다. 미머지 브랜치 87개, 열린 PR 14건(의존성 봇 PR 3건이 약 2주 방치)

---

## 8. 권장 착수 순서

### 현재 기준 남은 순서 (2026-11-26 갱신)

아래 11-18 목록의 1·2·3번은 대부분 끝났습니다(B1~B3·B6·D1·E3 ✅, A1~A3·A5·A7 ✅/🔶). 남은 것:

1. **사람이 정할 것(정해야 다음 작업을 할 수 있습니다)**: 운영 **도메인 이름** 연결(A6·C2보다 먼저 필요. bundle id는 2026-12-31에 정함), IAM 권한이 있는 AWS 자격 준비(현재 PC의 자격은 부하 테스트용 임시 사용자라 IAM 조회조차 막혀 `terraform apply` 불가).
2. **사람이 확인할 것**: B7·B8 토큰 폐기·교체, 처리방침 `[확인 필요]` 항목과 법률 검토.
3. **운영 호스트 최초 프로비저닝(C1)**: `terraform plan`으로 EC2 신규 생성 확인 → apply → 시크릿 → 첫 배포. 이때 **#915 알람(C4)이 같이 적용**됩니다.
4. **TLS·프록시(C2)**: Caddy + `forward-headers-strategy` + rate limit 통합 테스트를 한 묶음으로.
5. **빌드·관측(A4·A8)**: EAS 빌드(bundle id는 정함), Sentry(개인정보 마스킹 포함).
6. **AI 인증 마무리(B4·B5)**: 정적 공개 토큰 제거 3단계, 세션 없는 `/pose` 경로.
7. **앱 마무리**: 푸시 알림(`expo-notifications` 미설치: 친구 재촉·응원이 폰에 안 옵니다), 마이페이지·출석 달력 로딩 실패, 운동 중 연결 끊김, 문의 메일 주소(문의는 문서 42, 공지는 문서 43).
8. **병행**: 알람 범위 확대(백업 실패·백엔드 다운·pending 적체), 베타 10명 모집 → E 계열 정확도 데이터.

### 원문 (2026-11-18)

1. **반나절 (코드 몇 줄)**: B1(토큰 종류 claim), B3(이메일 로그 제거), B2(응답 통일), D1(outbox purge 호출), B6(`/video/analyze` 제거), E3(0점 폴백 → "판정 불가")
2. **하루 (확인·결정)**: B7·B8(토큰 폐기 여부 확인), B9(관리자 role 지정 경로), 사업 결정 §5-1·§5-3, 실제 도메인 확정(A6)
3. **며칠**: A1·A2·A3(개인정보·탈퇴 일체), A4·A5·A8(빌드 식별자·권한 문구·Sentry), A7(재설정 실구현 또는 제거), D3·D4(AI 세션 TTL·멱등)
4. **병행**: 베타 호스트 1대에 배포(C1·C2) → 알람(C4)과 백업 자동화(C3) → 10명 규모 베타로 E 계열 정확도 데이터 수집

가장 부족한 것은 실제 사용자 검증입니다. 위 1~3을 하는 동안 베타 사용자를 모집하면 E1·E2·F5에서 "미확인"으로 남은 것을 실제 수치로 확인할 수 있습니다.
