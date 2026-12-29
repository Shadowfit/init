# 40. 신고·차단·필터 설계: 스토어 심사(Apple 1.2 / Google Play UGC)

작성: 2026-12-03. 같은 날 사용자와 함께 결정했습니다(아래 §1). **구현을 마쳤고**, 부분별 내용은 아래 «구현 메모»에 있습니다. 약관 조항의 법률 검토, 실시간(WebSocket) 이벤트 거르기, 실제 서버와 기기 확인이 남았습니다.

## 0. 필요한 이유

모임 피드에는 사용자가 만드는 콘텐츠가 있습니다. 공유 글의 **사진과 캡션(200자)**, **응원 한마디**, **모임 이름과 설명**, **닉네임과 프로필 사진**입니다.

Apple App Review Guideline 1.2(User-Generated Content)는 이런 앱에 네 가지를 요구합니다.

1. 부적절한 콘텐츠를 거르는 수단(필터)
2. 콘텐츠를 신고하는 수단과 신고에 대한 빠른 대응
3. 악용하는 사용자를 차단하는 수단
4. 연락처 공개 + 불쾌한 콘텐츠와 악용하는 사용자를 용납하지 않는다는 약관 고지

Google Play의 사용자 생성 콘텐츠 정책도 신고, 차단, 약관 고지를 요구합니다.

설계를 시작한 2026-12-03에는 코드에 신고, 차단, 정지, 필터가 **하나도 없었습니다**(grep으로 확인). 관리자가 글(`DELETE /admin/feed-posts/{id}`)과 모임을 지우는 기능만 있었습니다.

## 1. 결정 (2026-12-03)

| # | 질문 | 결정 |
|---|---|---|
| R1 | 신고 대상 | **공유 글(사진·캡션), 응원 한마디, 사용자(닉네임·프로필)**. 모임 이름과 설명은 모임장을 «사용자 신고»하면서 사유로 적습니다 |
| R2 | 신고하면 바로 일어나는 일 | **신고한 사람에게는 바로 숨깁니다. 서로 다른 3명이 신고하면 모두에게 숨기고 관리자 검토를 기다립니다.** 관리자가 복구하거나 삭제합니다 |
| R3 | 차단 효과 | **서로 보이지 않지만 모임에는 남습니다.** 서로의 글, 응원, 사진이 피드에서 보이지 않고, 재촉과 응원 알림도 보낼 수 없습니다 |
| R4 | 관리자 제재 | **콘텐츠 삭제 + 기간 정지(7일·30일·영구).** 정지 중에는 로그인, 토큰 갱신, API를 쓸 수 없고 그 사람의 글도 숨깁니다. 모든 조치는 감사 로그에 남깁니다 |
| R5 | 필터 | **저장할 때 금칙어가 있으면 거절합니다(400).** 대상: 캡션, 응원, 닉네임, 모임 이름과 설명 |
| R6 | 약관 | **동의 항목 `COMMUNITY`를 추가합니다.** 모임 기능에 처음 들어갈 때 한 번 받습니다(기존 회원도 같음) |
| R7 | 자동으로 숨겼을 때 관리자에게 알리는 방법 | **기존 알람 웹훅**(outbox FAILED와 같은 방식: 호스트 스크립트 → CloudWatch → SNS → Lambda → 웹훅). 자세한 내용은 §4 «R7 알람»에 있습니다. 관리자 화면에도 배지를 표시합니다 |

## 2. 데이터 (마이그레이션 V41~)

설계 당시 V38~V40은 이미 main에 있었습니다. 아래 번호는 제안이며, 구현할 때 다음 번호를 씁니다.

