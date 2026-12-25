# #276 근본 해결: 재시도가 아니라 «중복 하나가 파티션 끝을 잠그는» 원인을 없애기

작성: 2026-09-24
상태: **ㄴ(RC) 채택 · 적용 (2026-09-24 사용자 확인)** — ㄷ(자연키 PK) 비용 **측정 완료(2026-11-09, EC2)** — §5-6. ㄴ을 다시 검토할지는 미결정
근거: [`loadtest/results/r276-lock-trace-2026-09-24/`](../../loadtest/results/r276-lock-trace-2026-09-24/README.md)
관련: [#276](https://github.com/Shadowfit/init/issues/276) · [`r276-retry-followup.md`](./r276-retry-followup.md) · [`pose-batch-idempotency-vs-partition.md`](./pose-batch-idempotency-vs-partition.md) · [`online-ddl-vs-blocking-alter.md`](./online-ddl-vs-blocking-alter.md)

---

## 0. 한 줄

지금 방법(데드락 재시도 상한 5)은 **데드락이 난 뒤에 대응하는 것**입니다. 09-24에 항상 재현되는 조건을 만들어 **원인**을 찾았습니다.
RR에서 **중복 키 한 건**이 `PRIMARY`의 파티션 끝(supremum)에 `X`를 잡고, 커밋까지 **그 파티션의 모든 신규 삽입을 기다리게 합니다.**
데드락은 그 `X`를 두 트랜잭션이 동시에 잡을 때 생기는 결과입니다. 그 `X`가 생기지 않게 하는 후보가 둘 있고, 둘 다 동시 부하에서 0/960이었습니다.

## 1. 확인된 것 (측정)

| 사실 | 근거 |
|---|---|
| supremum `X`는 중복 **한 건**에서 생김(실행이 겹치지 않아도 됨) | trace base 단계 1 |
| ODKU에서만 생기는 것이 아님 — `INSERT IGNORE`·평범한 `INSERT`(1062)도 같음 | trace insert_ignore · plain_insert |
| 그 X는 **무관한 세션의 신규 키**도 커밋까지 기다리게 함 | trace dup_blocks_new |
| RC에서는 supremum이 없습니다. 단 uk 원본 레코드의 next-key `X`가 남아 **한 방향 대기**가 생깁니다 | trace read_committed (3.26초 대기, 데드락 0) |
| 멱등 키를 PK로 하면 원본 레코드 `REC_NOT_GAP` 하나만 잡습니다. id를 보조 인덱스로 남겨도 같습니다 | trace natural_pk · natural_pk_keep_id |
| 동시 부하(워커 8·중복): base **45.9%**, RC·자연키 PK 두 변형 **0/960**, 네 조건 모두 멱등 유지(200행) | concurrent.txt, 라틴 방격 3블록 |

**미검증**: supremum `X`가 «왜» 생기는지의 소스 수준 설명(가설 하나를 세웠다가 거뒀습니다. 결과 README §4).

## 2. 후보

### ㄱ. 현상 유지: 재시도 상한 5

- 비용 0. 08-26에 확정된 값
- 남는 것: 데드락은 계속 나고(앱 경로 상한 5에서도 잔여 4.2%, 08-23), 재시도 루프 p99 약 4초.
  그리고 이번에 보인 **«중복 하나가 파티션 끝의 삽입을 막는다»** 는 재시도와 무관하게 그대로입니다

### ㄴ. 이 쓰기 경로만 READ COMMITTED

`PoseDataService.savePoseDataBatch`의 `@Transactional`에 `isolation = READ_COMMITTED` 한 줄.

| 장점 | 단점 / 모르는 것 |
|---|---|
| supremum `X`가 사라짐 · 동시 부하 0/960 | **한 방향 대기는 남음** — 재전송 트랜잭션이 커밋할 때까지 «다음 세션 원본 앞 gap»에 들어갈 신규 삽입이 기다림 |
| 코드 한 줄 · 되돌리기 쉬움 · 스키마 그대로 | 「순환이 생기지 않는다」는 것은 **세션 키가 `session_id`로 묶여 있다는 점에서 나온 추론**입니다. 한 트랜잭션이 여러 세션 키를 섞는 경로가 생기면 맞지 않습니다 |
| | ~~같은 트랜잭션 안의 세션 조회(`findById`)도 RC가 된다 — 확인 안 함~~ → ✅ **확인함(2026-11-08, 코드 대조) — 보장이 달라지지 않습니다.** 트랜잭션 안의 문장은 넷입니다: 세션 조회(잠금 없는 읽기 1회 — 한 번만 읽으면 RR·RC가 같은 시점을 봄) · 종목 조회(`isCountOnly`의 지연 로딩, 잠금 없는 읽기 — «점수 칸을 비울지»만 정하고 앞 읽기와 맞을 필요가 없음) · pose `INSERT … ON DUPLICATE`(의도한 변화) · `UPDATE exercise_sessions … WHERE id=?`(PK 등호라 RR에서도 갭 락이 없음). «세션이 `IN_PROGRESS`면 저장» 검사는 RR에서도 잠금 없는 읽기라 원래 경쟁을 막지 못했습니다. 그래서 잃은 보장이 없습니다. 재시도는 트랜잭션 밖(`ExerciseGrpcService.savePoseDataBatchWithDeadlockRetry`)이라 RC가 바깥 트랜잭션의 격리 수준에 가려지지 않습니다 |
| | binlog는 8.0 기본값 ROW를 전제로 합니다(설정 파일에 적혀 있지 않음). STATEMENT로 바뀌면 RC 쓰기가 **오류 1665로 거부**됩니다. 데이터가 모르게 깨지는 것이 아니라 pose 저장이 전부 실패하는 장애입니다. → **기동 시 검사로 막습니다(2026-11-08 사용자 확인)**: `BinlogFormatStartupCheck`가 `log_bin=ON`이고 세션 `binlog_format=STATEMENT`면 기동을 거부합니다(ROW·MIXED·binlog 꺼짐은 통과). compose에 `--binlog-format`을 적는 안은 8.0.34+에서 deprecated 경고가 나고 compose 밖(관리형 DB)에선 효과가 없어 택하지 않았습니다. 전제(1665)는 `BinlogFormatStartupCheckRaceTest`가 실제 MySQL에서 재현합니다 |

### ㄷ. 멱등 키를 PK로: `(session_id, rep_number, timestamp_sec, created_at)`, id는 AUTO_INCREMENT 보조 인덱스로 유지

| 장점 | 단점 / 모르는 것 |
|---|---|
| supremum도, 한 방향 대기도 없음 — 원본 레코드 하나만 잠금 · 동시 부하 0/960 | **1억 행급 파티션 표의 PK 재구성** — 테이블 재작성입니다. 온라인으로 가능한지·걸리는 시간은 **재지 않았습니다**([`online-ddl-vs-blocking-alter.md`](./online-ddl-vs-blocking-alter.md)에서 다룬 문제) |
| `uk_pose_event`가 PK에 합쳐져 **인덱스 하나가 줄어듦** | PK 폭 12B → 21B — 보조 인덱스(`idx_session_timestamp`, `idx_pose_id`)가 그만큼 커집니다. `idx_session_timestamp`는 PK 앞부분과 겹쳐 **중복 인덱스가 될 수 있습니다**(검토 안 함) |
| 행이 **세션 순으로 물리 정렬**됨 — 세션 단위 읽기(`findFramesBySessionId`)가 PK 범위 스캔이 될 수 있음 | 그 이득도 **재지 않았습니다.** 삽입이 파티션 끝 한 점이 아니라 **동시 세션 수만큼의 지점**으로 흩어집니다. 페이지 분할·버퍼풀 영향 미측정(uk-bufferpool 08-23 측정에서 «흩어진 삽입 −46%»가 나온 적 있음) |
| id를 남기므로 `reports.detailed_analysis`의 `poseDataId` 참조가 유지됨 | id로 찾는 조회(`PoseDataRepository.findJointCoordinatesById`)가 PK 직접 조회에서 **보조 인덱스 + PK 조회**로 바뀝니다(행 1개라 작을 것 — 미측정). JPA 엔티티 `@Id` 변경 필요 |

(id를 아예 지우는 변형도 잠금은 같았지만, 저장된 `poseDataId`가 깨지므로 후보에서 뺍니다.)

### ㄹ. 기존 키를 먼저 조회해 신규 행만 INSERT

- 조회와 삽입 사이에 재전송이 끼면 같은 문제가 생깁니다. 그 가능성을 줄일 뿐 없애지는 못합니다. **측정 안 함.** 비교하려고 적었습니다

## 3. 추천 (결정 아님)

**ㄴ을 먼저, ㄷ은 비용을 잰 뒤에.**

- ㄴ은 한 줄이고 되돌리기 쉽습니다. 측정으로 데드락 0/960이 나왔고, 남는 한 방향 대기는 재전송 트랜잭션 길이(배치 하나, ms 단위)만큼입니다
- ㄷ은 원인을 완전히 없애는 **구조적 해결책**이고 DB 소재로도 가장 다룰 것이 많습니다(인덱스 설계·클러스터링·온라인 DDL). 하지만 단점 네 줄을 모두 재지 않아서,
  지금 채택하면 «근거 없는 결정»이 됩니다. 한다면 순서는 ① 삽입 처리량(append vs 세션별 지점) ② PK 재구성 시간·온라인 여부 ③ 세션 단위 읽기 이득
- 재시도(ㄱ)는 어느 쪽을 골라도 **남겨 둡니다.** 다른 원인으로 생기는 데드락에 대비하기 위해서입니다. 상한을 줄일지는 ㄴ/ㄷ 적용 뒤 `pose_batch_deadlock_retries`로 봅니다

## 4. 미결정 (사용자 확인 필요)

1. ~~ㄴ을 적용할지~~ → ✅ 적용(아래 결정 로그)
2. ~~ㄷ의 비용 측정(§3 순서)을 착수할지~~ → ✅ 착수(2026-11-08 사용자 확인). 설계는 §5, 그 안의 미결정은 §5-5
3. #276에 이 측정 결과를 코멘트로 남기고, 이슈 상태 블록을 갱신할지

## 5. ㄷ 비용 측정 설계 (2026-11-08: 착수·세부 확정, 당시 측정 스크립트 미작성)

### 5-1. 왜 재나

ㄴ(RC)을 고른 이유는 «ㄷ이 더 근본적이지만 단점 네 줄을 모두 재지 않았다»였습니다(§2 ㄷ 표). 그 판단이
맞았는지는 **ㄷ의 비용을 재야** 말할 수 있습니다. 이 측정은 ㄴ을 바꾸려는 것이 아니라 «보류»를 «근거 있는
선택»으로 바꾸려는 것입니다. ㄷ의 비용이 적다고 나오면 ㄴ을 다시 검토합니다.

### 5-2. 이미 아는 것

- **흩어진 삽입의 비용은 이미 한 번 쟀습니다.** [uk-bufferpool AWS 08-23](../../loadtest/results/uk-bufferpool-aws-2026-08-23/README.md)
  (`c7i.xlarge`) — **보조 인덱스**만 흩어져도 버퍼풀을 넘으면 유니크 −46%, 비유니크조차 append 대비 29배 느려졌습니다.
  ㄷ은 **행 전체(클러스터드 인덱스)가** 흩어지는 경우라 그보다 클 수 있습니다. 이것이 ①의 가설입니다
- **PK를 바꾸는 DDL의 비교 기준이 있습니다.** [online-ddl AWS 08-12](../../loadtest/results/online-ddl-aws-2026-08-12/README.md)
  (`m6i.xlarge`) — 1,000만 행 · 차단 ALTER 68~70초(전 구간 쓰기 정지) ↔ pt-osc 112~114초(최대 정지 30~364ms,
  binlog 441MB). 단 그때 DDL은 `PARTITION BY`라 INPLACE가 거절됐습니다. **PK 교체는 INPLACE가 되는지부터 모릅니다**
- 흩어지는 정도 = 동시에 쓰는 운동 세션 수. 이 값은 이미 가정한 값이 있습니다.
  피크 동시 = DAU × 0.0675([`ai-horizontal-scaling.md:35`](./ai-horizontal-scaling.md)) → DAU 1,000이면 약 68, DAU 10,000이면 약 675

### 5-3. 비교 조건

| 조건 | 스키마 |
|---|---|
| **A** (지금) | PK `(id, created_at)` + `uk_pose_event` + `idx_session_timestamp` · RC |
| **B** (ㄷ) | PK `(session_id, rep_number, timestamp_sec, created_at)` + `KEY(id)`(AUTO_INCREMENT 유지) + `idx_session_timestamp` |
| **B′** | B에서 `idx_session_timestamp`를 뺀 것 — PK 앞부분(`session_id`)과 겹쳐 중복인지 확인 |

### 5-4. 단계: §3의 순서 그대로

**① 삽입 처리량** — 실험 목록에 없던 «클러스터드 인덱스가 흩어질 때»를 잽니다
- 환경 둘: 메모리 안(풀 2GB) · 버퍼풀 초과(풀을 줄인 전용 컨테이너 — uk-bufferpool 측정 스크립트와 같은 방식)
- 동시 세션: 68 · 675(위 가정에서 나온 값) — 실제 페이로드처럼 세션마다 배치로
- 지표: 행/초 · 배치 p99 · `Innodb_buffer_pool_reads` · 페이지 분할(`information_schema.innodb_metrics`의 `index_page_splits`)
- 반복: 조건 A·B·B′ × 4블록(첫 블록 버림) 라틴 방격

**② PK 재구성** — 1,000만 행(online-ddl 08-12와 같은 시더·규모라 직접 비교됩니다)
- 먼저 소형 복제본에 `ALTER TABLE … DROP PRIMARY KEY, ADD PRIMARY KEY(…), ALGORITHM=INPLACE, LOCK=NONE`을
  던져 **서버가 받아들이는지** 확인합니다(08-12의 1845 거절과 같은 사전 확인)
- 조건: 받아들이면 INPLACE · 거절되면 COPY, 그리고 pt-osc — `uk_pose_event`가 있어 pt-osc가 청크를 나눌 키가 있습니다
- 지표: DDL 소요 · 최대 쓰기 정지 · binlog 증가 · 디스크 최대(08-12와 같은 writer)

**③ 세션 단위 읽기** — `findFramesBySessionId` 형태
- A는 `idx_session_timestamp` → PK 룩업, B는 PK 범위 스캔. 버퍼풀을 비운 직후와 데운 뒤 둘 다
- 추가로: id로 찾는 조회(`findJointCoordinatesById`)가 B에서 보조 인덱스 + PK 룩업으로 바뀌는 값

### 5-5. 세부 — ✅ 네 건 모두 추천대로 확정 (2026-11-08 사용자 확인)

1. **서버** — 추천: **①은 `c7i.xlarge`, ②는 `m6i.xlarge`** — 각각 비교 기준(08-23 · 08-12)과 같은 타입이라 값을
   나란히 놓을 수 있습니다. ③은 ②의 환경을 그대로 씁니다. 둘 다 4 vCPU라 동시에 띄워도 8 — 계정 한도 32를 다른 세션
   라운드(binlog 재생 RTO)와 나눠 씁니다
2. **② 규모** — 추천: 1,000만 행(08-12 직접 비교). 1억 행은 시딩만 수 시간이라 ①③ 결과를 보고 판단
3. **③을 이번에 같이 할지** — 추천: 같이(②의 실험 환경을 그대로 쓰면 추가 시딩이 없습니다)
4. **B′를 넣을지** — 추천: 넣기(중복 인덱스 질문이 §2 ㄷ 표에 «검토 안 함»으로 남아 있습니다)

### 5-6. 결과 (2026-11-09, EC2): [`r276-natpk-aws-2026-11-08/`](../../loadtest/results/r276-natpk-aws-2026-11-08/README.md)

**평소 비용(삽입·읽기)은 거의 없거나 오히려 빨라지고, 비용은 한 번 하는 PK 재구성에 몰려 있습니다.**

| 단계 | 결과 |
|---|---|
| ① 삽입 | 4조건 중 3조건에서 B가 **+15~22% 빠름**. 버퍼풀 초과 · 활성 675에서만 B **−10%**(디스크 읽기 3.2배), B′ ±0. «행 전체가 흩어지면 크게 느려진다»는 §5-2 가설은 120만~140만 행에서는 맞지 않았습니다 |
| ② 재구성 (1,000만 행 · 약 21GB) | 서버가 INPLACE·LOCK=NONE을 **받았습니다**. pt-osc **약 16분**(binlog +17GB) · 네이티브 INPLACE **약 100분**(binlog +0.85GB). 둘 다 쓰기 실패 0 · 최대 공백 1.2~1.35초. **네이티브는 기본 `innodb_online_alter_log_max_size`(128MiB)면 약 2시간 돌고 1799로 매번 실패** — 2GiB로 올려 통과(최소 필요값은 안 잼) |
| ③ 읽기 | 세션 단위 차이 없음(데움 p50 4.8~5.2ms). id 단건은 B가 데움 +0.02~0.07ms |

§5에 적은 것 중 틀린 것 둘:
- §5-4 «08-12와 같은 시더·규모라 직접 비교된다» — **행 크기가 약 9배 다릅니다**(08-12 약 240B/행, 이번 2,119B/행). 시간을 직접 비교하면 안 됩니다
- §5-3·§5-4 «A는 `idx_session_timestamp` → PK 룩업» — 실제 계획은 **`uk_pose_event`를** 탑니다. `idx_session_timestamp`는 A에서도 이 조회에 쓰이지 않습니다(B′에서 빼면 보조 인덱스 681→363MB)

§5-1의 조건(«ㄷ이 싸면 ㄴ을 다시 연다»)에 해당합니다. **다시 검토할지는 미결정이며 사용자가 정합니다.**

## 결정 로그

- 2026-09-24 — 문서 작성. 결정 없음
- 2026-09-24 — **ㄴ 채택 (사용자 확인).** `PoseDataService.savePoseDataBatch`에 `@Transactional(isolation = READ_COMMITTED)`.
  회귀 가드 `PoseDataResendDeadlockRaceTest`(실 MySQL, 세션 8 × 재전송 20): **RR로 되돌리면 데드락 63/160으로 실패, RC에서 0으로 통과**를 둘 다 확인했습니다.
  데드락 재시도(상한 5)는 그대로 둡니다(§3)
- 2026-11-08 — **ㄷ 비용 측정 착수 (사용자 확인).** 계기: 자소서에 «PK 재구성 비용을 재지 못해 보류»라고 적었고,
  «그럼 지금은?»에 답할 값이 없었습니다. 설계 §5 — 조건 A(지금)·B(자연키 PK)·B′(B − `idx_session_timestamp`),
  ① 삽입 처리량(메모리 안 · 버퍼풀 초과 × 동시 세션 68·675) ② PK 재구성(1,000만 행, INPLACE 가능 여부부터) ③ 세션 단위 읽기.
  서버·규모·범위(§5-5 네 건)는 확인 대기
- 2026-11-08 — **§5-5 네 건 추천대로 확정 (사용자 확인).** ① `c7i.xlarge` · ②③ `m6i.xlarge` · ② 1,000만 행 ·
  ③ 같이 · B′ 넣음. 다음은 측정 스크립트 작성 → 로컬 축소 스모크 → EC2 무인 라운드
- 2026-11-08 — **ㄴ의 «모르는 것» 두 줄 확인 완료.** `findById` 등 같은 트랜잭션의 다른 문장은 코드 대조로 «보장 불변» 확인.
  binlog 형식은 **기동 시 검사로 막기로 함 (사용자 확인)** — `BinlogFormatStartupCheck` · 테스트 2벌(판정 · 실 MySQL 전제 1665)
- 2026-11-09 — **ㄷ 비용 측정 완료(EC2 3라운드).** 결과 §5-6. 결정 없음 — ㄴ을 다시 검토할지는 사용자 확인 대기
