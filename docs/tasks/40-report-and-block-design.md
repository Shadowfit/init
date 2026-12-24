# 40. 신고·차단·필터 설계 — 스토어 심사(Apple 1.2 / Google Play UGC)

작성: 2026-12-03. 결정은 같은 날 사용자와 함께 했다(아래 §1). **구현했다** — 부분별 상태는 아래 «구현 메모» 를 본다. 남은 것은 약관 조항의 법률 검토, 실시간(WebSocket) 이벤트 거르기, 실제 서버·기기 확인이다.

## 0. 왜

모임 피드에 사용자가 만드는 콘텐츠가 있다 — 공유 글의 **사진·캡션(200자)**, **응원 한마디**, **모임 이름·설명**, **닉네임·프로필 사진**.
Apple App Review Guideline 1.2(User-Generated Content)는 이런 앱에 네 가지를 요구한다.

1. 부적절한 콘텐츠를 거르는 수단(필터)
2. 콘텐츠를 신고하는 수단과, 신고에 대한 신속한 대응
3. 악용 사용자를 차단하는 수단
4. 연락처 공개 + 약관에서 불쾌한 콘텐츠·악용 사용자에 대한 무관용 고지

Google Play 사용자 생성 콘텐츠 정책도 신고·차단·약관 고지를 요구한다.
현재 코드에는 신고·차단·정지·필터가 **하나도 없다**(2026-12-03 grep). 관리자의 글 삭제(`DELETE /admin/feed-posts/{id}`)와 모임 삭제만 있다.

## 1. 결정 (2026-12-03)

| # | 질문 | 결정 |
|---|---|---|
| R1 | 신고 대상 | **공유 글(사진·캡션), 응원 한마디, 사용자(닉네임·프로필)**. 모임 이름·설명은 «사용자 신고» 의 사유로 대신한다(모임장 신고) |
| R2 | 신고 즉시 효과 | **신고한 사람에게는 즉시 숨김. 서로 다른 3명이 신고하면 모두에게 숨기고 관리자 검토 대기.** 관리자가 복구 또는 삭제 |
| R3 | 차단 효과 | **양방향으로 안 보임, 모임 멤버십은 유지.** 서로의 글·응원·사진이 피드에서 안 보이고, 재촉하기·응원 알림을 서로 못 보낸다 |
| R4 | 관리자 제재 | **콘텐츠 삭제 + 기간 정지(7일·30일·영구).** 정지 중에는 로그인·토큰 갱신·API 가 막히고 그 사람의 글은 숨겨진다. 모든 조치는 감사 로그에 남는다 |
| R5 | 필터 | **저장할 때 금칙어에 걸리면 거절(400).** 대상: 캡션·응원·닉네임·모임 이름·설명 |
| R6 | 약관 | **동의 항목 `COMMUNITY` 추가.** 모임 기능에 처음 들어갈 때 한 번 받는다(기존 회원도 같은 시점) |
| R7 | 자동 숨김 시 관리자 통보 | **기존 알람 웹훅**(outbox FAILED 와 같은 경로: 호스트 스크립트 → CloudWatch → SNS → Lambda → 웹훅). 상세 §4 «R7 알람». 관리자 화면 배지도 같이 둔다 |

## 2. 데이터 (마이그레이션 V41~)

V38~V40 은 이미 main 에 있다. 아래 번호는 제안이다 — 구현 때 그 시점의 다음 번호를 쓴다.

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

`member_consents.consent_type` 은 VARCHAR 라 `COMMUNITY` 추가에 마이그레이션이 필요 없다(`ConsentType` enum 만).

## 3. API

### 앱
| 메서드 | 경로 | 내용 |
|---|---|---|
| POST | `/reports` | `{targetType, targetId, reason, detail?}`. 중복은 200 멱등(이미 신고함). 자기 자신·자기 글 신고는 400. 대상이 내가 볼 수 없는 것(다른 모임)이면 404 |
| POST | `/blocks/{memberId}` | 차단(멱등). 자기 자신 400 |
| DELETE | `/blocks/{memberId}` | 해제(멱등) |
| GET | `/blocks` | 내 차단 목록(마이페이지 «차단한 사용자») |