```sql
-- 신고. 같은 사람이 같은 대상을 두 번 신고할 수 없다(누적 3명 판정의 근거).
CREATE TABLE content_reports (
  id            BIGINT AUTO_INCREMENT PRIMARY KEY,
  reporter_id   BIGINT       NOT NULL,           -- FK members (탈퇴 시 CASCADE)
  target_type   VARCHAR(20)  NOT NULL,           -- FEED_POST | CHEER | MEMBER
  target_id     BIGINT       NOT NULL,           -- group_events.id | event_cheers.id | members.id
  target_owner_id BIGINT     NOT NULL,           -- 피신고자(정지 판단·목록 묶기)
  reason        VARCHAR(30)  NOT NULL,           -- SPAM | ABUSE | SEXUAL | HATE | PRIVACY | OTHER
  detail        VARCHAR(300) NULL,
  status        VARCHAR(20)  NOT NULL DEFAULT 'OPEN', -- OPEN | ACTIONED | DISMISSED
  created_at    DATETIME     NOT NULL,
  resolved_at   DATETIME     NULL,
  resolved_by   VARCHAR(100) NULL,
  UNIQUE KEY uk_report (reporter_id, target_type, target_id),
  KEY ix_report_target (target_type, target_id, status),
  KEY ix_report_status (status, created_at)
);

-- 콘텐츠 상태. 행을 지우지 않고 «숨김» 으로 둔다 — 관리자가 복구할 수 있어야 해서.
ALTER TABLE group_events  ADD COLUMN moderation_status VARCHAR(20) NULL; -- NULL=정상 | HIDDEN(자동 숨김·검토 대기) | REMOVED(관리자 삭제)
ALTER TABLE event_cheers  ADD COLUMN moderation_status VARCHAR(20) NULL;

-- 차단. 한 방향으로 저장하고, 조회는 양방향으로 본다(R3). ✅ V41 로 구현(PR ①) — 대리키 id + UNIQUE(blocker_id, blocked_id).
CREATE TABLE member_blocks (
  id          BIGINT   AUTO_INCREMENT PRIMARY KEY,
  blocker_id  BIGINT   NOT NULL,   -- FK users ON DELETE CASCADE
  blocked_id  BIGINT   NOT NULL,   -- FK users ON DELETE CASCADE
  created_at  DATETIME NOT NULL,
  UNIQUE KEY uk_member_blocks_pair (blocker_id, blocked_id),
  KEY ix_member_blocks_blocked (blocked_id)
);

-- 정지.
ALTER TABLE members ADD COLUMN suspended_until DATETIME NULL; -- NULL=정상, 9999-12-31=영구

-- 관리자 조치 감사 로그(정지·해제·삭제·복구·신고 기각). D2 의 outbox 재전송 감사도 언젠가 여기로 합칠 수 있다.
CREATE TABLE moderation_actions (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY,
  admin_email VARCHAR(100) NOT NULL,
  action      VARCHAR(30)  NOT NULL,  -- REMOVE_CONTENT | RESTORE_CONTENT | SUSPEND | UNSUSPEND | DISMISS_REPORT
  target_type VARCHAR(20)  NOT NULL,
  target_id   BIGINT       NOT NULL,
  reason      VARCHAR(300) NULL,
  created_at  DATETIME     NOT NULL,
  KEY ix_action_target (target_type, target_id)
);
```

`member_consents.consent_type`은 VARCHAR라 `COMMUNITY`를 추가할 때 마이그레이션이 필요 없습니다(`ConsentType` enum만 추가).

## 3. API

### 앱
| 메서드 | 경로 | 내용 |
|---|---|---|
| POST | `/reports` | `{targetType, targetId, reason, detail?}`. 이미 신고했어도 200. 자기 자신이나 자기 글을 신고하면 400. 볼 수 없는 대상(다른 모임)이면 404 |
| POST | `/blocks/{memberId}` | 차단(여러 번 보내도 결과가 같음). 자기 자신이면 400 |
| DELETE | `/blocks/{memberId}` | 해제(여러 번 보내도 결과가 같음) |
| GET | `/blocks` | 내 차단 목록(마이페이지 «차단한 사용자») |

