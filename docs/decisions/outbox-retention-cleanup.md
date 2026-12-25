# outbox_events 보존 정리: 무엇을, 어떻게, 얼마나 자주 지우나

작성일: 2026-09-23
상태: **결정·구현됨 (2026-11-19, §8 참고).** 아래 §0~§7은 결정 당시의 분석입니다. 무엇을 골랐고 무엇이 남았는지는 §8을 기준으로 봅니다.
관련 문서: [#793](https://github.com/Shadowfit/init/issues/793) · [`./outbox-reliable-messaging.md`](./outbox-reliable-messaging.md) §4-1-2 · [ADR 0001](../adr/0001-use-transactional-outbox-for-session-end-notification.md) · [`loadtest/results/delete-fragmentation-2026-08-09/`](../../loadtest/results/delete-fragmentation-2026-08-09/README.md)

> **2026-12-25 코드 기준 안내:** 결정 뒤에 세 가지가 달라졌습니다. 정리 작업에 ShedLock이 적용돼 서버가 둘 이상이어도 한 곳에서만 돕니다(`OutboxRetentionCleaner`). FAILED 누적 게이지(`shadowfit.outbox.failed`)와 관리자용 실패 목록·다시 보내기 API(`/admin/outbox`)도 생겼습니다. 아래에서 이것들이 없다고 한 부분은 작성 당시 내용입니다.

---

## 0. 한 줄 요약

07-29에 «주기 DELETE, SENT는 짧게·FAILED는 길게»로 정해 놓고 **정리를 부르는 코드를 만들지 않았습니다**(#793). 이 문서에서 새로 정할 것은 «지울까 말까»가 아니라, 07-29에 정하지 않은 다섯 가지입니다. 보존 기간 값, 지우는 쿼리의 모양, 인덱스, 다중 인스턴스, 관측. 그때 살피지 못한 위험도 하나 있습니다. **정리 DELETE가 발행기의 상태 전이(`markSent`)와 락으로 충돌할 수 있습니다**(§3, 추정·미측정).

---

## 1. 현재 사실 (main 731f2274)

| 항목 | 사실 | 근거 |
|---|---|---|
| 정리 메서드 | `deleteByStatusAndCreatedAtBefore(status, threshold)` — JPQL 벌크 DELETE, `LIMIT` 없음 | `OutboxEventRepository` |
| 호출처 | main 0 · test 0 | #793 |
| 상태 | `ENUM('PENDING','PROCESSING','SENT','FAILED')` | `V1__baseline.sql` outbox_events |
| PK | `id BIGINT AUTO_INCREMENT` | 같음 |
| 보조 인덱스 | `idx_outbox_dispatch (status, next_retry_at)` · `idx_outbox_report_dispatch (event_type, status, next_retry_at)` | V1, V21 |
| `created_at` 인덱스 | 없음 | 같음 |
| 발행기 선점 | `SELECT … WHERE status='PENDING' … ORDER BY id LIMIT n FOR UPDATE SKIP LOCKED`, 회수분은 `status='PROCESSING' AND lock_expires_at <= now` | `lockPendingBatch`, `lockStaleProcessingBatch` |
| SENT 전이 | `UPDATE … SET status=SENT … WHERE id=? AND locked_by=? AND status=PROCESSING` — `next_retry_at`은 그대로 둠 | `markSent` |
| 격리 수준 | 설정 없음 → MySQL 기본 REPEATABLE READ | `application.yml`에 isolation 항목 없음 |
| SENT 행을 다시 읽는 코드 | **없습니다.** 중복 적재 가드(`existsByAggregateIdAndEventTypeAndStatusIn`)는 PENDING·PROCESSING만 봅니다 | `ExerciseAnalysisService.enqueueReattachForWorker` |
| FAILED 관측 | 카운터(`shadowfit.outbox.dispatch{outcome}`)라 행을 지워도 지표는 바뀌지 않습니다. 게이지는 PENDING만(`countByStatus(PENDING)`) | `SessionMetrics`, `OutboxPublisher` |
| 스케줄러 중복 실행 방지 | 없음(ShedLock 미도입). 지금은 단일 인스턴스 | `outbox-reliable-messaging.md` §4-2 ⑦ |
| 운영 DB | 없습니다. 배포 호스트가 없어 «첫 실행 때 쌓인 양»은 로컬·측정 환경에만 있습니다 | [`tasks/24-semester2-plan.md`](../tasks/24-semester2-plan.md) OP-02 «배포 호스트 없어 막힘» |

**지워도 기능에 문제가 없다는 점은 확인했습니다.** 남은 질문은 모두 «어떻게 지우나»입니다.

### 1-1. 얼마나 쌓이나 (가정으로 계산)

- 가정: DAU 1,000 × 1.5세션/일 = 1,500세션/일(`ai-sticky-routing.md`에서 쓰는 가정).
- 세션당 행: `STOP_ANALYSIS` 1 + `SESSION_COMPLETED` 최대 1(모임 소속일 때) → 최대 3,000행/일. 여기에 알림 푸시(기기 등록 회원의 재촉·응원)와 주간 리포트(회원·주당 최대 1)가 더해집니다. 둘은 사용 패턴 가정이 없어 **세지 않았습니다**.
- 행 크기: 약 108 B/행(파편화 실측 때 쓴 이 표의 행 모양, 인덱스 제외).
- 그러면 정리가 없을 때 1년 ≈ 110만 행 ≈ 120 MB(데이터만).

**크기 자체는 급하지 않습니다.** 그래서 크기를 이 일을 시작하는 이유로 삼지 않습니다. 이유는 둘입니다. (1) 07-29 결정과 ADR 0001에는 «돈다»고 적혀 있는데 실제로는 돌지 않습니다. (2) 정리를 켜는 순간 생기는 락 상호작용(§3)은 표 크기와 관계없이 생길 수 있습니다.

---

## 2. 분기 A. 보존 모델: 무엇을 남기나

| 후보 | 내용 | 장점 | 단점 |
|---|---|---|---|
| **A1** 현 결정 | SENT는 짧게, FAILED는 길게, 둘 다 주기 DELETE | 07-29 결정 그대로. 새 표 없음 | FAILED가 섞여 남으므로 중간중간 빈 곳이 생깁니다 → 크기가 한 번 +24% 늘어남(실측, 누적 없음) |
| A2 발송 즉시 삭제 | `markSent`를 UPDATE 대신 DELETE로. FAILED만 남음 | 정리 스케줄러가 SENT에는 필요 없습니다. 표가 늘 «처리 중인 것 + 실패» 크기 | SENT 이력이 없습니다. 07-29에 «실패 조사 시 이력이 없다»로 기각. 다만 **FAILED는 남으므로 그 기각 이유가 SENT에도 해당하는지는 다시 볼 수 있습니다.** SENT 이력이 어떤 질문에 필요한지(«이 세션에 STOP이 갔나?») 적힌 곳이 없습니다 |
| A3 파티션 + DROP | `created_at` 기준 월 파티션, 오래된 달 DROP | DELETE가 없습니다. `pose_data`에서 검증된 패턴(DROP이 DELETE의 625배) | PK를 `(id, created_at)`로 바꿔야 합니다. SENT·FAILED 보존 기간이 다르면 한 파티션을 통째로 지울 수 없습니다 → FAILED를 먼저 옮기거나 SENT도 FAILED만큼 보관해야 합니다. 07-29에 정한 전환 조건 «누적이 관측되면»도 충족되지 않았습니다 |
| A4 FAILED를 별도 표로 | 최종 FAILED를 `outbox_dead_letters`로 옮기고 본 표는 SENT만 FIFO로 지움 | 본 표 삭제가 순수 FIFO → 실측상 파편화 누적 0, 크기 증가도 없음 | 표와 이동 로직이 하나씩 늡니다. 줄어드는 것이 한 번의 +24%뿐이라 비용에 비해 이득이 작습니다 |

**추천: A1 유지.** 크기는 한 번 늘고 나서 더 늘지 않고(빈 곳이 20배 많아도 같음), 이 표는 작습니다. A2는 SENT 이력이 어디에 필요한지 적혀 있지 않아 기각 이유를 다시 확인할 만하지만, 확인하지 않고 결정을 바꿀 근거는 없습니다.

---

## 3. 분기 C: 지우는 쿼리의 모양 (이 문서의 핵심)

### 3-1. 왜 지금 메서드를 그대로 쓰면 안 되나

1. **`LIMIT`이 없습니다.** 처음 켜면 쌓인 행 전체를 문장 하나로 지웁니다. 트랜잭션이 길어지고 undo가 늘며, 복제가 있으면 그만큼 한꺼번에 지연됩니다.
2. **락 범위가 발행기와 겹칠 수 있습니다 (추정, 미측정).** 조건 `status='SENT' AND created_at < ?`에 맞는 인덱스가 없어 `idx_outbox_dispatch`의 첫 열 `status`만 쓸 것으로 보입니다(EXPLAIN 안 함). REPEATABLE READ에서 DELETE는 훑은 인덱스 레코드와 그 사이 간격에 next-key 락을 겁니다. 그런데 발행기의 `markSent`는 PROCESSING 행을 SENT로 바꾸면서 **같은 `(status='SENT', next_retry_at)` 구간에 새 인덱스 항목을 넣습니다**(`next_retry_at`을 그대로 두므로 첫 송신 성공분은 NULL, 재시도분은 과거 시각). 그 구간이 정리 DELETE의 간격 락 안이면 `markSent`가 DELETE가 끝날 때까지 기다립니다. 발행기는 한 스레드에서 순차로 도므로 한 건이 막히면 tick 전체가 밀리고, 종료 통보(`STOP_ANALYSIS`)가 늦어집니다.

두 번째 문제는 표 크기와 관계없이 생길 수 있으므로 시작하기 전에 재야 합니다(§6 M1).

### 3-2. 후보

| 후보 | 쿼리 모양 | 락이 걸리는 곳 | 장점 | 단점 |
|---|---|---|---|---|
| C1 현 메서드 | `DELETE WHERE status=? AND created_at<?` (벌크) | `status` 인덱스의 SENT 구간 전체 + 간격 | 코드 0줄 | §3-1의 두 문제 그대로 |
| C2 LIMIT 반복 | 네이티브 `DELETE … WHERE status=? AND created_at<? ORDER BY id LIMIT n`을 0건 될 때까지 | C1과 같은 인덱스, 문장당 n행 | 트랜잭션이 짧아짐 | 락이 걸리는 **구간**은 C1과 같습니다(SENT 구간). 문장이 짧아질 뿐 `markSent`와 겹치는 문제는 남습니다 |
| **C3** PK 순회 | 가장 오래된 쪽부터 PK 순서로 n행씩 봅니다. ① `SELECT id, created_at … WHERE id > :cursor ORDER BY id LIMIT n` ② 그 구간에서 `DELETE … WHERE id BETWEEN :from AND :to AND status = ? AND created_at < ?` ③ 구간의 가장 이른 `created_at`이 기준 시각을 넘으면 멈춥니다. `created_at` 인덱스는 필요 없습니다 | PK의 오래된 구간만. 새로 SENT가 되는 행은 id가 크므로 락이 걸리지 않음 | `markSent`와 구간이 겹치지 않음(가설). 인덱스 추가 불필요 | 쿼리 2개와 커서가 필요합니다. `id`와 `created_at`이 대체로 같이 커진다는 전제(AUTO_INCREMENT + `DEFAULT CURRENT_TIMESTAMP`)가 필요합니다. 늦게 커밋한 트랜잭션 때문에 경계에서 몇 행이 한 주기 늦게 지워질 수 있습니다(문제없음). 오래 남는 FAILED가 앞쪽에 쌓이면 매 주기 그 구간을 다시 읽습니다 → 커서를 저장해 «지난번 멈춘 곳»부터 시작할지 정해야 합니다 |

**추천: C3.** 락이 걸리는 구간을 «새로 쓰는 곳»과 분리하는 유일한 안입니다. 단 «겹치지 않는다»는 가설이라 M1로 확인합니다.

### 3-3. 배치 크기 n

**값을 정하지 않습니다.** 근거 없는 숫자는 적지 않는 것이 원칙입니다. 다만 값을 정할 조건은 있습니다. 발행기 tick이 1초이고 한 스레드에서 순차로 돕니다. 그러면 «배치 하나의 락 보유 시간이 tick보다 충분히 짧아야 한다»가 상한 조건입니다. n은 M1에서 n별 문장 시간을 재고 그 조건을 만족하는 가장 큰 값으로 정합니다.

---

## 4. 분기 D: 인덱스

| 후보 | 장점 | 단점 |
|---|---|---|
| **D1** 추가 없음 (C3와 함께) | 쓰기 비용 0 | C1·C2를 고르면 쓸 수 없음 |
| D2 `(status, created_at)` 추가 | C1·C2의 조건에 맞음 | **07-29에 같은 구성으로 실패한 적이 있습니다.** 첫 열이 `status`인 인덱스가 둘이 되자 옵티마이저가 구분하지 못하고 양쪽 다 `status` 프리픽스만 썼습니다(key_len 1, filtered 33~40%). 하나를 지우자 정상으로 돌아왔습니다(V1 주석). 첫 열이 같은 인덱스를 다시 추가하면 발행기 쿼리가 또 느려질 수 있습니다 |
| D3 `(created_at)` 단독 | 첫 열이 달라 D2의 문제는 없음 | 모든 INSERT에 인덱스 쓰기 1회. C3면 필요 없음 |

**추천: D1.** D2는 이 표에서 이미 한 번 문제가 생긴 것을 실측으로 확인한 방식입니다.

---

## 5. 분기 B·E·F: 값·실행·관측

### 5-1. B 보존 기간 (값은 사용자가 정합니다)

07-29 문서의 7일·90일은 «예:»로 적힌 값입니다. **여기서도 값을 추천하지 않습니다.** 대신 값을 정할 기준 후보를 적습니다.

| 상태 | 기능상 최소 | 값을 정할 기준 후보 |
|---|---|---|
| SENT | **0** — SENT 행을 다시 읽는 코드가 없다(§1) | (a) 앱 로그 보존 기간 — SENT 행의 쓸모는 `correlation_id`로 로그와 잇는 것인데, 로그가 먼저 사라지면 행만 남아도 이을 곳이 없습니다 (b) 백업 주기 — 복구 뒤 대조용 (c) A2로 가서 0 |
| FAILED | 사람이 확인할 때까지 | (a) 시간 TTL (b) 시간 대신 «확인함» 표시 뒤 삭제 — 지금은 확인 절차도 화면도 없다 (c) 무기한 + 누적 게이지로 알람 |

⚠️ 이 프로젝트는 로그 보존 기간을 정하지 않았습니다(stdout). (a)를 고르면 그것부터 정해야 합니다.

### 5-2. E 다중 인스턴스

| 후보 | 내용 | 판단 |
|---|---|---|
| **E1** 그대로 둠 | DELETE는 멱등이라 두 인스턴스가 같이 돌아도 결과는 같습니다. 경합만 생깁니다 | 지금은 단일 인스턴스라 비용 0 |
| E2 ShedLock | 스케줄러 3개(타임아웃·파티션·고아 감시)와 함께 도입 | 07-29에 «T3 별도 카드»로 분리한 작업입니다. 정리 하나 때문에 앞당길 이유는 없습니다 |
| E3 `GET_LOCK()` | MySQL 명명 락 | 의존성 없이 되지만 스케줄러마다 따로 만들어야 합니다 |

**추천: E1.** 다중 인스턴스로 갈 때 E2 카드와 같이 봅니다.

### 5-3. F 관측

- 지운 건수를 카운터로(`shadowfit.outbox.cleanup.deleted{status}`). 한 번에 몇 건이 지워지는지 보여야 배치 반복이 끝나는지 알 수 있습니다.
- FAILED 누적 게이지(`countByStatus(FAILED)`)를 추가할지. `idx_outbox_dispatch`의 `status` 프리픽스로 세므로 부담이 작습니다. 07-29 문서의 «FAILED가 꾸준히 쌓이면 그 자체가 알람»을 실제로 볼 방법이 지금은 없습니다(카운터는 발생 수라 «지금 몇 건 남아 있나»를 모릅니다).

---

## 6. 측정 설계 (착수 전)

로컬 PC(i3-6100)에서 잰 절대 시간은 쓸 수 없습니다. 아래는 **같은 PC에서 조건끼리 비교한 상대값**만 봅니다. 조건마다 버리는 측정 1회 + 반복 3회 이상, 순서는 라틴 방격으로 정합니다.

| ID | 질문 | 방법 | 지표 |
|---|---|---|---|
| M0 | 각 DELETE 모양이 무슨 인덱스를 쓰나 | C1·C2·C3의 `EXPLAIN` / `EXPLAIN ANALYZE` | type·key·key_len·rows |
| **M1** | 정리 DELETE가 `markSent`를 막나 (§3-1 가설) | SENT 20만 행 + FAILED 섞은 데이터(파편화 실측과 같은 행 모양)를 넣고, 발행기에 일정한 부하를 주면서 C1·C2·C3를 돌립니다. 대조군은 정리 없음 | `performance_schema.data_lock_waits`에서 `markSent` 대기 건수·시간, `shadowfit.outbox.lag` p99, `Innodb_row_lock_time` 증분 |
| M2 | 배치 크기 n의 상한 | C3에서 n을 바꿔 가며 문장 시간 | 문장 시간 vs tick 1초 |
| M3 | 첫 실행 비용 | 1년치 추정(110만 행)을 넣고 C3로 처음 돌립니다 | 총 시간, 복제 측정 스크립트가 있으면 레플리카 지연 |

**판정 기준은 결과를 보고 정합니다.** 대조군(정리 없음)을 반복했을 때의 차이를 오차로 보고, 그보다 큰 차이만 효과로 봅니다(파편화 실측 때와 같은 방식).

M1이 «C3도 막힌다»로 나오면 §3 추천을 철회합니다. «C1도 막지 않는다»로 나오면 C1·C2와의 차이가 트랜잭션 길이뿐이라 C2로 충분할 수 있습니다.

---

## 7. 추천 묶음 (결정 아님)

| 분기 | 추천 | 확인 조건 |
|---|---|---|
| A 보존 모델 | A1 유지 | — |
| B 보존 기간 | **사용자 결정** (값을 정할 기준부터) | 로그 보존 기간이 정해져 있는지 |
| C 쿼리 모양 | C3 PK 범위 배치 | M1 |
| D 인덱스 | D1 추가 없음 | M0 |
| E 다중 인스턴스 | E1 그대로 둠 | 다중 인스턴스 전환 시 재검토 |
| F 관측 | 삭제 카운터 + FAILED 게이지 | — |
| 배치 크기 | 값 없음, M2로 유도 | M2 |

구현 규모(추정): 스케줄러 1개, 리포지토리 네이티브 쿼리 2개(상한 id·범위 DELETE), 설정값 2~3개, race 프로파일 테스트 1개(기준 시각 이전 SENT만 지워지는지, PENDING·PROCESSING은 절대 지워지지 않는지, 반복이 끝나는지). 마이그레이션 없음.

## 8. 결정 로그

- 2026-09-23: 신설. #793의 «정할 것» 다섯 개를 나눠 적고, 락 충돌 가설(§3-1)과 측정 설계(§6)를 더했습니다. 결정 없음.
- 2026-11-19: **결정·구현.** 사용자 확인으로 아래를 골랐고 `OutboxRetentionCleaner`로 main에 들어갔습니다.
  - 보존 모델 **A1 유지** — SENT는 짧게, FAILED는 길게, 둘 다 주기 DELETE.
  - 보존 기간 **SENT 7일 · FAILED 90일** (`outbox.retention.sent-days` · `failed-days`).
  - 쿼리 모양 **C3 (PK 순회)** — 가장 오래된 쪽부터 id 커서로 n행씩 지웁니다. 배치 크기는 **잠정 200** (`outbox.retention.batch-size`).
  - 실행 — 기본 켜짐(`outbox.retention.enabled`), 초기 지연 5분 · 주기 60분. 설정값이 0 이하면 기동 때 실패합니다.
  - 관측 — 정리 결과를 카운터로 남깁니다(SessionMetrics).
  - **남은 것**: §6의 M1(정리 DELETE ↔ 발행기 락 상호작용, §3-1의 «추정, 미측정» 가설)은 **재지 않았습니다.** 배치 크기 200도 그 측정 전의 잠정값입니다. 운영 DB가 없어 «첫 실행 때 쌓인 양»도 모릅니다. 다중 인스턴스(§5-2)는 여전히 ShedLock 없이 단일 인스턴스 전제입니다.
