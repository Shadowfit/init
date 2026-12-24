# 지금 하지 않기로 한 일

작성일: 2026-08-11
상태: **보류 목록.** 작성 당시 네 항목 모두 시작하지 않기로 했습니다(이후 P5를 추가했고 P1은 완료). 항목마다 «다시 시작할 조건»을 적습니다.
대상: 2026-08-11 대화(DB 엔진 선택 · 병목 정리 · MySQL 튜닝)에서 나온 후속 작업 후보 4건
관련 문서: [`../decisions/project-destination-and-exit-criteria.md`](../decisions/project-destination-and-exit-criteria.md) §0·§4,
[`../decisions/mysql-vs-postgresql.md`](../decisions/mysql-vs-postgresql.md),
[`../../loadtest/results/ai-concurrency-2026-08-09/README.md`](../../loadtest/results/ai-concurrency-2026-08-09/README.md)

---

## 0. 이 문서를 쓰는 이유

**할 일 목록이 아닙니다.** [`project-destination-and-exit-criteria.md §0`](../decisions/project-destination-and-exit-criteria.md)에서는
실험 하나가 끝나면 또 다른 실험이 생기는 일을 조심하자고 했습니다. 이날도 같은 일이 네 번 있었습니다.
네 가지 모두 해 볼 만하지만 지금 하면 프로젝트 목표에서 멀어집니다.

그래서 **하지 않기로 한 이유를 기록합니다.** 나중에 같은 생각이 떠올랐을 때
이미 검토한 내용과 다시 시작할 조건을 바로 확인하기 위해서입니다.

> 🔴 **항목을 추가할 때는 «다시 시작할 조건»을 꼭 함께 적습니다.**
> 조건이 없으면 언제 할지 알 수 없는 **걱정거리 목록**이 됩니다.

---

## P1. `measure_ai_concurrency.py`를 다른 장비에서도 쓸 수 있게 고치기

**문제**: 당시 스크립트는 i3-6100 전용이라 다른 장비에서 그대로 실행하면 결과가 틀립니다.

| 위치 | 문제 |
|---|---|
| 헤더 출력(`:199-200`) | `물리 2코어(i3-6100)+HT`가 **문자열로 고정**돼 있어 다른 장비에서도 이 사양이 결과에 적힘 |
| `[C]` 스윕(`:248`) | `(1, 2, 4, 8)`로 고정. 물리 8코어 장비에서는 8보다 큰 값에서 포화하므로 최대 처리량을 확인할 수 없음 |
| 계산(`:282`) | `cores in (2, 4, 8)`로 고정. 측정한 포화 처리량이 아니라 프레임당 비용으로 계산 |
| 전체 | `os.cpu_count()`는 **호스트의 논리 CPU 수를 반환하고 cgroup 제한은 확인하지 않음.** `docker --cpus`로 제한하면 오류 없이 잘못된 코어 수로 나눔 |

## ✅ P1 완료 (2026-08-11). 결과는 [`../../loadtest/results/ai-recalibrate-2026-08-11/`](../../loadtest/results/ai-recalibrate-2026-08-11/)

스크립트가 장비 사양과 cgroup 제한을 자동으로 확인하고, 스윕 범위를 자동으로 늘리도록 고쳤습니다.
첫 측정은 버리고 순서를 바꿔 가며 3번 측정하며, 코어당 세션 수도 출력합니다. `c7i.2xlarge`(Xeon 8488C, 물리 4코어)에서 다시 측정했습니다.

| | i3-6100 | Xeon 8488C | 배수 |
|---|---|---|---|
| 프레임당 추론 | 103.4ms | **17.6ms** | 5.9x |
| 포화 처리량 | 18.3 fps | **196.6 fps** | 10.7x |
| **물리 코어당 세션**(3fps) | 3.0 | **16.4** | **5.5x** |

**확인한 것**: «AI 서버의 처리량이 목표의 1/10»이었던 것은 **장비 성능 때문**이었습니다. **처리량 때문에 서버를 늘릴 이유는 없어졌고**
서버 1대가 죽으면 모두 끊긴다는 **가용성 문제**만 남았습니다. GPU도 검토할 필요가 없어졌습니다.

