# pose_data 적재의 멱등성: 파티션 때문에 유니크 키를 그대로 걸 수 없음 (#188)

작성일: 2026-08-12
상태: **ㄴ 채택 (2026-08-12) · 구현 완료 (2026-08-17)**. 채택 이유와 추천을 바꾼 과정은 §4-0에 있습니다

> **결정 뒤에 달라진 것**
> - 구현할 때 정한 6건은 [`pose-batch-idempotency-implementation.md`](./pose-batch-idempotency-implementation.md)에 따로 있습니다.
> - §3-ㄴ의 «proto 계약 변경이 먼저 필요할 수 있다»는 맞지 않았습니다. `session.start_time`이 바뀌지 않으므로 **Spring이 그 값을 그대로 쓰면 되고, proto와 AI는 바꾸지 않습니다**(2026-08-17 사용자 확인: **세션 앵커**).
> - Spring·마이그레이션·AI 재시도·테스트를 구현했습니다. 유니크 키는 `uk_pose_event`이고 지금 `V6__add_pose_data_idempotency_key.sql`에 있습니다(당시 V5).
> - §4-3의 «9행 중 1행만 살아남는다»는 **원인을 잘못 짚은 것**입니다. 배치 안의 시각은 모두 다르고, 실제 원인은 ghz가 메시지 1,000개를 2,000요청에 돌려 쓴 것이라 결과는 **«저장 행수 절반»입니다**.
> - #87·#151·#166·#188은 모두 닫혔습니다(2026-12-25 확인). 아래 «없음»·«미측정»은 작성 당시 상태입니다.