### 관리자 (`/admin`, ADMIN 권한)
| 메서드 | 경로 | 내용 |
|---|---|---|
| GET | `/admin/reports?status=OPEN&targetType=` | 대상별로 묶은 목록: 대상 미리보기(캡션, 사진 썸네일, 응원 문구, 닉네임), 신고 수, 사유별 개수, 숨김 여부 |
| POST | `/admin/reports/targets/{type}/{id}/remove` | 콘텐츠 삭제(REMOVED) + 그 대상의 OPEN 신고를 ACTIONED로 변경 |
| POST | `/admin/reports/targets/{type}/{id}/restore` | 숨김 해제 + 신고를 DISMISSED로 변경 |
| POST | `/admin/members/{id}/suspend` | `{days: 7|30|null(영구), reason}` |
| POST | `/admin/members/{id}/unsuspend` | |
| GET | `/admin/moderation-actions?targetType=&targetId=` | 감사 로그 |

## 4. 동작 규칙

**R2 신고가 쌓였을 때 숨기기**: 신고를 저장하는 트랜잭션에서 `COUNT(DISTINCT reporter_id) WHERE target AND status=OPEN`을 확인하고 3 이상이면 `moderation_status=HIDDEN`으로 바꿉니다. 여러 명이 동시에 신고해도 UNIQUE 키와 조건부 UPDATE(`WHERE moderation_status IS NULL`) 덕분에 한 번만 바뀝니다. 3은 설정값(`moderation.auto-hide-threshold`)입니다. MEMBER 신고는 자동으로 숨기지 않고 관리자만 검토합니다. 여러 명이 짜고 허위로 신고하면 사람이 자동으로 숨겨질 수 있기 때문입니다.

**신고된 응원의 문구 보관**(2026-12-25 사용자 결정): 응원을 신고하면 그때의 문구를 `content_reports.reported_text`에 함께 저장합니다(V52). 작성자가 응원을 지우거나 고쳐도 관리자는 신고 화면에서 «신고 당시» 문구를 볼 수 있습니다. 신고를 닫은 뒤에도 남고, 작성자나 신고자가 탈퇴하면 신고와 함께 지워집니다. 공유 글은 작성자가 따로 지우거나 고칠 수 없어 저장하지 않습니다.

**신고된 응원을 작성자가 지웠을 때**(2026-12-26 사용자 결정): 신고가 한 건이라도 있거나 숨김·삭제된 응원은 작성자가 지워도 행을 남기고 `event_cheers.withdrawn`만 표시합니다(V53). 문구는 비웁니다. 행을 지우면 다시 쓴 응원이 새 행이 되어 숨김이 풀리고 신고 수도 처음부터 다시 세기 때문입니다. 지운 응원은 누구에게도 보이지 않고, 다시 쓰면 숨김과 신고가 이어집니다. 관리자 화면에는 «이미 지워짐»으로 보입니다. 기각해도 지운 응원은 되살아나지 않고, 삭제로 확정하면 그 글에는 작성자가 다시 써도 보이지 않습니다. 신고가 없는 응원은 전처럼 바로 지웁니다.

**피드에서 빼는 것** (`GroupFeedService.feed`, 응원 목록, 사진 URL):
- `moderation_status`가 HIDDEN이나 REMOVED인 글과 응원
- 내가 신고한 글과 응원(OPEN인지와 관계없이)
- 한쪽이라도 차단한 사람의 글과 응원
- 정지 중인 사람의 글과 응원

페이지는 `seq` 커서를 쓰므로 일부를 빼도 문제가 없습니다. 한 페이지에 글이 덜 담길 수 있고, 다음 커서는 «마지막으로 **확인한** seq»로 보냅니다. 마지막으로 **반환한** seq를 보내면 뺀 행이 있는 곳에서 같은 페이지가 반복됩니다.

**WebSocket 실시간 이벤트**: `GroupSocketRegistry.broadcast`는 모임 전체에 보내므로 받는 사람마다 다르게 거를 수 없습니다. 서버에서 거르려면 구조를 바꿔야 합니다. **앱에서 거르는 방식을 제안합니다.** 앱이 차단 목록(`GET /blocks`)을 가지고 있다가, 실시간으로 받은 글의 `senderId`가 목록에 있으면 표시하지 않습니다. 새로고침(REST)할 때는 서버가 거르므로 최종 결과는 맞습니다. HIDDEN으로 바뀐 글은 실시간으로 빼지 않고 다음 조회부터 보이지 않습니다.