### 관리자 (`/admin`, ADMIN 권한)
| 메서드 | 경로 | 내용 |
|---|---|---|
| GET | `/admin/reports?status=OPEN&targetType=` | 대상별로 묶은 목록: 대상 미리보기(캡션·사진 썸네일·응원 문구·닉네임), 신고 수, 사유 분포, 숨김 여부 |
| POST | `/admin/reports/targets/{type}/{id}/remove` | 콘텐츠 삭제(REMOVED) + 그 대상의 OPEN 신고를 ACTIONED |
| POST | `/admin/reports/targets/{type}/{id}/restore` | 숨김 해제 + 신고를 DISMISSED |
| POST | `/admin/members/{id}/suspend` | `{days: 7|30|null(영구), reason}` |
| POST | `/admin/members/{id}/unsuspend` | |
| GET | `/admin/moderation-actions?targetType=&targetId=` | 감사 로그 |

## 4. 동작 규칙

**R2 누적 숨김** — 신고 저장과 같은 트랜잭션에서 `COUNT(DISTINCT reporter_id) WHERE target AND status=OPEN` 을 보고 3 이상이면 `moderation_status=HIDDEN`. 동시 신고 경합은 UNIQUE 키 + 조건부 UPDATE(`WHERE moderation_status IS NULL`)로 한 번만 넘어간다. 숫자 3 은 설정값(`moderation.auto-hide-threshold`). MEMBER 신고는 자동 숨김을 걸지 않는다 — 사람을 자동으로 지우면 악용(집단 허위 신고)에 너무 약하다. 관리자 검토만.

**피드에서 빼는 것** (`GroupFeedService.feed`, 응원 목록, 사진 URL):
- `moderation_status` 가 HIDDEN·REMOVED 인 글·응원
- 내가 신고한 글·응원(OPEN 이든 아니든)
- 차단 관계(어느 방향이든)인 사람의 글·응원
- 정지 중인 사람의 글·응원

페이지는 `seq` 커서라 걸러도 깨지지 않는다 — 한 페이지가 덜 차서 올 수 있고, 다음 커서는 «마지막으로 **본** seq» 로 준다(마지막으로 **돌려준** seq 가 아니다. 그러면 걸린 행 위에서 같은 페이지를 반복한다).

**WebSocket 실시간 이벤트** — `GroupSocketRegistry.broadcast` 는 그룹 단위 fan-out 이라 받는 사람별로 거를 수 없다. 서버가 수신자별로 거르려면 구조가 바뀐다. **제안: 앱이 거른다** — 차단 목록을 앱이 들고 있고(`GET /blocks`), 실시간으로 받은 글의 `senderId` 가 차단 목록에 있으면 안 그린다. 새로고침(REST)은 서버가 거르므로 최종 상태는 맞다. HIDDEN 전환은 실시간으로 빼지 않는다(다음 조회부터 사라진다).

**PR ① 구현 메모(2026-12-03)** — 피드·백필은 **JPQL `NOT IN`** 으로 DB 에서 거른다(`GroupEventRepository.findVisibleFeed/findVisibleAfter`). 그래서 위의 «페이지가 덜 차서 올 수 있다» 는 차단에는 해당하지 않는다 — 꽉 찬 페이지가 오고 기존 커서 규칙이 그대로 맞다. 신고·숨김(PR ②)도 같은 방식으로 붙인다. 빈 목록의 `NOT IN ()` 을 피하려고 쓸 수 없는 id(-1)를 넣는다(`MemberBlockService.forNotIn`).

**PR ② 구현 메모(2026-12-04)** — 마이그레이션은 V42(`content_reports`·`moderation_actions`·`moderation_status` 두 컬럼). `content_reports.target_owner_id` 는 FK CASCADE(피신고자가 탈퇴하면 신고도 지운다). 자동 숨김은 `UPDATE … WHERE moderation_status IS NULL` 조건부라 동시 신고에도 한 번만 전환·한 번만 집계된다. 관리자 «삭제» 는 행을 지우지 않고 REMOVED 로 둔다 — **사진 파일은 남고 `/feed-photos/{name}` 으로 여전히 열린다**(이름을 아는 사람만). 파일까지 지우려면 기존 `DELETE /admin/feed-posts/{id}` 를 쓴다. 알람 지표 두 개(`shadowfit.moderation.pending`·`oldest_pending_minutes`)는 이 PR 에, 호스트 스크립트·terraform 은 따로.