⚠️ **그렇다고 이 장비 한 대로 충분한 것은 아닙니다.** 물리 4코어로 처리할 수 있는 **최대**가 65.5세션인데, 가정한 최대 동시 세션은 **67**입니다.
**이론상 최대도 목표에 못 미칩니다.** 또 코어를 100% 추론에만 쓴다고 가정한 값이라 HTTP, 디코딩, GIL, #164로 생기는 손실을
빼면 더 낮아집니다. 실제로는 **물리 8코어(`c7i.4xlarge`)** 정도를 검토해야 합니다.

**남은 문제**: [B] 검출률이 **11/20으로 똑같이 나왔습니다.** → **#164는 CPU 성능과 관계없는 구조 문제**이므로
더 좋은 장비를 써도 해결되지 않습니다.

**측정하지 않은 것**: Docker·Python 3.12에서의 값(이번 측정은 베어메탈·3.11), 실제 카메라 프레임에서의 트래킹 유지율

**다시 측정할 때 지킬 것**
- 🔴 **T계열(t3/t4g)은 쓰지 않습니다.** CPU 크레딧이 떨어지면 속도가 제한돼 측정값을 믿을 수 없습니다. 성능이 일정한 C·M 계열을 씁니다.
- 🔴 `m6i.xlarge`(4vCPU=**물리 2**)는 i3-6100과 코어 수가 같습니다. 최소 `.2xlarge` 이상을 씁니다.
- 🔴 `docker run --cpus`로 제한하지 않습니다.
- 🔴 **측정 원본을 `loadtest/results/ai-recalibrate-<날짜>/`에 커밋한 «뒤»에 인스턴스를 내립니다.**
  [`pool-cliff-2026-08-08/README.md`](../../loadtest/results/pool-cliff-2026-08-08/README.md) 맨 위에 이 순서를 지키지 않은 사례가 있습니다.

**얻은 값**: «물리 코어당 동시 세션». 다른 장비의 처리량을 예상할 때도 쓸 수 있는 유일한 값입니다.

---

## ~~P2. 🔴 `exercises` 시드 누락 (버그)~~ → ❌ **잘못 판단했습니다 (2026-08-12 정정)**

**초기 데이터는 있습니다.** [`V2__seed_master_data.sql:26,30,33`](../../backend/src/main/resources/db/migration/V2__seed_master_data.sql)에서
스쿼트(id=1, `analysis_supported=TRUE`) · 런지(2) · 플랭크(3) 3종을 넣습니다.
버그가 아니므로 이슈를 올리지 않았습니다.

### 없다고 판단한 이유: 검색 패턴이 좁았습니다

처음에는 `INSERT INTO exercises`만 검색했는데 **V2는 `REPLACE INTO exercises`를 씁니다.**
같은 파일에서 피드백 템플릿만 `INSERT INTO`를 쓰므로 «템플릿은 있고 종목은 없다»고 봤습니다.
(마이그레이션을 다시 적용해도 문제가 없도록 종목에만 일부러 `REPLACE`를 썼습니다.)

### 주석도 일부만 읽었습니다

처음에는 [`mysql/dev-seed.sql:11`](../../mysql/dev-seed.sql)에서 *"운영에도 필요한 마스터 데이터(exercises,
피드백 템플릿)는 여기 없다"* 까지만 인용했습니다. 바로 다음 줄에 **어디에 있는지 적혀 있습니다.**

```
-- 운영에도 필요한 마스터 데이터(exercises, 피드백 템플릿)는 여기 없다 →
--   backend/src/main/resources/db/migration/V2__seed_master_data.sql
```

따라서 `dev-seed.sql:11`의 문장을 고쳐야 한다는 의견도 철회합니다. **처음부터 맞는 내용이었습니다.**

⚠️ **아직 확인하지 않은 것**: SQL 파일이 있는 것만 확인했습니다. 새 환경에서 Flyway가 V2를
끝까지 적용하는지는 **실행해 보지 않았습니다.** E1(시연 전체 과정)을 진행할 때 함께 확인합니다.

📌 **배운 점**: «모두 확인했다»고 적었지만 실제로는 **검색 패턴 하나**만 확인했습니다.
데이터를 넣는 SQL을 찾을 때 `INSERT`만 검색하면 `REPLACE`·`INSERT ... ON DUPLICATE KEY`·`LOAD DATA`를 모두 놓칩니다.