**PR ① 구현 메모(2026-12-03)**: 피드와 빠진 글 조회는 **JPQL `NOT IN`** 으로 DB에서 거릅니다(`GroupEventRepository.findVisibleFeed/findVisibleAfter`). 그래서 위에 적은 «한 페이지에 글이 덜 담길 수 있다»는 차단에는 해당하지 않습니다. 페이지가 가득 차서 오고 기존 커서 규칙도 그대로 맞습니다. 신고와 숨김(PR ②)도 같은 방식으로 추가합니다. 목록이 비었을 때 `NOT IN ()`이 되지 않게 존재할 수 없는 id(-1)를 넣습니다(`MemberBlockService.forNotIn`).

**PR ② 구현 메모(2026-12-04)**: 마이그레이션은 V42입니다(`content_reports`, `moderation_actions`, `moderation_status` 컬럼 2개). `content_reports.target_owner_id`는 FK CASCADE라 신고당한 사람이 탈퇴하면 신고도 지워집니다. 자동 숨김은 `UPDATE … WHERE moderation_status IS NULL` 조건을 쓰므로 동시에 신고해도 한 번만 바뀌고 한 번만 집계됩니다. 관리자 «삭제»는 행을 지우지 않고 REMOVED로 바꿉니다. **사진 파일은 남아 있어 `/feed-photos/{name}`으로 열 수 있습니다**(파일 이름을 아는 사람만). 파일까지 지우려면 기존 `DELETE /admin/feed-posts/{id}`를 씁니다. 알람 지표 두 개(`shadowfit.moderation.pending`, `oldest_pending_minutes`)는 이 PR에 넣고, 호스트 스크립트와 terraform은 따로 올렸습니다.

**R3 차단의 다른 효과**
- 재촉과 응원 보내기(`NotificationService.nudge/cheer`): 차단한 사이면 «없는 사람»과 같은 404를 반환합니다. 403을 반환하면 상대가 차단된 것을 알 수 있습니다.
- 친구 현황(`/friends`): 차단한 사이인 사람을 뺍니다.
- 알림함과 읽지 않은 수: 차단한 사이인 사람이 보낸 알림을 뺍니다. 차단하기 전에 받은 알림도 빼고, 해제하면 다시 보입니다. 배지 숫자와 목록에 같은 규칙을 적용해야 «안 읽은 1»이 남지 않습니다.
- 차단한 사이인 사람의 글에 반응하거나 응원하면 «없는 글»과 같은 404(`G009`)를 반환합니다.
- 모임 멤버 목록에는 그대로 보입니다(모임에는 남아 있으므로). 닉네임 옆 «차단함» 표시는 앱에서 처리합니다.

