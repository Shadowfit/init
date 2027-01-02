# 세션 생명주기(상태 관리) 설계 체크리스트

> **2027-01-02 사용자 결정:** **취소 기능은 만들지 않습니다**(기록 삭제로 충분). `CANCELLED` 값은 그대로 둡니다(D-19). ([55번 문서](../tasks/55-open-items-2027-01-01.md))

작성: 2026-07-15
대상: 백엔드(Spring) 포트폴리오. 아키텍처를 ① AI 좌표 송수신·gRPC, ② 보고서 조회·DB, ③ 세션 생명주기로 나눴을 때 **③번**의 설계를 점검했습니다. 포트폴리오에서 가장 앞에 내세우는 주제입니다(`portfolio-narrative.md` §1).
관련 문서: [`../portfolio/portfolio-narrative.md`](../portfolio/portfolio-narrative.md) §1(세션 정합성을 앞세운 구성), [`../portfolio/realmysql-experiments.md`](../portfolio/realmysql-experiments.md) §③(lost-update 실험), [`../portfolio/interview-qa-kandl.md`](../portfolio/interview-qa-kandl.md) §1(Q&A 카드), [`./report-read-path.md`](./report-read-path.md)·[`./grpc-integration-checklist.md`](./grpc-integration-checklist.md)(나머지 두 주제, 같은 형식)

> ✅=코드로 확인, 🔶=일부 적용/의도한 결정, ⬜=시작 전/새로 찾은 빠진 부분.

---

## 0. 점검 순서와 이유

나머지 두 문서(report-read-path.md의 8단계, grpc-integration-checklist.md의 7단계)와 같은 방식입니다. **뒤 단계는 앞 단계의 답이 있어야 판단할 수 있습니다.** 앞쪽은 코드만 읽으면 바로 답할 수 있는 질문이고, 뒤쪽은 가정과 판단이 필요해 시간이 더 드는 질문입니다.

| # | 단계 | 이 순서에 둔 이유 |
|---|---|---|
| ① | 상태 모델 파악 | 어떤 상태가 있고 어떻게 바뀔 수 있는지부터 확인. 코드로 알 수 있음 |
| ② | 전이 트리거 파악 | 누가 언제 상태를 바꾸는지 확인. 코드로 알 수 있음 |
| ③ | 동시 충돌 지점 찾기 | ①②를 함께 보면 여러 트리거가 같은 세션을 동시에 바꿀 수 있는 곳이 드러남. 여기까지는 사실 확인 |
| ④ | 규모/빈도 추정 | 이 충돌이 얼마나 자주 생기는지 추정. 여기서부터 가정이 필요(DAU 기준) |
| ⑤ | 동시성 제어 방식 선택 | ④(빈도)를 모르면 낙관락과 비관락 중 고를 근거가 없음 |
| ⑥ | 충돌하면 누구를 우선할지 | ⑤(락 방식)를 정해야 논의할 수 있음 |
| ⑦ | 멱등성(같은 신호를 다시 받을 때) | 같은 신호가 두 번 와도 안전한지 확인. ⑥은 경합, ⑦은 중복이라 따로 봄 |
| ⑧ | 끝나지 않는 세션 방지 | 위의 상태 변경이 하나도 일어나지 않아 계속 진행 중으로 남는 경우의 처리 |
| ⑨ | 함께 바뀌는 데이터의 원자성 | 상태와 함께 바뀌는 다른 데이터가 같은 트랜잭션에서 처리되는지 확인 |
| ⑩ | 외부 통지 시점(afterCommit) | 커밋이 끝난 뒤에만 외부에 알림. 롤백됐는데 알림이 나가는 것을 막음 |

**나머지 두 문서와 다른 점**: 리포트(②)는 읽기만 해서 상태가 바뀌지 않고, gRPC(①)는 통신 프로토콜을 다뤄 세션 상태를 보지 않습니다. 그래서 ①~③(상태·전이·충돌)과 ⑨⑩(함께 바뀌는 데이터·통지 시점)은 이 문서에만 있습니다.

---

## 1. 체크리스트 (코드 대조 완료, 2026-07-15)

| # | 항목 | 이 프로젝트 현황 | 상태 |
|---|---|---|---|
| ① | 상태 모델 | `Status`: `IN_PROGRESS`/`COMPLETED`/`CANCELED`/`FAILED`. **`CANCELED`는 enum에만 정의돼 있고 실제 전이 트리거가 코드 어디에도 없음**. 쓰이지 않는 상태 | 🔶 빠진 부분 발견 |
| ② | 전이 트리거 | `endSession`(사용자, endTime만 기록) / `completeSession→applyComplete`(AI 콜백, COMPLETED) / `markAsFailedIfStillInProgress`(스케줄러, FAILED) | ✅ 3개 확인, `CANCELED` 트리거 없음(①과 같은 문제) |
| ③ | 동시 충돌 지점 | 스케줄러(→FAILED)와 AI 콜백(→COMPLETED)이 같은 `Session` row를 동시에 갱신 가능 | ✅ 확인 완료 |
| ④ | 규모/빈도 추정 | DAU 1,000 가정 → 충돌이 적고 대부분 서로 다른 세션을 바꾼다고 판단(`realmysql-experiments.md` §③) | ✅ 가정 명시 |
| ⑤ | 동시성 제어 방식 | 비관락(항상 블로킹 비용이 듦) 대신 낙관락(`Session.java:66 @Version`) 채택 — naive RMW/원자UPDATE/FOR UPDATE/CAS를 비교 실험하고 결정 | ✅ 측정 완료 |
| ⑥ | 충돌하면 누구를 우선할지 | 낙관락 충돌(`ObjectOptimisticLockingFailureException`) 시 **AI 콜백 결과 우선**, 스케줄러는 포기하고 콜백은 최대 3회 재시도(`SessionService.completeSession`) | ✅ 구현 완료 |
| ⑦ | 멱등성 | `applyComplete`: `status==COMPLETED`면 즉시 return(first-write-wins). 중복 콜백 안전 | ✅ 구현 완료 |
| ⑧ | 끝나지 않는 세션 방지 | `SessionTimeoutScheduler`가 1분마다 `IN_PROGRESS` 세션을 조회해 기대시간+버퍼를 넘기면 `FAILED` 전환 | ✅ 구현 완료 |
| ⑨ | 함께 바뀌는 데이터의 원자성 | `DailyLog` 누적(`accumulateStats`)은 세션 완료와 같은 트랜잭션(`applyComplete`)에서 처리(2026-07-15 연결). `reports` precompute는 **시작 전**(`report-read-path.md` §9) | 🔶 절반만 완료 |
| ⑩ | 외부 통지 시점 | `endSession`에서 `TransactionSynchronization.afterCommit`으로 AI에 `stopAnalysis` 통보 — DB 커밋 확정 후에만 외부 호출 | ✅ 구현 완료 |