**함께 찾은 것(실제 문제)**: ~~`mysql/schema.sql`과 `mysql/data.sql`이 **빈 디렉터리**로 남아 있다.~~
→ ✅ **삭제 완료(2026-08-12).** Flyway로 바꿀 때(#115) 바인드마운트 때문에 생긴 폴더였습니다.

---

## P3. 입장 제한 (admission control)

**문제**: AI 서버가 더 처리할 수 없을 때 Spring이 세션 시작을 거절하는 기능이 없습니다.
작성 당시 장비 기준으로 7번째 사용자가 들어와도 그대로 받아 **모두 느려지고 프레임이 버려집니다.**
처리량을 늘리지 못하더라도 **과부하 때 어떻게 동작할지**는 정할 수 있습니다.

**Spring에서 해야 하는 이유**: 프레임은 휴대폰에서 FastAPI로 바로 가지만 **세션 시작은 Spring이 처리합니다.**
진행 중인 세션 수를 세는 쿼리도 이미 있습니다([`SessionRepository.java:149`](../../backend/src/main/java/com/shadowfit/repository/exercise/SessionRepository.java),
`SELECT s.status, COUNT(s) ... GROUP BY s.status`).

**✅ 2026-08-11: 미뤘던 이유가 없어졌습니다.** 최대 세션 수 «N»을 정할 근거가 없어서 미뤘는데(근거 없이 정하면
[[feedback_no_arbitrary_threshold_values]] 위반), **P1에서 «물리 코어당 최대 16.4세션»을 측정했습니다.**

**다시 시작할 조건**: **없습니다. 이제 시작할 수 있습니다.** 다만 «16.4 × 물리코어»를 **그대로 N으로 쓰면 안 됩니다.**
이론상 최대이기 때문입니다. HTTP, 디코딩, GIL, #164로 생기는 손실을 고려해 여유를 얼마나 둘지 정해야 하고,
이 값에도 근거가 필요합니다(실제 부하에서 «몇 %부터 프레임이 버려지는지» 측정).

**시작할 때 정할 것**: 거절하는 방식도 정해야 합니다. 바로 거절 / 대기열 / 저품질 모드(fps 낮추기) 중
무엇을 고르는지에 따라 사용자 경험이 크게 달라집니다.

---

## P4. `innodb_redo_log_capacity`: 원인 후보지만 실험하지 않기로 함

**문제**: 여러 세션에서 측정한 처리량이 **649 RPS에서 더 늘지 않는 원인을 아직 모릅니다**([#166](https://github.com/Shadowfit/init/issues/166)).
여러 세션에서는 fsync를 줄여도 효과가 거의 없었고(3.47배 → **1.03배**), 커밋 횟수를 줄이면 오히려 **느려졌습니다.**
**redo 체크포인트가 쓰기를 늦추는 것이라면 두 결과를 모두 설명할 수 있어** 가장 유력한 후보로 봅니다.

> 🔴 **2026-08-18에 P5 실험으로 절반만 답을 찾았습니다**([결과](../../loadtest/results/session-spread-aws-2026-08-17/README.md)).
> 「**세션이 몇 개일 때부터 처리량이 더 늘지 않는가**」는 확인했습니다. **10세션부터입니다**(1세션일 때의 처리량은 최대치의 25%).
> 락 대기가 **29,999건 → 40건**으로 줄어든 것으로 설명됩니다.
>
> **하지만 이 항목의 질문에는 답하지 못했습니다.** 「처리량이 멈춘 **뒤에** 무엇이 막고 있는가」는 아직 모릅니다
> ([결과 §6](../../loadtest/results/session-spread-aws-2026-08-17/README.md)). 대신 후보가 하나 줄었습니다.
> 50세션에서는 락 대기가 이미 **1,060ms**까지 줄었으므로 락 대기는 원인이 아닙니다.

현재 관련 설정은 다음과 같습니다.

- `mysql/my.cnf` → **문자셋만** 설정
- `docker-compose.yml:41-42` → `--innodb-buffer-pool-size=2G`, `--innodb-sort-buffer-size=64M` **두 줄**
- 나머지는 모두 MySQL 8 기본값. `innodb_redo_log_capacity` · `innodb_io_capacity` ·
  `innodb_flush_method`도 기본값입니다.

**하지 않는 이유**: **쓰기 성능을 다루는 다섯 번째 실험이기 때문입니다.**
[`project-destination-and-exit-criteria.md §4`](../decisions/project-destination-and-exit-criteria.md)에서
쓰기 실험은 이미 네 번 했고, 다섯 번째는 얻는 것이 적고 읽는 사람도 따라오기 어려워 하지 않기로 했습니다.

**다시 시작할 조건**: **프로젝트 목표를 먼저 다시 정해야 합니다.** 사실상 하지 않습니다.

**이 항목에서는 측정하지 않고 아래 설명만 남깁니다.** 면접에서 «처리량이 더 늘지 않는 원인이 무엇인가요?»라고 물으면 이렇게 답합니다.

> "아직 밝히지 못했지만 후보는 좁혔습니다. 여러 세션에서는 fsync를 줄여도 1.03배에 그쳤고
> 커밋 횟수를 줄이면 오히려 느려졌습니다. redo 체크포인트가 쓰기를 늦춘다면 두 결과를 모두 설명할 수 있어 유력한 후보로 봅니다.
> 이미 네 번 실험했고 추가로 얻을 것이 적다고 판단해 다섯 번째 실험은 하지 않았습니다."

**«모른다»로 끝내지 않고 어디까지 확인했고 왜 멈췄는지 설명할 수 있습니다. E4에서 요구하는 것도 이 내용입니다.**

---

## P5. 🔴 `joint_coordinates`를 저장만 하고 읽지 않습니다

**문제**: 프레임마다 2.3KB JSON을 저장하지만 **읽는 코드가 없습니다.**

| | |
|---|---|
| 쓰기 | [`PoseDataService.java:42`](../../backend/src/main/java/com/shadowfit/service/exercise/PoseDataService.java) INSERT · `:221` gRPC 수신. 프레임마다 실행 |
| 읽기 | [`PoseFrameProjection.java:18`](../../backend/src/main/java/com/shadowfit/dto/report/PoseFrameProjection.java)에 `jointCoordinates`를 싣지 않는 방침을 유지한다고 적혀 있음 |
| API 응답 | **없음.** report DTO에 좌표 필드가 없음 |

그런데 [`SessionAnalysisCalculator.java:156`](../../backend/src/main/java/com/shadowfit/service/report/SessionAnalysisCalculator.java)에는 용도가 적혀 있습니다.

> *"이 선택은 두 가지를 결정한다: 리포트의 `timeStamp`, 그리고 그 프레임의 **`jointCoordinates`(= 앱이 그릴 자세)**"*

**용도는 정했지만 조회하는 쿼리도 응답 필드도 없습니다.** 1억 행 규모로 저장한 데이터가 **한 번도 읽히지 않고 `DROP PARTITION`으로 지워집니다.**

⚠️ Java 코드를 모두 grep한 결과입니다(2026-08-11). 네이티브 쿼리 등 다른 경로가 있으면 고쳐야 합니다.

### 좌표를 쓰는 기능은 세 단계로 나뉩니다

| 단계 | 내용 | JSON 안을 검색해야 하나? |
|---|---|:--:|
| **Tier 0** ⭐ | **worst rep의 자세를 앱에 그리기.** 대표 프레임을 고르는 코드(`pickRepresentative`)와 근거는 **이미 있습니다.** ~~없는 것은 «고른 1프레임의 JSON을 꺼내는 쿼리 하나 + 응답 필드 하나»~~ → 🔄 **2026-09-19 정정: 이미 있습니다.** `PoseDataRepository.findJointCoordinatesById` + `WorstSectionDto.jointCoordinates`. 이 표가 오래된 내용이었고, P5에 남아 있던 문제는 «JSON 안의 값으로 계산하는 쿼리가 0개»인 점이었습니다 → [`pose-json-backfill-query.md`](../decisions/pose-json-backfill-query.md)에서 해결(§7) | ❌ PK로 한 행 조회 |
| **Tier 1** | rep 재생(애니메이션) · 기준 자세와 겹쳐 보기 · **과거 세션 다시 채점(backfill)** | ❌ 전체 읽기 |
| **Tier 2** | 여러 세션 집계(«무릎이 무너진 프레임 비율», 데이터 품질) · 코호트 분석 | ✅ |

- **Tier 0은 projection 방침을 바꾸지 않습니다.** 전체를 읽을 때는 여전히 좌표를 빼고, 고른 1프레임의 좌표만 따로 읽습니다.
- **Tier 2는 하지 않습니다.** [`realmysql-experiments.md §217`](../../docs/portfolio/realmysql-experiments.md)에서
  JSON 안의 값으로 검색할 일이 없어 하지 않기로 했고, 이 판단은 지금도 맞습니다.
  필요해지더라도 MySQL의 generated column + 인덱스로 할 수 있으므로 **DB 엔진 선택과는 관계없습니다**
  ([`../decisions/mysql-vs-postgresql.md §3`](../decisions/mysql-vs-postgresql.md)).

### 지금 하지 않는 이유

Tier 0은 쿼리와 필드를 하나씩 추가하면 되므로 **비용은 적습니다.**

지금은 **새로 측정하기보다 정리할 때**이고, 새 기능은
[`project-destination-and-exit-criteria.md §4`](../decisions/project-destination-and-exit-criteria.md)에서 프로젝트 목표가 아니라고 정했기 때문에 미룹니다.

🔶 **다만 Tier 0은 기능 수를 늘리는 일과 다릅니다.** 새 기능이 아니라 **이미 설계한 기능을 끝내는 일**입니다.
§2의 «동작하는 앱»과 E1에도 도움이 되고, **이 프로젝트에서 화면으로 보여 줄 수 있는 거의 유일한 차별점**입니다.
(§2에서 지적한 문제도 «앱 화면으로는 아무것도 보이지 않는다»였습니다.)
그래서 §4만 보고 제외하지 않고 **사용자가 판단하도록 남깁니다**([[feedback_user_decides_not_claude]]).

**다시 시작할 조건**(둘 중 하나):
1. E1(시연 전체 과정)을 통과한 뒤 화면으로 보여 줄 것이 필요하다고 판단할 때
2. *"이 좌표를 왜 저장하세요?"* 라는 질문에 답해야 할 때. 지금은 충분히 답하기 어렵습니다.

**추가로 얻는 것**: Tier 0을 만들면 **원본 좌표를 얼마나 보관할지 정할 근거가 생깁니다.** 지금은 쓰는 곳이 없어
TTL을 며칠로 할지 정할 근거가 없습니다.

---

## 시작 순서

```
P2 (시드 누락)          ── ❌ 오탐. 열 것이 없다
P5 (Tier 0 자세 그리기) ── 독립. 싸다. 판단만 남았다
P1 (재측정) ──▶ P3 (입장 제한)      ← 상한값의 근거가 P1 의 산출물
P4 (redo)  ── 안 연다. 문단으로 닫힘
P5-Tier2   ── 안 연다. 기존 미수행 결정 유지
```

**P4와 P5-Tier2는 이미 끝난 항목입니다**(이유를 문서에 남기는 것으로 마무리). **P2는 잘못 판단한 것으로 끝났습니다.**
실제로 남은 것은 **P5-Tier0**과 **P1→P3** 두 가지입니다.

---

## 결정 기록

- 2026-08-11: 4건을 보류로 기록했습니다. **P4는 하지 않는 것으로 사실상 끝냈습니다**(위 설명만 남김).
  P2는 버그라 보류 대상이 아니며 이슈를 등록해야 한다고 봤습니다. P3은 P1을 끝낸 뒤 진행합니다.
- 2026-08-11: **P5 추가.** `joint_coordinates`를 저장만 하고 읽지 않는 것을 발견했습니다. Tier 0/1/2로 나누고
  **Tier 2는 하지 않기로 한 기존 결정(realmysql §217)을 유지했습니다.** Tier 0은 비용이 아니라
  §4(프로젝트 목표) 때문에 보류하며 **사용자가 판단합니다.**
- 2026-08-12: **P2가 잘못된 판단이었음을 확인하고 끝냈습니다.** 초기 데이터는 `V2__seed_master_data.sql`에 `REPLACE INTO`로
  있었고, 처음에는 `INSERT INTO` 하나만 검색했습니다. `dev-seed.sql:11` 문장을
  고쳐야 한다는 의견도 철회했습니다(이 줄에서 V2 경로를 직접 안내함). 이슈는 올리지 않았습니다.
  함께 찾은 빈 디렉터리 `mysql/schema.sql`·`mysql/data.sql`은 삭제했습니다.
- 2026-10-02: **P5의 Tier 1은 하지 않습니다(사용자 확정).** 재생, 겹쳐 보기, 다시 채점을 하지 않기로 했으므로 좌표 원본은
  세션이 끝날 때까지만 필요합니다. Tier 0은 그사이 구현했습니다(대표 프레임을 PK로 조회). 남은 일은 이 한 프레임을
  원본의 TTL이 지난 뒤에도 보관하도록 옮기는 것입니다: [`../decisions/representative-frame-copy-and-raw-retention.md`](../decisions/representative-frame-copy-and-raw-retention.md).