**R4 정지**
- `CustomUserDetails.isAccountNonLocked()`가 `suspended_until > now`이면 false를 반환합니다. `JwtAuthFilter`가 요청마다 회원을 조회하므로(`loadUserByUsername`, 캐시 없음) **바로** 막힙니다. access 토큰이 30분 동안 유효한 것은 문제가 되지 않습니다.
- 정지하면 refresh 토큰을 지워 다시 로그인하게 하고, 로그인은 «정지된 계정입니다(~까지)» 전용 코드로 거절합니다.
- 정지 중에는 그 사람의 글을 피드에서 뺍니다(위 내용). 지우지 않으므로 해제하면 다시 보입니다.
- 관리자 자신과 다른 ADMIN은 정지할 수 없습니다.
- **구현 메모(2026-12-24)**: 마이그레이션 V46(`users.suspended_until`). 아래 내용은 위 설계와 다르거나 새로 정한 것입니다. **Claude 선택(사용자 미확정)**
  - `isAccountNonLocked()` 대신 `Member.isSuspendedAt(now)`로 판정합니다. 기존 메서드에는 «현재 시각»을 정할 `Clock`을 넘길 수 없습니다. `JwtAuthFilter`, 로그인, 토큰 재발급, WebSocket 연결 네 곳에서 호출합니다. 응답은 모두 403 `A009`이고 정지가 풀리는 날짜를 함께 보냅니다. 앱은 401을 받으면 토큰을 다시 발급받으려고 하므로 401을 쓰지 않았습니다.
  - 요청 본문은 `days` 대신 `period: DAYS_7 | DAYS_30 | PERMANENT`(필수)를 씁니다. `days`를 빠뜨렸을 때 «영구» 정지되는 것을 막기 위해서입니다.
  - 정지가 끝났는지는 시각을 비교해 판정하며, 정지를 푸는 스케줄러는 없습니다. 이미 끝난 정지를 «해제»하면 아무 일도 없고 기록도 남지 않습니다.
  - 글과 응원은 차단과 같은 곳(`MemberBlockService.hiddenMemberIds`)에서 숨깁니다. 그래서 피드, 응원, 빠진 글 조회뿐 아니라 친구 현황과 알림함에서도 보이지 않습니다. 모임 멤버 목록에는 그대로 있습니다.
  - 정지하면 refresh 토큰과 푸시 토큰을 지우고 연결된 WebSocket을 끊습니다. 그 회원에 대한 `MEMBER` 신고만 «조치함»으로 닫고, 글과 응원 신고는 따로 판단하도록 남깁니다.
  - ⚠️ 정지된 회원은 모든 API를 쓸 수 없어 앱에서 탈퇴할 수도 없습니다. 메일로 요청하면 관리자가 삭제합니다. 약관 제7조에 적을지는 법률 검토 때 정합니다.
  - **2026-12-29 사용자 결정**: 메일 요청 경로를 유지하고 보강합니다(직접 삭제 API 는 만들지 않음). 정지 안내 문구에 `SUPPORT_EMAIL` 로 요청하는 방법을 붙이고, 약관 제7조 초안에 적었습니다. 정지 회원을 삭제할 때 그룹장이면 거절(G010)하지 않고 가장 먼저 가입한 구성원에게 넘깁니다.

**R5 금칙어**
- `ProfanityFilter`에서 검사하고 목록은 `src/main/resources/moderation/banned-words.txt`(한 줄에 하나)에 둡니다. 공백과 특수문자를 지우고, 소문자로 바꾸고, 분리된 자모 일부를 합친 뒤 부분 일치로 찾습니다.
- 금칙어가 있으면 400 `M001 «사용할 수 없는 표현이 있어요»`를 반환합니다. 목록이 드러나지 않게 어떤 단어인지는 알려 주지 않습니다.
- 대상: 공유 캡션, 응원, 닉네임(가입·변경), 모임 이름과 설명(생성·변경)
- 바꿔 쓴 표현을 모두 막을 수는 없습니다. 필터로 먼저 거르고, 나머지는 신고로 처리합니다.
- 사진은 필터하지 않고 신고로만 처리합니다(이미지 분류는 범위 밖).
- **구현 메모(✅)**
  - 5곳에서 검사합니다: 가입 닉네임(`MemberService.signup`, 중복 검사보다 먼저), 모임 생성 이름과 설명(`GroupService.createGroup`), 공유 캡션(`GroupShareService.share`, 사진 저장보다 먼저), 피드 응원(`GroupFeedService.cheer`), 친구 응원(`NotificationService.cheer`, 받는 사람의 알림과 푸시에 나오므로 추가). 닉네임과 모임 이름을 바꾸는 API는 아직 없습니다. 만들면 같은 `check`를 호출합니다.
  - **공백을 모두 지우지는 않습니다.** 모두 지우면 «다시 발목이»가 «시발»로 걸립니다. 한 글자짜리 단어가 이어진 경우만 붙입니다(«씨 발», «ㅅ ㅂ», «f u c k»).
  - 평범한 문장에도 자주 나오는 말(보지·자지·새끼·걸레·개년·꺼져·뒤져라)은 목록에서 뺐습니다. «시발점»처럼 금칙어가 들어 있는 정상 단어는 `allowed-words.txt`에서 먼저 지웁니다.
  - 목록 파일이 없으면 서버가 시작되지 않습니다. 아무것도 거르지 않는 상태로 실행되는 것을 막기 위해서입니다.