---

## 상태 이동 표 (2026-12-30 코드와 대조)

상태를 바꾸는 코드는 `Session.complete`와 `Session.fail` 둘뿐입니다. 표를 바꾸면 `SessionTransitionTest`의 `EveryStatus`도 함께 바꿉니다.

| 지금 상태 | 완료(`complete`) | 걷어내기(`fail`) | 삭제 |
|---|---|---|---|
| `IN_PROGRESS` | → `COMPLETED` | → `FAILED` | 거절 |
| `FAILED` | → `COMPLETED` (늦게 온 AI 결과가 우선) | 그대로 | 됨 |
| `COMPLETED` | 그대로 (첫 기록 유지) | 그대로 | 됨 |
| `CANCELLED` | → `COMPLETED` (이 상태로 저장하는 코드가 없어 실제로는 안 일어남) | 그대로 | 됨 |

| 누가 부르나 | 무엇을 하나 |
|---|---|
| 앱의 종료 요청 | 종료 시각만 적음. 상태는 `IN_PROGRESS` 그대로 |
| AI 완료 콜백 | 완료 |
| 시간 초과 스케줄러 | 저장된 회차가 있으면 완료, 없으면 걷어내기 |
| AI에 세션이 없다는 응답, 종료 요청을 끝내 못 보냄 | 위와 같음 |
| AI에 시작을 못 보냄(서킷 열림, gRPC 오류) | 걷어내기 |

**항상 참이어야 하는 것** (`SessionSequenceInvariantTest`가 요청을 무작위 순서로 섞어 확인): 끝난 세션은 다시 진행되지 않고, 완료된 기록은 바뀌지 않고, 완료 알림은 한 번이고, 일지는 세션과 맞습니다. PR에서는 100개, 매일 5,000개(`session-sequences-daily.yml`)를 돌립니다. H2에서 한 줄로 돌리므로 **동시에 온 요청은 보지 않습니다.**

---

## 2. 빠진 부분 정리

- **`Status.CANCELLED`는 쓰이지 않습니다**: 지금 API에는 사용자가 운동 중 "취소"할 방법이 없습니다(중단하면 `endSession`이 완료로 처리합니다). 취소 기능을 만들지, enum에서 뺄지는 **결정이 필요**하며 지금은 기록만 합니다.
  - 2026-08-06: 상수 이름이 `CANCELED`(L 하나)라 스키마 ENUM `'CANCELLED'`와 달랐던 것을 고쳤습니다([#106](https://github.com/Shadowfit/init/issues/106)). 철자만 맞췄습니다. **여전히 쓰이지 않는 상태**이고 남길지도 정하지 않았습니다.
- **상태 변경 이력(감사 로그)이 없습니다**: 현재 상태만 컬럼에 남습니다. 언제 무엇이 상태를 바꿨는지는 로그(`log.warn` 등)에만 있고 DB 테이블에는 없습니다. 운영 디버깅이나 분쟁 대응 때 아쉬울 수 있지만 지금 규모에서는 과한 설계일 수 있습니다.
- **⑨ reports precompute는 시작 전입니다**: `report-read-path.md` §9에서 다뤘습니다. 시작하면 보고서 조회(②)와 세션 생명주기(③)를 함께 고쳐야 합니다.

---

## 3. 관련 문서
- [`../portfolio/portfolio-narrative.md`](../portfolio/portfolio-narrative.md) §1: 세션 정합성을 앞세운 포트폴리오 구성
- [`../portfolio/realmysql-experiments.md`](../portfolio/realmysql-experiments.md) §③: lost-update 재현·낙관락 근거
- [`../portfolio/interview-qa-kandl.md`](../portfolio/interview-qa-kandl.md) §1: 관련 Q&A 카드
- [`./report-read-path.md`](./report-read-path.md): ② 보고서 조회, 같은 형식
- [`./grpc-integration-checklist.md`](./grpc-integration-checklist.md): ① gRPC, 같은 형식
- 코드: `Session.java`, `SessionService.java`(`endSession`·`completeSession`·`applyComplete`·`markAsFailedIfStillInProgress`), `SessionTimeoutScheduler.java`, `DailyLogService.java`(`accumulateStats`)