관련 문서: [GitHub #188](https://github.com/Shadowfit/init/issues/188), [`./pose-data-partition-fk-tradeoff.md`](./pose-data-partition-fk-tradeoff.md), [`./outbox-reliable-messaging.md`](./outbox-reliable-messaging.md), [`./pose-ingest-downsampling.md`](./pose-ingest-downsampling.md), [`./grpc-integration-checklist.md`](./grpc-integration-checklist.md) §2-2

---

## 0. 요약

`SavePoseDataBatch`에는 **재전송도 없고, 받는 쪽에서 중복을 막는 장치도 없습니다.** 중복을 막으려고 유니크 키를 걸면
**파티셔닝 제약과 충돌합니다.** 그래서 다른 곳에서 쓴 방식(`INSERT IGNORE` +
유니크 키)을 **이 테이블에는 그대로 쓸 수 없습니다.**

---

## 1. 현재 상태 (코드·DDL 대조, 2026-08-12)

### 1-1. 세 콜백 중 이 경로만 둘 다 없습니다

| AI→Spring 경로 | 재전송(AI) | 수신측 멱등(Spring) |
|---|---|---|
| `CompleteAnalysis` | ✅ 지수 백오프 | ✅ `COMPLETED` 가드(`SessionService.java:229-232`) |
| **`SavePoseDataBatch`** | ❌ 없음 | ❌ 없음 |
| `ReportFeedbackBatch` | — | ✅ `INSERT IGNORE` + `uk_session_event` (단, 부르는 코드가 없어 실행되지 않음, #193) |

`spring_client.py:51-68`은 실패 시 `logger.error` 한 줄로 끝납니다. **rep 하나 분량이 통째로 사라집니다.**

> **지금 중복이 없는 것은 막고 있어서가 아니라 재전송이 없어서입니다.** 재시도를 추가하면
> 중복이 새로 생기므로, 둘은 함께 고쳐야 합니다.

### 1-2. 실제 스키마 (DB 실측)

```sql
CREATE TABLE `pose_data` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `session_id` bigint NOT NULL,
  `rep_number` int NOT NULL DEFAULT '0',
  `timestamp_sec` decimal(10,3) NOT NULL,
  ...
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,   -- ← DB 가 채운다
  PRIMARY KEY (`id`,`created_at`),
  KEY `idx_session_timestamp` (`session_id`,`timestamp_sec`)    -- ← 비유니크
) PARTITION BY RANGE (unix_timestamp(`created_at`))             -- ← 월별
```

유니크 제약은 **하나도 없습니다**. `idx_session_timestamp`는 조회용 비유니크 인덱스입니다.

---

## 2. 왜 「유니크 키 + INSERT IGNORE」를 그대로 못 쓰나

MySQL은 **파티션 테이블의 모든 유니크 키(PK 포함)가 파티션 표현식의 컬럼을 전부 포함**할 것을
요구합니다. PK가 `(id)`가 아니라 `(id, created_at)`인 것이 이미 그 결과입니다.

따라서 어떤 자연키를 쓰든 **`created_at`이 꼭 들어가야 합니다.**

```sql
-- 하고 싶은 것
UNIQUE KEY uk_pose (session_id, rep_number, timestamp_sec)
-- 실제로 허용되는 것
UNIQUE KEY uk_pose (session_id, rep_number, timestamp_sec, created_at)
```

그런데 `created_at`은 **DB가 INSERT 시각으로 채웁니다**(`DEFAULT CURRENT_TIMESTAMP`). 재전송은
나중에 도착하므로 값이 달라지고, **유니크 키로 중복을 막을 수 없습니다.** `INSERT IGNORE`를
붙여도 소용이 없습니다.

> `session_feedback_logs`에서는 됐지만 여기서는 안 되는 이유입니다. **그 테이블은
> 파티셔닝돼 있지 않습니다.** 실수로 빠뜨린 것이 아니라 **파티셔닝을 쓰면서 생긴 단점**입니다.

### 2-1. 다시 보내도 같은 데이터가 나옵니다

`(session_id, rep_number, timestamp_sec)`를 자연키로 쓸 수 있는지 확인했습니다. 쓸 수 있습니다.

- 다운샘플이 **같은 입력이면 항상 같은 프레임을 고릅니다.** 구간별 최소 `smoothedKneeAngle`,
  동률이면 먼저 나온 것(`PoseDataService.java:192-203`, 엄격 부등호 + 시간 오름차순 입력)
- 따라서 **같은 배치를 다시 보내면 저장 대상 행 집합이 동일**합니다

키를 만들 수 없는 것이 아니라 **파티션 때문에 그 키를 유니크로 걸 수 없는 것**이 문제입니다.

---

## 3. 선택지

### ㄱ. AI 재시도만 추가합니다

`report_pose_data_batch`에 `report_complete_analysis`와 같은 백오프를 붙입니다.

| | |
|---|---|
| 장점 | 바꿀 곳이 가장 적음(파이썬 한 곳). 유실이 바로 줄어듦 |
| 단점 | **중복이 새로 생김.** 리포트 집계(평균 sync·worst 구간)가 중복 행만큼 틀어짐 |
| 판정 | **이것만으로는 안 됨.** ㄴ~ㄷ 중 하나와 반드시 함께 해야 함 |

### ㄴ. `created_at`을 애플리케이션이 이벤트 시각으로 채웁니다

AI가 보낸 값에서 유도한 시각을 Spring이 명시적으로 INSERT 합니다. 그러면 재전송에도 같은 값이 들어가
`(session_id, rep_number, timestamp_sec, created_at)` 유니크 키가 실제로 작동합니다.

| | |
|---|---|
| 장점 | pose_data 한 테이블 안에서 해결됨. 추가 테이블·추가 조회 없음 |
| 단점 | **`created_at`의 의미가 바뀐다** — 「적재 시각」에서 「이벤트 시각」으로 |
| 영향 | 파티션 배정 기준이 같이 바뀜. 늦게 도착한 배치가 **지난 달 파티션**에 들어갈 수 있어, 보존정책·아카이빙에서 「이미 드롭한 구간에 새 행이 도착」하는 경우를 다뤄야 함 |
| 미확인 | proto에 이벤트 시각 필드가 없음. `timestamp_sec`는 세션 안의 상대 초라 절대 시각이 아님 → **계약 변경이 먼저 필요**할 수 있음 |

### ㄷ. inbox 테이블로 배치 단위 중복을 거릅니다

`pose_data`는 바꾸지 않고, 「이 배치를 이미 처리했는가」만 별도 테이블로 판정합니다.
outbox의 반대편(inbox 패턴)이며 이 저장소는 이미 outbox를 쓰고 있습니다.

```sql
CREATE TABLE processed_pose_batch (
  session_id BIGINT NOT NULL,
  rep_number INT NOT NULL,
  processed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (session_id, rep_number)          -- 파티션 없음 → 제약 자유
);
```

| | |
|---|---|
| 장점 | **파티션 제약을 받지 않음**. `created_at` 의미도, pose_data 스키마도 그대로 |
| 장점 | 배치 단위라 행 수가 적음(rep당 1행). 인덱스 비용도 적음 |
| 단점 | 테이블 1개 + INSERT 1회 추가. 세션을 삭제할 때 정리할 곳이 하나 늘어남(FK 없음 — pose_data와 같은 이유) |
| 미확인 | `rep_number=0`(이 값을 보내지 않는 구버전 AI)이 섞이면 키가 겹침. **0을 어떻게 다룰지 정해야 함** |

### ㄹ. SELECT 후 INSERT (선검사)

**기각 후보.** 검사와 삽입 사이가 원자적이지 않아 동시 재전송이면 둘 다 통과합니다. 같은 종류의 문제를
이미 한 번 겪었습니다(#87 고아 행). 기록만 하고 채택하지 않기를 권합니다.

---

## 4-0. 결정: **ㄱ + ㄴ 채택** (2026-08-12)

**`created_at`을 「적재 시각」에서 「이벤트 시각」으로 바꾸고, 여기에 유니크 키를 겁니다.**
재시도(ㄱ)는 어느 안이든 필요하므로 함께 합니다. inbox 테이블(ㄷ)은 **만들지 않습니다.**

### 왜 추천(ㄱ+ㄷ)과 다르게 정했나

이 문서는 처음에 **ㄱ+ㄷ을 추천**했습니다(§4-2). 그 핵심 이유는
*"ㄴ의 파급(늦게 도착한 배치가 이미 DROP 된 파티션을 노림)이 **미측정**"* 이었습니다.

**그것을 측정했더니(§4-1) 걱정한 실패가 일어나지 않았습니다.** 이유가 없어졌으므로 추천도 바꿨습니다.

이유가 두 가지 더 있습니다.

1. **ㄷ은 임시 방편입니다.** 자연키로 중복을 막으면 이 테이블은 필요 없어집니다. 즉 ㄷ은 **나중에
   ㄴ으로 바꿀 때 없앨 것**입니다. 남은 일정(2학기)에 ㄴ을 할 수 있다면 만들었다 없애는 일을
   하지 않는 편이 낫습니다.
2. **지금 구조에도 이미 오차가 있습니다.** 밤 11시 58분에 운동하고 자정 넘어 저장되면 그 행은
   **다음 달 파티션**에 들어갑니다. 보존정책이 「N개월 지난 **운동 기록** 폐기」를 의도한다면 기준은
   운동일이어야 하는데 적재일을 쓰고 있습니다. ㄴ을 하면 **이 오차도 같이 고쳐집니다.**

### 이 결정으로 바뀌지 않는 것

- 파티셔닝 자체, 월별 RANGE 스킴, `DROP PARTITION` TTL은 그대로입니다. **키의 의미만 바꿉니다.**
- 기존 파티션 실험(ALTER 96분 / DROP PARTITION vs DELETE 625배 — [조건](../portfolio/realmysql-experiments.md#drop-partition-625x) / pruning)은 전부 **구조**에 대한
  측정이라 **여전히 유효합니다.** `realmysql-experiments.md`의 「유일한 정당화 = TTL」에는
  *"그 TTL의 기준이 적재일이라 틀려 있었고 이벤트 시각으로 맞췄다"*는 정정이 더해집니다.

---

## 4-1. 측정: 이미 지운 파티션 범위로 INSERT하면 어떻게 되나 (2026-08-12)

ㄴ에서 모르던 것은 이것뿐이었습니다. `pose_data`는 건드리지 않고 **같은 파티션 스킴의 복제 테이블**로 쟀습니다
(경계 상수는 실제 DDL에서 그대로 가져옴).

```sql
CREATE TABLE lab_late_arrival (
  id BIGINT NOT NULL AUTO_INCREMENT, label VARCHAR(40) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id, created_at)
) PARTITION BY RANGE (unix_timestamp(created_at)) (
  PARTITION p2026_05 VALUES LESS THAN (1780239600),
  PARTITION p2026_06 VALUES LESS THAN (1782831600),
  PARTITION p2026_07 VALUES LESS THAN (1785510000),
  PARTITION p2026_08 VALUES LESS THAN (1788188400),
  PARTITION pfuture  VALUES LESS THAN MAXVALUE );

-- 월별 1행씩 적재 → 6월 파티션 DROP → 6월 시각으로 INSERT
ALTER TABLE lab_late_arrival DROP PARTITION p2026_06;
INSERT INTO lab_late_arrival (label, created_at) VALUES ('늦게도착_6월','2026-06-20 09:00:00');
SELECT label, created_at FROM lab_late_arrival PARTITION (p2026_07);
```

**결과:**

```
+-------------------+---------------------+
| 7월행             | 2026-07-15 12:00:00 |
| 늦게도착_6월      | 2026-06-20 09:00:00 |   ← 에러 없이 여기 들어갔다
+-------------------+---------------------+
```

| 확인한 것 | 결과 |
|---|---|
| INSERT 실패 | **없음** — 에러도 경고도 없다 |
| 데이터 유실 | **없음** |
| 들어간 곳 | **다음 파티션** — RANGE 파티션은 앞 구간이 없어지면 다음 구간의 하한이 내려감 |
| 조회 정확성 | **유지** — 6월 조건 조회는 넓어진 p2026_07을 스캔하므로 누락되지 않음 |

**해석**: INSERT가 거부되지 않고 **다음 파티션에 들어갑니다.** 문제는 그 행이 **예정보다 한 달 늦게
폐기**되는 것뿐입니다. 이런 일이 생기려면 늦게 도착한 데이터가 **이미 폐기된 달**의 것이어야
하는데, 재전송은 초 단위이고 보존은 개월 단위라 **실제로는 일어나지 않습니다.**

⚠️ `information_schema.PARTITIONS.TABLE_ROWS`는 추정치라 일부 칸을 0으로 표시했습니다. 판정은 추정치가
아니라 `PARTITION (...)` 직접 조회로 했습니다.

⚠️ 반복 없이 1회 실행입니다. 시간이 아니라 **항상 같은 결과가 나오는 동작**을 본 것이라 반복해도 결론이 같다고
판단했습니다([[feedback_measure_design_needs_repeats]] 의 반복 요건은 성능 측정 대상).

---

## 4-3. 먼저 해결할 문제: 지금은 유니크 키를 걸 수 없음 (2026-08-12 실측)

`ALTER TABLE ... ADD UNIQUE KEY`는 **기존 행에 위반이 있으면 실패**합니다. 확인해 보니 **있습니다.**

```
전체 3,225 행 중 중복 조합 900 건
session_id=801 / rep_number=0 / timestamp_sec=0.000 / created_at=2026-08-08 22:57:45  → 9 행
                              / timestamp_sec=0.500 / (같은 초)                        → 9 행
...
세션 1개 · rep_number 1종 · timestamp_sec 5종
```

**원인은 부하 측정 스크립트입니다.** 템플릿 하나를 복제해 주입하므로 **같은 행이 9벌씩** 들어갑니다. 실사용 데이터라면
프레임마다 `timestamp_sec`가 달라 충돌하지 않습니다. 즉 **합성 데이터 때문이지 설계 결함이 아닙니다.**

### 측정 스크립트도 고쳐야 합니다 (⚠️ 다른 작업과 겹치는 부분)

유니크 키를 걸면 **지금 측정 스크립트의 페이로드는 9행 중 1행만 저장됩니다.** `INSERT IGNORE`면 나머지 8행은
오류 없이 버려지므로, **측정한 «초당 저장 행수»가 실제와 달라집니다.**

- 이미 나온 과거 측정치는 **그대로 유효**합니다(그때는 유니크 키가 없었습니다)
- 그러나 **ㄴ을 넣은 뒤에는 페이로드를 고쳐야 측정에 의미가 있습니다.** 배치 안에서
  `timestamp_sec`(또는 `rep_number`)가 행마다 달라져야 합니다
- [#166](https://github.com/Shadowfit/init/issues/166)에서 지금 측정 스크립트 페이로드를 고치는 중이므로
  **그 작업과 맞춰야 합니다**

### 작업 순서

마이그레이션이 유니크 키를 걸기 전에 기존 위반 행을 처리해야 합니다. 현재 DB의 위반 행은 **전부
합성 데이터**(세션 801 하나)이므로 지워도 되지만, **다른 세션이 그 데이터로 부하 테스트를 돌리는 중**이라
임의로 지우면 안 됩니다. **언제 지울지 맞춰야 합니다.**

---

## 4-2. (참고) 채택 전 추천이었던 안

> 아래는 §4-1 측정 **이전**의 판단입니다. 기록으로 남깁니다.

**ㄱ + ㄷ** 을 추천합니다.

- ㄷ은 **이미 정한 파티셔닝을 바꾸지 않습니다.** ㄴ은 `created_at`의 의미를 바꿔
  보존정책까지 달라지는데, 그 영향을 아직 재지 않았습니다(§6).
- ㄷ으로 **먼저 동작하게** 하고, ㄴ은 나중에 할 수 있습니다. 반대로 ㄴ을 먼저 하면 되돌리는 비용이 큽니다.
- ㄱ은 어느 쪽을 고르든 필요합니다. 수신측만 고치면 **애초에 재전송이 없어 아무 일도 일어나지 않습니다.**

다만 ㄴ은 **포트폴리오에 쓸 내용이 더 많습니다.** 「파티션 키의 의미를 바꿔 중복을 막고 보존정책을 다시
설계했다」고 말할 수 있어 ㄷ보다 깊습니다. 포트폴리오를 우선하면 ㄴ도 후보입니다. 어느 쪽을 우선할지는
사용자가 정합니다.

---

## 5. 무엇을 측정해서 증명하나

고치기 전후를 비교해야 실제로 나아졌다고 말할 수 있습니다.

| 지표 | 어떻게 |
|---|---|
| 유실률 | AI→Spring 배치 전송 시도 대비 저장 성공 배치 수. **현재 계측이 없다**(#151 — AI 계측 0줄) |
| 중복률 | ㄱ 적용 후 `(session_id, rep_number)` 당 행 수 분포 |
| 적재 지연 | inbox 조회 1회 추가가 배치 처리 시간을 얼마나 늘리는지. `loadtest/ghz/` 측정 스크립트 재사용 |
| 리포트 왜곡 | 중복 상태에서의 평균 sync·worst 구간 vs 정상 상태 |

⚠️ **부하 환경 한계**: 이 PC는 2물리코어에서 MySQL·백엔드·측정 스크립트를 함께 돌립니다. 절대 RPS는 의미가 없고
**같은 조건에서의 차이만** 봅니다.

---

## 6. 아직 모르는 것

- **유실이 실제로 얼마나 나는지 측정된 적이 없습니다.** 「rep 하나가 사라진다」는 코드 구조에서
  나온 결론이고, 빈도는 미상입니다. 재시도 횟수·백오프 간격 같은 값은 **근거가 생긴 뒤에 정합니다**.
  지금 정하면 임의로 고른 값이 됩니다.
- ~~ㄴ의 파급(늦게 도착한 배치가 지난 파티션에 착지)은 **빈도·영향 모두 미측정**입니다.~~
  → **§4-1에서 측정 완료(2026-08-12)**. 다음 파티션에 들어갈 뿐입니다. 빈도는 여전히 재지 않았지만, 재전송은
  초 단위이고 보존은 개월 단위라 거의 없습니다.
- ~~파티션 경계에 걸친 배치(자정 직전 시작 → 직후 저장)의 동작은 확인하지 않았습니다.~~
  → 확인했습니다. **지금(적재 시각 기준)은 그 행이 다음 달 파티션에 들어갑니다.** ㄴ으로 고치려는 오차가
  이것입니다(§4-0).
- **`occurred_at` 미전송(proto3 기본값 0)이면** 1970년으로 해석돼 **가장 오래된 파티션에 들어갈** 수 있습니다.
  `rep_number`·`smoothed_knee_angle`이 쓰는 «0 = 미상» 관례대로 **서버 시각으로 대신**해야 합니다. 구현할 때 꼭 넣어야 합니다.
- ~~기존 행에 **유니크 키 위반이 있는지 확인하지 않았습니다.**~~ → **확인했습니다. 위반이 있습니다(§4-3).**
- `rep_number=0`이 실제로 유입되는지 — 구버전 AI가 현재 운영에 있는지 — 확인하지 않았습니다.

---

## 7. 다음에 정리할 것

`pose_data`는 FK도 없고(파티션 때문에 제거, `pose-data-partition-fk-tradeoff.md`) 유니크 키도
없습니다(같은 이유). **참조무결성과 멱등성을 모두 애플리케이션에서 지키고 있습니다.**

지금은 세션 존재 검증 한 줄(`PoseDataService.java:68`)이 전부이고, 그 검증과 INSERT 사이에
틈이 있는 것은 이미 알려진 결함입니다(#87). 이 문서의 ㄷ안을 하면 하나가 더 늘어나므로,
**애플리케이션에서 지켜야 하는 무결성 항목을 한곳에 모아 관리해야** 합니다.