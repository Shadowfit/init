# 고친 버그 50건 분류 — 어느 단계에서 놓쳤나 (2026-12-30, #1466)

## 고른 방법

- 머지된 PR 중 제목이 `fix` 로 시작하는 것을 머지 시각 최신순으로 50개 골랐다(전체 207개, #1614 ~ #1143 구간). 고르거나 뺀 것은 없다. 문서·의존성만 바꾼 PR 을 빼기로 했으나 이 구간에는 없었다.
- **단위는 PR 이다.** 한 PR 이 여러 버그를 고치면 본문의 첫 항목으로 분류했다.
- 유형은 이슈가 든 7개에 «실패·중단»(망 단절·재부팅·복원)과 «기타» 를 더했다.
- 단계는 그 버그를 **가장 일찍** 잡을 수 있던 곳이다. 설계(규칙이 빠짐) / 타입(스키마·타입 대조) / 단위(가짜로 감싼 함수·화면) / 통합(실제 DB·서비스 둘) / 실기기(운영과 같은 환경).
- ⚠️ 유형과 단계는 PR 본문을 읽고 Claude 가 매겼다(사용자 미확정). 코드를 하나씩 다시 열어 확인한 것은 아니다.

## 유형 × 단계

| 유형 | 설계 | 타입 | 단위 | 통합 | 실기기 | 합 |
|---|--:|--:|--:|--:|--:|--:|
| 동시 실행 | · | · | 1 | 7 | · | 8 |
| 시간 | 2 | · | 2 | 2 | · | 6 |
| 권한 | 5 | · | · | · | 1 | 6 |
| 입력 | · | · | 4 | 2 | · | 6 |
| 화면 상태 | · | · | 3 | · | · | 3 |
| 설정 | 2 | · | · | 2 | 3 | 7 |
| 서비스 사이의 약속 | 1 | 1 | · | 3 | 1 | 6 |
| 실패·중단 | 2 | · | 1 | 1 | 1 | 5 |
| 기타 | 1 | 1 | · | 1 | · | 3 |
| **합** | 13 | 2 | 11 | 18 | 6 | 50 |

가장 많은 유형은 **동시 실행 8건**이다. 가장 일찍 잡을 단계로는 통합이 18건으로 가장 많고, 설계가 13건으로 그다음이다.

## 만든 방법 — 잠그는 트랜잭션의 격리 수준 검사

동시 실행 8건 중 6건이 MySQL 트랜잭션·잠금이었고, 그중 여럿은 `REPEATABLE READ` 에서 «기다린 뒤 옛 상태를 읽기»와 «빈 구간 잠금» 이었다.
`backend/src/test/java/com/shadowfit/architecture/LockIsolationTest.java` 는 서비스의 쓰기 트랜잭션이 행을 잠그는 곳에 닿는데
`READ_COMMITTED` 가 아니면 실패한다. 지금 있는 24개 메서드는 목록에 적어 두었고 **새로 생기는 것만** 막는다. DB 없이 몇 초면 돈다.

## 과거 버그를 몇 개 잡나

각 수정이 머지되기 직전의 main 에 지금의 시험과 목록을 넣어 돌렸다(ArchUnit 이 없던 커밋에는 의존성 한 줄을 더했다).

| 직전 커밋 | 목록 밖으로 짚은 것 중 그 버그의 자리 | 잡았나 |
|---|---|---|
| #1242 | `ExerciseAnalysisService.startAnalysis` | 잡음 |
| #1322 | `GroupFeedService.uncheer` | 잡음 |
| #1352 | `MemberService.deleteAccount`·`eraseResurrected`, `GroupInvitationService.accept` | 잡음 |
| #1265 | 없음(잠금 순서) | 못 잡음 |
| #1299 | 없음(잠금 없이 덮어씀) | 못 잡음 |

**동시 실행 8건 중 3건, 전체 50건 중 3건을 잡는다.** #1262·#1271·#1241 은 돌려 보지 않았다. 잠금이 빠진 곳(#1262), 앱(#1271), 셸(#1241)이라 이 검사가 볼 수 없다.
(`OutboxEventStore` 세 메서드도 옛 커밋에서 짚였는데, 패키지를 옮기기 전 이름이라 뺐다.)

한계:

- 목록의 24개가 안전하다고 하나씩 확인한 것은 아니다.
- 3건은 검사를 만들 때 본 버그다. 앞으로의 버그를 얼마나 잡는지는 이 숫자로 알 수 없다.
- `TransactionTemplate` 으로 여는 트랜잭션은 보지 못한다.

## 50건

| PR | 유형 | 단계 | 무엇이 |
|---|---|---|---|
| [#1614](https://github.com/Shadowfit/init/pull/1614) | 권한 | 설계 | 정지 회원이 계정을 지울 길이 없음 |
| [#1622](https://github.com/Shadowfit/init/pull/1622) | 화면 상태 | 단위 | 조회 실패를 «없음» 으로 보임(첫 버그) |
| [#1618](https://github.com/Shadowfit/init/pull/1618) | 서비스 사이의 약속 | 타입 | 지운 표를 시드가 계속 씀 |
| [#1603](https://github.com/Shadowfit/init/pull/1603) | 기타 | 설계 | 문구·용어 불일치(결함이라기보다 개선) |
| [#1587](https://github.com/Shadowfit/init/pull/1587) | 화면 상태 | 단위 | 받기 전에 0일·0% |
| [#1579](https://github.com/Shadowfit/init/pull/1579) | 서비스 사이의 약속 | 통합 | 모르는 이벤트 종류에 목록이 예외 |
| [#1580](https://github.com/Shadowfit/init/pull/1580) | 입력 | 단위 | 싱크로율이 없는 주를 비교 |
| [#1574](https://github.com/Shadowfit/init/pull/1574) | 화면 상태 | 단위 | 달력이 영어(첫 항목) |
| [#1570](https://github.com/Shadowfit/init/pull/1570) | 설정 | 통합 | 화면 주소에 캐시 헤더가 없음 |
| [#1369](https://github.com/Shadowfit/init/pull/1369) | 기타 | 통합 | N+1 조회 |
| [#1352](https://github.com/Shadowfit/init/pull/1352) | 동시 실행 | 통합 | 잠금을 기다린 뒤 옛 상태를 읽음 |
| [#1334](https://github.com/Shadowfit/init/pull/1334) | 시간 | 통합 | 같은 초의 정상 기록까지 잃는 복구(첫 항목) |
| [#1343](https://github.com/Shadowfit/init/pull/1343) | 권한 | 설계 | 관리자 경로를 애너테이션으로만 막음(예방) |
| [#1346](https://github.com/Shadowfit/init/pull/1346) | 설정 | 설계 | destroy 가 데이터 볼륨을 지움(예방) |
| [#1337](https://github.com/Shadowfit/init/pull/1337) | 실패·중단 | 실기기 | 부팅 직후 놓친 작업이 실패 |
| [#1333](https://github.com/Shadowfit/init/pull/1333) | 시간 | 설계 | 신고를 지금 기준으로 판정 |
| [#1328](https://github.com/Shadowfit/init/pull/1328) | 서비스 사이의 약속 | 통합 | null 을 화면과 서버가 다르게 읽음 |
| [#1327](https://github.com/Shadowfit/init/pull/1327) | 시간 | 설계 | 기록이 바뀌어도 저장한 총평이 그대로 |
| [#1326](https://github.com/Shadowfit/init/pull/1326) | 실패·중단 | 설계 | 복원으로 되살아난 탈퇴자를 못 지움 |
| [#1317](https://github.com/Shadowfit/init/pull/1317) | 설정 | 실기기 | 앞단 버전·본문 상한(점검에서 발견) |
| [#1324](https://github.com/Shadowfit/init/pull/1324) | 설정 | 실기기 | 디스크가 없으면 빈 DB 로 뜸 |
| [#1322](https://github.com/Shadowfit/init/pull/1322) | 동시 실행 | 통합 | 첫 신고와 지우기가 겹침 |
| [#1300](https://github.com/Shadowfit/init/pull/1300) | 권한 | 설계 | 지우고 다시 쓰면 신고를 벗어남 |
| [#1313](https://github.com/Shadowfit/init/pull/1313) | 입력 | 단위 | 30분 운동이 6,000장에서 끊김 |
| [#1299](https://github.com/Shadowfit/init/pull/1299) | 동시 실행 | 통합 | 다른 칸의 동시 수정이 서로를 되돌림 |
| [#1292](https://github.com/Shadowfit/init/pull/1292) | 권한 | 설계 | 지우고 다시 쓰면 숨김을 벗어남 |
| [#1273](https://github.com/Shadowfit/init/pull/1273) | 입력 | 통합 | 악센트만 다른 이메일이 같게 취급됨(첫 항목) |
| [#1274](https://github.com/Shadowfit/init/pull/1274) | 입력 | 단위 | 측정 안 된 세션을 운동으로 셈 |
| [#1272](https://github.com/Shadowfit/init/pull/1272) | 시간 | 통합 | KST 를 UTC 로 읽음(첫 항목) |
| [#1271](https://github.com/Shadowfit/init/pull/1271) | 동시 실행 | 단위 | 늦은 «이미 진행 중» 응답이 세션 번호를 지움 |
| [#1270](https://github.com/Shadowfit/init/pull/1270) | 시간 | 단위 | 이어한 뒤 촬영 시각이 뒤로 감 |
| [#1265](https://github.com/Shadowfit/init/pull/1265) | 동시 실행 | 통합 | 잠금 순서가 엇갈려 교착 |
| [#1262](https://github.com/Shadowfit/init/pull/1262) | 동시 실행 | 통합 | 초대 코드 재발급과 글 등록이 겹침(첫 항목) |
| [#1260](https://github.com/Shadowfit/init/pull/1260) | 시간 | 단위 | 대기 기한 570초 초과(첫 항목) |
| [#1257](https://github.com/Shadowfit/init/pull/1257) | 실패·중단 | 통합 | 백엔드가 끊기면 회차를 버림 |
| [#1254](https://github.com/Shadowfit/init/pull/1254) | 실패·중단 | 단위 | 종료 요청 때 망이 끊기면 되돌아감 |
| [#1241](https://github.com/Shadowfit/init/pull/1241) | 동시 실행 | 통합 | 워커가 함께 죽으면 하나를 놓침 |
| [#1248](https://github.com/Shadowfit/init/pull/1248) | 입력 | 단위 | 숫자 날짜가 500 |
| [#1251](https://github.com/Shadowfit/init/pull/1251) | 입력 | 통합 | 깨진 파라미터가 500(첫 항목) |
| [#1242](https://github.com/Shadowfit/init/pull/1242) | 동시 실행 | 통합 | 빈 구간 잠금으로 교착 |
| [#1230](https://github.com/Shadowfit/init/pull/1230) | 설정 | 통합 | 만든 OS 에 따라 zip 해시가 다름 |
| [#1228](https://github.com/Shadowfit/init/pull/1228) | 권한 | 실기기 | 점검 역할이 필요한 값을 못 읽음 |
| [#1186](https://github.com/Shadowfit/init/pull/1186) | 기타 | 타입 | 고친 버전이 없는 의존성 취약점 |
| [#1175](https://github.com/Shadowfit/init/pull/1175) | 실패·중단 | 설계 | 롤백 사이의 보존본이 빠짐 |
| [#1170](https://github.com/Shadowfit/init/pull/1170) | 서비스 사이의 약속 | 실기기 | 갓 만든 댓글이 조회되지 않음 |
| [#1154](https://github.com/Shadowfit/init/pull/1154) | 서비스 사이의 약속 | 설계 | 몸무게 칸의 뜻이 앱과 서버에서 다름 |
| [#1166](https://github.com/Shadowfit/init/pull/1166) | 설정 | 실기기 | 공개 저장소 정책으로 워크플로가 시작 못 함 |
| [#1160](https://github.com/Shadowfit/init/pull/1160) | 설정 | 설계 | DB 소켓 시간 제한 없음 |
| [#1156](https://github.com/Shadowfit/init/pull/1156) | 서비스 사이의 약속 | 통합 | MySQL 8.4 에서 없어진 명령 |
| [#1143](https://github.com/Shadowfit/init/pull/1143) | 권한 | 설계 | 사진의 촬영 위치가 남음 |