**R3 차단의 다른 효과**
- 재촉하기·응원 보내기(`NotificationService.nudge/cheer`): 차단 관계면 404(«없는 사람» 과 같은 응답) — 403 을 주면 상대가 차단 사실을 알아챈다
- 친구 현황(`/friends`): 차단 관계인 사람을 뺀다
- 알림함·안 읽은 수: 차단 관계인 사람이 보낸 알림을 뺀다(차단 전에 받은 것도, 해제하면 돌아온다). 배지 숫자와 목록이 같은 규칙이어야 «안 읽은 1» 이 안 남는다
- 막힌 사람의 글에 반응·응원: 404(`G009`, «없는 글» 과 같게)
- 모임 멤버 목록: 그대로 보인다(멤버십 유지). 닉네임 옆 «차단함» 표시는 앱에서

**R4 정지**
- `CustomUserDetails.isAccountNonLocked()` 가 `suspended_until > now` 면 false — `JwtAuthFilter` 가 매 요청 회원을 읽으므로(`loadUserByUsername`, 캐시 없음) **즉시** 막힌다. 30분 access 잔여 수명 문제가 없다
- 정지 시 refresh 토큰을 지운다(재로그인 강제), 로그인은 «정지된 계정입니다(~까지)» 전용 코드로 거절
- 정지 중 그 사람의 글은 피드에서 빠진다(위). 해제하면 돌아온다 — 지우지 않는다
- 관리자 자신·다른 ADMIN 정지는 거절
- **구현 메모(2026-12-24)** — 마이그레이션 V46(`users.suspended_until`). 아래 넷은 위 설계와 다르거나 새로 정한 것이다. **Claude 선택(사용자 미확정)**
  - 판정은 `isAccountNonLocked()` 가 아니라 `Member.isSuspendedAt(now)` 다 — 그 메서드에는 «지금» 을 줄 `Clock` 이 없다. `JwtAuthFilter`·로그인·재발급·WebSocket 핸드셰이크 네 곳이 부른다. 응답은 모두 403 `A009` 이고 문구에 풀리는 날이 붙는다. 401 이 아닌 이유는 앱이 401 에 재발급을 시도하기 때문이다
  - 요청 본문은 `days` 대신 `period: DAYS_7 | DAYS_30 | PERMANENT`(필수). `days` 를 빠뜨린 요청이 «영구» 로 처리되는 것을 막는다
  - 만료는 시각 비교로 판정한다 — 푸는 스케줄러가 없다. 만료된 정지를 «해제» 하면 아무 일도 없고 기록도 안 남는다
  - 글·응원 가리기는 차단과 같은 자리(`MemberBlockService.hiddenMemberIds`)에서 한다. 그래서 피드·응원·백필과 함께 친구 현황·알림함에서도 빠진다. 모임 멤버 목록에는 그대로 있다
  - 정지하면 refresh·푸시 토큰을 지우고 열려 있는 WebSocket 을 끊는다. 그 회원에 대한 `MEMBER` 신고만 «조치함» 으로 닫고, 글·응원 신고는 따로 판단하게 남긴다
  - ⚠️ 정지된 회원은 앱에서 탈퇴할 수 없다(API 가 전부 막힌다). 메일로 요청하면 관리자가 삭제한다 — 약관 제7조에 적을지 법률 검토 때 정한다