**R6 커뮤니티 동의**
- `ConsentType.COMMUNITY(false)`: 가입할 때 필수가 아닙니다. 모임 탭에 처음 들어가면 동의 화면이 나오고, 거절하면 모임 기능만 쓸 수 없습니다.
- 서버에서도 막습니다. COMMUNITY에 동의하지 않으면 모임 생성, 가입, 공유, 응원 API가 403 `U010`을 반환합니다(처음 적은 `CS00x` 대신 기존 동의 코드 U005~U007에 이어 붙임). 앱에서만 막으면 이전 버전의 앱에서는 막을 수 없습니다.
- 약관 본문(`docs/legal/`)에 «불쾌한 콘텐츠·악용 사용자 무관용, 신고 시 24시간 내 검토» 조항을 추가합니다. **법률 검토가 필요합니다.**
- **구현 메모(2026-12-24)**: 모임 생성(`GroupService.createGroup`), 가입(`GroupService.admit`, 코드와 초대 수락 공통), 공유, 글 응원, 친구 응원에서 막습니다. 조회, 나가기, 재촉, 반응은 막지 않습니다.
  - 다른 동의와 같이 `consent.enforce`가 켜져 있을 때만 막습니다. 기본은 꺼짐입니다.
  - 앱에서는 `CommunityRoute` 안의 `CommunityConsentGate`가 동의를 받습니다. 모임 탭뿐 아니라 모임 화면, 알림함, 딥링크로 들어와도 같은 화면을 거칩니다. 서버의 현재 버전으로 기록하므로 `consent.version.community`를 올리면 다시 받습니다.
  - 이용 규칙 문구는 **Claude 선택(사용자 미확정)** 입니다. 특히 «신고는 24시간 안에 검토»는 운영자가 실제로 지켜야 하는 약속입니다.