**R5 금칙어**
- `ProfanityFilter` 하나, 목록은 `src/main/resources/moderation/banned-words.txt`(줄 단위). 정규화: 공백·특수문자 제거, 소문자, 자모 분리형 일부 결합. 부분 일치
- 걸리면 400 `M001 «사용할 수 없는 표현이 있어요»` — 어느 단어인지는 응답에 싣지 않는다(목록 유출 방지)
- 대상: 공유 캡션, 응원, 닉네임(가입·변경), 모임 이름·설명(생성·변경)
- 한계를 문서에 적는다: 우회 표현을 다 못 막는다. 필터는 1차 장치이고 신고가 2차다
- 사진은 필터하지 않는다(이미지 분류는 범위 밖). 신고로만 다룬다
- **구현 메모(✅)**
  - 거는 곳 5곳: 가입 닉네임(`MemberService.signup`, 중복 검사보다 먼저), 모임 생성 이름·설명(`GroupService.createGroup`), 공유 캡션(`GroupShareService.share`, 사진 저장보다 먼저), 피드 응원(`GroupFeedService.cheer`), 친구 응원(`NotificationService.cheer` — 받는 사람 알림·푸시에 실리므로 넣었다). 닉네임 변경·모임 이름 변경 API 는 아직 없다 — 생기면 같은 `check` 를 부른다
  - **공백은 통째로 지우지 않는다.** 지우면 «다시 발목이» 가 «시발» 에 걸린다. 한 글자짜리 낱말이 이어진 것만 붙인다(«씨 발», «ㅅ ㅂ», «f u c k»)
  - 평범한 문장에 흔한 조각(보지·자지·새끼·걸레·개년·꺼져·뒤져라)은 목록에서 뺐다. «시발점» 처럼 조각을 품은 낱말은 `allowed-words.txt` 에서 먼저 지운다
  - 목록 파일이 없으면 기동이 실패한다 — 조용히 «아무것도 안 걸러짐» 으로 뜨지 않게

**R6 커뮤니티 동의**
- `ConsentType.COMMUNITY(false)` — 가입 필수 아님. 모임 탭에 처음 들어갈 때 동의 화면, 거절하면 모임 기능만 못 쓴다
- 서버도 막는다: 모임 생성·가입·공유·응원 API 가 COMMUNITY 동의 없으면 403 `U010`(처음 적은 `CS00x` 대신 기존 동의 코드 U005~U007 에 이었다). 앱만 막으면 구버전 앱이 우회한다
- 약관 본문(`docs/legal/`)에 «불쾌한 콘텐츠·악용 사용자 무관용, 신고 시 24시간 내 검토» 조항 추가 — **법률 검토 항목**
- **구현 메모(2026-12-24)** — 막는 곳은 모임 생성(`GroupService.createGroup`), 가입(`GroupService.admit` — 코드·초대 수락 공통), 공유, 글 응원, 친구 응원이다. 조회·나가기·재촉·반응은 막지 않는다
  - 다른 동의와 같이 `consent.enforce` 가 켜졌을 때만 막는다. 기본은 꺼짐이다
  - 앱은 `CommunityRoute` 안의 `CommunityConsentGate` 가 받는다 — 모임 탭뿐 아니라 모임 화면·알림함·딥링크로 들어와도 같은 문을 지난다. 서버의 현재 버전으로 기록하므로 `consent.version.community` 를 올리면 다시 받는다
  - 이용 규칙 문구는 **Claude 선택(사용자 미확정)** 이다. 특히 «신고는 24시간 안에 검토» 는 운영자가 지켜야 하는 약속이다