**R7 알람**: outbox FAILED 알람(#915)과 같은 방식입니다.
- 백엔드 게이지 두 개:
  - `shadowfit.moderation.pending`: 검토를 기다리는 대상 수(HIDDEN 콘텐츠 + OPEN인 MEMBER 신고 대상)
  - `shadowfit.moderation.oldest_pending_minutes`: 가장 오래 기다린 건의 경과 시간(분, 없으면 0)
- 호스트 스크립트(`infra/host/alarm/publish-outbox-failed.sh`를 «백엔드 지표 올리기»로 넓히거나 하나 더 추가): 같은 1분 타이머로 `ModerationPending`, `ModerationPendingNew`, `ModerationOldestPendingMinutes`를 올립니다.
- 알람 두 개(`infra/terraform/alarm.tf`, 같은 SNS 토픽):
  - `moderation-pending-new`: `ModerationPendingNew > 0`(5분). **전체 개수가 아니라 늘어난 개수를 기준으로 합니다.** OutboxFailed와 같은 이유입니다. 1건이 남아 ALARM 상태이면 두 번째 건이 와도 상태가 바뀌지 않아 알림이 오지 않습니다.
  - `moderation-pending-stale`: `ModerationOldestPendingMinutes > 720`(12시간). 24시간 안에 검토한다는 약속을 놓치기 전에 한 번 더 알립니다.
- 웹훅 메시지에 관리자 화면 «신고» 링크를 넣습니다(Lambda 포워더가 알람 이름으로 링크를 고름).
- 지표가 올라오지 않는 경우는 기존 `outbox-metric-missing`으로 알 수 있습니다. 스크립트를 합쳤을 때 같은 스크립트를 확인하기 때문입니다. 따로 두면 «데이터 없음» 알람을 하나 더 추가합니다.
- **적용 상태(2026-12-25 확인)**: 알람 두 개를 AWS에 적용했습니다. 실제 이름은 `moderation-pending`(새 신고)과 `moderation-overdue`(12시간 초과)입니다. 대응 방법은 [알람 대응 문서](../alarm-runbook.md)에 있습니다. Discord에 알림이 실제로 오는지는 확인하지 않았습니다.

## 5. 화면

**앱**
- 피드 글과 응원의 «…» 메뉴: 신고하기 / 이 사용자 차단
- 모임 멤버 프로필: 신고하기 / 차단
- 신고 시트: 사유 6개 + 자세한 내용(선택). 제출하면 그 글이 바로 사라지고 «신고했어요. 검토 후 조치할게요»가 나옵니다.
- 마이페이지 «차단한 사용자» 목록과 해제
- 모임 탭에 처음 들어갈 때 동의 화면
- 금칙어 400 문구를 입력칸 아래에 표시
- **구현 메모(2026-12-24)**: 글, 응원, 멤버의 신고·차단 메뉴와 신고 시트, 마이페이지 «차단한 사용자»를 만들었습니다(`components/social/ModerationSheet.tsx`, `app/blocked.tsx`). 커뮤니티 스위치를 끈 빌드에서는 보이지 않습니다.
  - 피드 응답에 신고할 id가 없어(`seq`와 회원 id만 있었음) 글과 응원에 `id`를 추가했습니다.
  - 멤버를 누르면 바로 «그룹장 넘기기»가 나오던 것을 메뉴로 바꿨습니다(이 항목은 그룹장에게만 보임).
  - 앱이 아직 WebSocket을 쓰지 않아 §4의 실시간 거르기는 만들지 않았습니다. WebSocket을 붙일 때 함께 넣습니다.
  - 모임에 처음 들어갈 때의 동의 화면(`components/social/CommunityConsentGate.tsx`)과 정지 안내(`services/api.ts`, 로그아웃하고 이유를 한 번 보여 줌)도 같은 날 만들었습니다.

**admin-web**
- «신고» 메뉴: 대상별 목록(검토를 기다리는 것부터), 미리보기, 삭제, 복구, 작성자 정지
- 회원 상세: 정지와 해제, 받은 신고, 조치 이력
- 상단 배지: 검토를 기다리는 수
- **구현 메모(2026-12-24)**: 회원 상세에 정지, 기간 바꾸기, 해제, 받은 신고 수, 조치 기록을 넣고, 신고 목록에 «작성자 정지»를 넣었습니다(`admin-web/src/components/MemberModeration.tsx`).

## 6. 테스트에서 확인할 것

- 3명째 신고했을 때만 HIDDEN이 되고, 같은 사람이 두 번 신고하면 1명으로 셉니다. 동시에 3건을 신고해도 한 번만 바뀝니다.
- 신고한 사람에게는 1건부터 보이지 않습니다.
- 차단하면 서로 보이지 않고, 해제하면 다시 보입니다. 차단한 상대에게 재촉하면 404입니다.
- 피드 커서: 거른 행이 페이지 끝에 몰려 있어도 다음 페이지가 반복되거나 빠지지 않습니다.
- 정지한 직후의 요청부터 401/403, refresh 불가, 해제하면 정상으로 돌아옵니다.
- 금칙어: 공백이나 특수문자를 넣은 표현 1~2종은 걸리고, 정상 문장 예시는 통과합니다.
- COMMUNITY에 동의하지 않으면 모임 API가 403을 반환합니다.
- 관리자가 조치할 때마다 `moderation_actions`에 행이 생깁니다.

## 7. 범위 밖

- 이미지 자동 분류(유해 사진 탐지)
- 경고 단계와 이의 제기 절차
- 신고한 사람에게 처리 결과 알리기
- 모임 자체 신고(모임장 신고로 대신)

## 8. 작업 순서 (제안)

1. 백엔드: 마이그레이션, 차단, 신고, 피드 필터, 정지, 금칙어, COMMUNITY 동의(PR 2~3개로 나눔: ① 차단+피드 필터 ② 신고+자동 숨김+관리자 API+감사 로그 ③ 정지+금칙어+동의)
2. admin-web 신고 화면과 회원 정지
3. 앱: 메뉴, 신고 시트, 차단 목록, 동의 화면, 실시간 이벤트 차단 필터
4. 약관 조항(사람이 검토)
5. R7 알람(게이지는 ②번 PR, 호스트 스크립트와 terraform은 별도 PR)