**R7 알람** — outbox FAILED 알람(#915)을 그대로 따른다.
- 백엔드 게이지 둘:
  - `shadowfit.moderation.pending` — 검토 대기 대상 수(HIDDEN 콘텐츠 + OPEN 인 MEMBER 신고 대상)
  - `shadowfit.moderation.oldest_pending_minutes` — 가장 오래 기다린 대기 건의 경과 분(없으면 0)
- 호스트 스크립트(`infra/host/alarm/publish-outbox-failed.sh` 를 «백엔드 지표 올리기» 로 넓히거나 옆에 하나 더): 같은 1분 타이머로 `ModerationPending`·`ModerationPendingNew`·`ModerationOldestPendingMinutes` 를 올린다
- 알람 둘(`infra/terraform/alarm.tf`, 같은 SNS 토픽):
  - `moderation-pending-new` — `ModerationPendingNew > 0`(5분). **수준값이 아니라 증가분에 건다** — 이유는 OutboxFailed 와 같다: 대기가 1건 남은 채 ALARM 이면 두 번째 건은 상태 전환이 없어 알리지 못한다
  - `moderation-pending-stale` — `ModerationOldestPendingMinutes > 720`(12시간). 24시간 대응 약속을 놓치기 전에 한 번 더 울린다
- 웹훅 메시지에 관리자 화면 «신고» 링크를 싣는다(Lambda 포워더가 알람 이름으로 링크를 고른다)
- 지표가 안 올라오는 상태는 기존 `outbox-metric-missing` 이 같은 스크립트를 보므로 함께 잡힌다(스크립트를 합칠 경우). 따로 두면 «데이터 없음» 알람을 하나 더 단다
- ⚠️ 알람 경로 자체가 아직 **AWS 미적용**(문서 38 C4). 적용 전까지는 배지만 동작한다

## 5. 화면

**앱**
- 피드 글·응원의 «…» 메뉴: 신고하기 / 이 사용자 차단
- 모임 멤버 프로필: 신고하기 / 차단
- 신고 시트: 사유 6개 + 상세(선택). 제출하면 바로 그 글이 사라지고 «신고했어요. 검토 후 조치할게요»
- 마이페이지 «차단한 사용자» 목록·해제
- 모임 탭 첫 진입 동의 화면
- 금칙어 400 을 입력칸 아래 문구로
- **구현 메모(2026-12-24)** — 글·응원·멤버의 신고·차단 메뉴, 신고 시트, 마이페이지 «차단한 사용자» 를 만들었다(`components/social/ModerationSheet.tsx`, `app/blocked.tsx`). 커뮤니티 스위치가 꺼진 빌드에서는 보이지 않는다
  - 피드 응답에 신고할 id 가 없어서(`seq`·회원 id 만 있었다) 글과 응원에 `id` 를 더했다
  - 멤버를 누르면 바로 «그룹장 넘기기» 가 뜨던 것을 메뉴로 바꿨다(그룹장에게만 그 항목이 보인다)
  - 앱이 아직 WebSocket 을 쓰지 않아 §4 의 실시간 거르기는 만들지 않았다. 붙일 때 같이 넣는다
  - 모임 첫 진입 동의 화면(`components/social/CommunityConsentGate.tsx`)과 정지 안내(`services/api.ts` — 로그아웃하고 이유를 한 번 보여 준다)도 같은 날 만들었다

**admin-web**
- «신고» 메뉴: 대상별 목록(검토 대기 먼저), 미리보기, 삭제·복구·작성자 정지
- 회원 상세: 정지·해제, 받은 신고, 조치 이력
- 상단 배지: 검토 대기 수
- **구현 메모(2026-12-24)** — 회원 상세에 정지·기간 바꾸기·해제, 받은 신고 수, 조치 기록을 넣고 신고 목록에 «작성자 정지» 를 넣었다(`admin-web/src/components/MemberModeration.tsx`)

## 6. 테스트에서 지킬 것

- 3명째 신고에서만 HIDDEN, 같은 사람 두 번은 1명. 동시 3건이 한 번만 전환
- 신고자에게는 1건부터 안 보인다
- 차단은 양방향, 해제하면 돌아온다. 차단 상대에게 재촉하기 404
- 피드 커서: 걸린 행이 페이지 끝에 몰려도 다음 페이지가 반복·누락되지 않는다
- 정지 직후 다음 요청부터 401/403, refresh 불가, 해제 후 정상
- 금칙어: 공백·특수문자 끼운 우회 1~2종이 걸린다, 정상 문장 오탐 샘플이 통과한다
- COMMUNITY 동의 없이 모임 API 403
- 관리자 조치마다 `moderation_actions` 행

## 7. 범위 밖

- 이미지 자동 분류(유해 사진 탐지)
- 경고 단계·이의 제기 절차
- 신고자에게 처리 결과 알림
- 모임 자체 신고(모임장 신고로 대신)

## 8. 작업 순서 (제안)

1. 백엔드: 마이그레이션·차단·신고·피드 필터·정지·금칙어·COMMUNITY 동의 (PR 2~3개로 나눔: ① 차단+피드 필터 ② 신고+자동 숨김+관리자 API+감사 로그 ③ 정지+금칙어+동의)
2. admin-web 신고 화면·회원 정지
3. 앱: 메뉴·신고 시트·차단 목록·동의 화면·실시간 이벤트 차단 필터
4. 약관 조항(사람 검토)
5. R7 알람(게이지는 ②번 PR 에, 호스트 스크립트·terraform 은 별도 PR)
