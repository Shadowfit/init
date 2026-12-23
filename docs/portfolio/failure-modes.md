# 실패 모드 카탈로그 (Failure Mode Catalog)

작성일: 2026-06-08 · 전체 대조: 2026-10-02 · **부분 대조: 2026-12-23** (10-02 판의 갭과 그 뒤 바뀐 행만 main 코드·이슈와 다시 대조 — 어느 행인지는 [§14](#14-정직-캐비엇))
상태: 코드 확인분 + 점검 대상 구분. 무엇이 뒤집혔는지는 [§13 변경 이력](#13-변경-이력)
관련: [`portfolio-narrative.md`](./portfolio-narrative.md)(헤드라인=세션 정합성), [`outbox-reliable-messaging.md`](../decisions/outbox-reliable-messaging.md), [`ai-channel-pool-hardening.md`](../decisions/ai-channel-pool-hardening.md), [`realmysql-experiments.md`](./realmysql-experiments.md)

> 목적: "happy-path 동작"이 아니라 **"이게 어떻게 깨지나 + 얼마나 번지나(blast radius) + 어떻게 알아채나 + 지금 막고 있나 / 갭은 뭔가"** 를 컴포넌트별로 박제한다.
>
> 🔴 **이 문서는 2026-08-13 이후 10월까지 안 고쳐졌고, 그 사이 「🔴 없음」이던 행 대부분이 구현·실측으로 닫혔다.** 06-08 판은 E1(통보 유실)·S3(deadline 없음)·I2(멱등키 없음)를 갭으로 적고 있었는데 셋 다 이미 고쳐진 뒤였다 — 다 만든 것을 안 만든 것처럼 적고 있었다([`portfolio-narrative.md` §1](./portfolio-narrative.md) 이 08-07 에 같은 드리프트를 한 번 잡았다). 반대로 그 사이 **새로 드러난 실패 모드**(AI 워커 사망·검출기 풀 소진·멱등 키가 만든 데드락)는 한 줄도 없었다.
>
> 2026-12-23 에는 10-02 판이 «남은 갭» 으로 적은 이슈가 모두 닫혀 있어, 그 행들을 다시 고쳤다.

## 표기

- **Blast radius**: 🟢 세션/사용자 1개 · 🟡 다수 세션 · 🔴 전역(인스턴스/서비스)
- **상태**: ✅ 완화됨 · 🔶 부분 · 🔴 갭(미완화)
- **확인**: 코드 확인분은 `file` 표기, 미확인은 *(점검 필요)*

---

## 1. 세션 시작 — `startAnalysis` (Spring DB read → gRPC StartAnalysis, @Async)

| ID | 실패 모드 | 트리거 | Blast | 감지 | 현재 완화 | 갭/보강 |
|---|---|---|---|---|---|---|
| S1 | StartAnalysis gRPC 실패 | FastAPI down/네트워크 | 🟢 | 🟢 `shadowfit.session.transitions{FAILED, grpc-error}` | ✅ `onError` 에서 세션을 **즉시 FAILED** 로 닫고 AI 에도 통보(`notifyAi=true`, 응답만 유실됐을 수 있어서) (`ExerciseAnalysisService`). 호출 자체는 **afterCommit** 뒤로 미뤄 커밋 전 경합을 막는다 | 자동 재시도는 없다 — 사용자가 다시 시작한다 |
| S2 | reference 비어있음 | 기준 좌표 미추출 | 🟡 그 종목의 모든 세션 | AI `WARNING` 로그. 추출 실패 자체는 관리자 화면에 뜬다(§7 Y1) | 🔴 AI 는 경고만 찍고 **sync_rate 0 으로 진행**한다(`exercise_servicer.py` `StartAnalysis`). 런지는 싱크로율을 안 매기므로 해당 없다. 다만 재추출이 실패하거나 좌표가 0개면 **기존 기준을 지우지 않아**(`PoseDataService`) 쓰던 종목이 갑자기 비는 길은 막혔다 | **시작 전 검증(기준 없으면 거부)** 은 Spring 시작 경로에서 못 찾았다 — 06-08 갭 그대로 |
| S3 | AI hang 으로 무응답 | FastAPI hang | 🟢 | 🟢 서킷 상태(`/actuator/health`) | ✅ 제어 호출 전부 **deadline 5초** → `DEADLINE_EXCEEDED` 가 서킷에 실패로 집계 | 5초는 실측으로 튜닝한 값이 아니라 보수적 기본값(코드 주석 코드) |
| S4 | 서킷이 엉뚱하게 열리거나 안 열림 | 워커 1개 hang / 잘못 켠 종목 | 🟡 | 🟢 워커별 서킷 | ✅ **워커별 서킷**(`aiServer-N`, #556) — 합산이면 1/3 hang 이 실패율 33%로 임계 50% 아래라 영원히 안 열렸다. `INVALID_ARGUMENT` 는 건강 신호가 아니라 **집계에서 제외**(코드, #147) | — |
| S5 | ~~검출기 풀 소진을 Spring 이 못 읽는다~~ | — | — | — | ✅ **실패 모드 자체가 없어졌다.** 먼저 AI 가 `RESOURCE_EXHAUSTED` 로 abort 해 S1 경로로 즉시 FAILED 가 되게 고쳤고([#798](https://github.com/Shadowfit/init/issues/798)), 2026-12 에 사진 경로와 검출기 풀을 걷어내 «풀 소진» 이 사라졌다([#1127](https://github.com/Shadowfit/init/pull/1127), ADR-0014) | 이제 상한은 CPU 다 — §10 P3 |
| S6 | 분석기 없는 종목으로 시작 | 관리자가 미지원 종목 활성화 | 🟢 | AI `ERROR` 로그 | ✅ AI 가 `INVALID_ARGUMENT` 로 abort → S1 경로로 즉시 FAILED (#147). 예전엔 스쿼트 분석기가 돌아 **조용히 틀린 점수**가 나왔다 | — |

## 2. 라이브 적재 — `SavePoseDataBatch` (FastAPI → Spring → batch INSERT)

| ID | 실패 모드 | 트리거 | Blast | 감지 | 현재 완화 | 갭/보강 |
|---|---|---|---|---|---|---|
| I1 | 배치 실패(전체) | 제약 위반·커넥션 끊김·데드락 | 🟢 | gRPC 상태코드(Spring 로그·AI 재전송 로그). 값이 이상한 배치는 `shadowfit.pose.batch.invalid` | ✅ 배치 하나가 **한 트랜잭션·multi-row INSERT 한 방**(`PoseDataService`·코드)이라 부분 커밋이 없다. 실패하면 AI 가 **3회 재전송**(1s→3s)하되, Spring 이 갈라준 상태코드로 «다시 던질 실패»(`ABORTED`·`UNAVAILABLE`…)와 «영구 실패»(`NOT_FOUND`·`INVALID_ARGUMENT`…)를 나눈다(`spring_client.py`, #188·#209) | 3회를 다 쓰면 rep 하나 분량이 사라지고 AI `ERROR` 로그만 남는다 |
| I2 | 중복 배치 적재 | FastAPI 재전송 | 🟢 | — | ✅ `uk_pose_event`(V6) + `ON DUPLICATE KEY UPDATE` 무동작(`PoseDataService`, #188) | — |
| I2b | **멱등 키가 데드락을 만든다** | 같은 배치의 동시 재전송 | 🟢 | 🟢 `shadowfit.pose.batch.deadlock.retries{retried·recovered·exhausted}` | ✅ gRPC 핸들러(트랜잭션 밖)에서 **최대 5회 재시도**(`ExerciseGrpcService`·코드). 값은 실측 — 동시성 16 에서 잔여 실패 상한 3 = 8.0% · 4 = 5.9% · **5 = 2.5%**([결과](../../loadtest/results/r276-ceiling-rank-aws-2026-08-26/)). 소진되면 `ABORTED` 로 돌려 I1 의 AI 재전송이 한 겹 더 받는다 | 근본 처방도 들어갔다 — `savePoseDataBatch` 를 **READ COMMITTED** 로 낮췄다(PR [#819](https://github.com/Shadowfit/init/pull/819), 2026-11-07, [#276](https://github.com/Shadowfit/init/issues/276) 닫힘). 재시도는 안전망으로 남아 있다. 왼쪽 실패율은 **낮추기 전** 값이다. 두 겹이 다 소진된 뒤의 실사용 영향은 안 쟀다 |
| I3 | 적재 폭주 → 풀/버퍼풀 압박 | 고빈도 프레임·동시 세션↑ | 🟡 *(하향)* | 🟢 **`hikaricp_*` 시계열**(2026-08-08) | 🟢 배치 INSERT + **다운샘플 R=5** | Spring 수신은 **콜백 스레드 7개로 상한**을 걸었다(`GrpcServerExecutorConfig`, #598 — 커넥션 풀 15 에서 유도). 넘치면 거절하지 않고 큐에서 기다리며 **큐 길이에는 상한이 없다**. 앱→AI 좌표 묶음은 순서(`OUT_OF_ORDER`)와 세션당 속도(`RATE_LIMITED`)를 서버가 검사한다. 유실 감지·재전송은 넣지 않기로 했다([#643](https://github.com/Shadowfit/init/issues/643), 여러 프레임으로 rep 을 판정해 몇 장 빠져도 견딘다). ⚠️ 아래 I3-note |
| I4 | 포기당한 요청을 끝까지 처리 | 클라이언트 deadline 만료 | 🟡 부하가 걸릴수록 커진다 | 로그(`CANCELLED`) | ✅ 핸들러 진입 시(`ExerciseGrpcService`)와 쓰기 직전(`CallCancellation`) 두 곳에서 취소를 본다 (#206) | — |

> **I3-note (2026-08-08 실측 반영)** — 이 행은 세 칸이 다 바뀌었고, 그 근거가 [풀 사이징 격자 실험](../../loadtest/results/pool-cliff-2026-08-08/)이다.
>
> - **감지 🔴→🟢**: `hikaricp_connections_pending`·`_active`·`_acquire_seconds_max`·`_timeout_total` 을 시계열로 본다([`monitoring/README.md`](../../monitoring/README.md)). 실험에서 실제로 이 네 개가 답을 줬다
> - **Blast 🔴→🟡**: c=100 부하에서 **풀이 포화돼도(pool=5 구간에서 `pending` 95) `timeout_total` 은 0 이었다** — 커넥션당 작업이 짧아(5행 INSERT) 30초 한도에 안 걸린다. **포화 ≠ 붕괴.**
>   🔴 **단 이 행의 근거는 약하다** (2026-08-08 재검증). 초판에 적었던 *"`pending` 96, 대기 7.28초"* 는 **다른 구간(R=25 대조군·v1)의 값**을 인용한 것이었다. 게다가 스크레이프 간격이 **15초**인데 판 하나가 **약 10초**라, `c100-pool20` 판은 창 안에 **샘플이 0개**다. 즉 **게이지를 판별로 귀속시킬 수 없다** — "포화였다"는 방향만 신뢰하고 수치는 인용하지 않는 게 맞다. 경위: [결과 README §5](../../loadtest/results/pool-cliff-2026-08-08/README.md)
> - **완화 🔶→🟡**: 다운샘플 R=5 가 배치당 25행 → 5행으로 줄이면서 **풀이 병목에서 빠졌다** — `pool=20` 은 20개 중 2~3개만 쓰고(대기 0) `pool=5` 는 포화인데(95 대기) 처리량이 같다.
>   🔴 **어디로 옮겨갔는지는 모른다** (2026-08-08 재검증). 초판은 *"백엔드 CPU 로(백엔드 p90 128% vs MySQL 53%)"* 라고 적었는데 **두 수치 다 커밋된 원본에 없다** — MySQL 지표는 아예 수집되지 않았고(`metrics/` 10종 전부 백엔드), 스윕 중 백엔드 `system_cpu` 는 **0.51~0.56** 으로 포화가 아니었다. **철회한다.**
>
> ⚠️ **그래서 이 행의 갭도 성격이 바뀐다.** "커넥션풀 한도"는 **초당 ~205건 수준에서는** 레버가 아니다(pool 5~20 동급). ✅ **폭주가 아플 자리는 같은 날 저녁에 특정됐다 — DB 의 커밋 `fsync`** ([`../../loadtest/results/ceiling-fsync-2026-08-08/`](../../loadtest/results/ceiling-fsync-2026-08-08/)). 풀도 CPU 도 부하기도 아니었다(`--connections` 1→16 무변화, 세 박스 CPU 유휴). 내구성 설정만 바꿔 231.6 → 803.1 RPS.
>
> 🔴 **2026-08-09 재정정 — 그 특정도 조건부였다** ([`../../loadtest/results/commit-count-2026-08-09/`](../../loadtest/results/commit-count-2026-08-09/), [#166](https://github.com/Shadowfit/init/issues/166)). 위 측정은 **모든 부하가 한 세션으로 가는** 페이로드였다. 다세션으로 바꾸면 내구성 완화 효과가 **1.03배**로 사라지고 처리량은 220 → 649 RPS 다. **즉 «폭주가 아플 자리» 는 fsync 가 아니다** — 다세션·기본 내구성에서 아픈 자리는 **커넥션 풀**로 나타났다(`pool=5` 가 plateau 의 **69%**). 이 행이 지적한 «풀 한도» 갭이 오히려 되살아난다.
>
> **그래서 이 행의 실패 모드가 분명해진다**: 폭주하면 **처리량은 ~230 에서 안 늘고 지연만 선형으로 길어진다**(c/RPS=지연이 정확히 성립). 죽지는 않는다(timeout 0) — **느려질 뿐이다.** 백프레셔·rate limit 이 없다는 사실은 그대로 유효하고, **없으면 큐만 길어진다**는 게 이제 실측으로 뒷받침된다.
> 🔴 **버퍼풀 사이징(§④)의 근거가 사라졌다는 판정도 되돌린다** — *"MySQL 이 놀고 있었다"* 는 **수집한 적 없는 지표로 내린 결론**이었다.
>
> 📌 **2026-10-02 추기** — 위 「~230」·「649」는 그 시점의 값이다. 그 뒤 P5(2026-08-18)가 plateau 가 10세션에서 붙는다는 것(266 → 1,013 RPS)과 기제(락 대기 29,999 → 40)를 냈다. 최신 수치와 조건은 [`one-pager.md`](./one-pager.md) 핵심 3 의 「쓰기 천장」 행이 정본이다. **이 행의 실패 모드(폭주하면 죽지 않고 지연이 길어진다)는 그대로다.**
>
> 📌 **2026-12-23 추기** — 이 노트의 «백프레셔·rate limit 이 없다» 는 콜백 스레드 상한(#598)이 들어가기 전 이야기다. 지금은 표의 I3 행이 맞다. 상한을 건 뒤의 처리량은 여기 적지 않았다.

## 3. 세션 종료 통보 — `stopAnalysis` (아웃박스 발행기가 호출) ⭐ 헤드라인

| ID | 실패 모드 | 트리거 | Blast | 감지 | 현재 완화 | 갭/보강 |
|---|---|---|---|---|---|---|
| **E1** | **통보 유실 → DB↔FastAPI 불일치** | 커밋 후 gRPC 실패 · 서킷 OPEN | 🟢→🟡 | 🟢 `shadowfit.outbox.pending`·`.lag`·`.dispatch`, `shadowfit.ai.stop.result` | ✅ **트랜잭셔널 아웃박스**(2026-07-29). 실측 3종: 네트워크 단절(`pause`) 25초간 `PENDING` 유지 → 복구 후 `SENT`·`COMPLETED` / 서킷 OPEN 도 버리지 않고 보류 → 복구 후 10초 안에 `SENT` ([§6](../decisions/outbox-reliable-messaging.md)) | 부하 상태(다건 동시 적체·다중 발행기)는 미측정(같은 문서 §6-5) |
| E1b | 중복 통보가 정상 세션을 FAILED 로 | 발행기가 송신 직후·기록 전에 죽어 재송신 | 🟢 | `ai.stop.result{session-missing-redelivery}` | ✅ AI 가 종료한 세션 id 를 **66초 기억**(`session_state.py`, #191) + Spring 은 회수분의 `success=false` 를 유실로 읽지 않는다(코드, #152) | 66초를 넘겨 도착한 재송신과 «진짜 세션 소실» 은 응답만으로 안 갈린다 — 그래서 안 걷어내는 쪽으로 둔다(타임아웃 스케줄러가 뒤를 받는다) |
| E1c | **통보는 갔는데 결과가 없다** | AI 재시작으로 세션 상태 소실 | 🟢 | `ai.stop.result{session-missing}` | 🔶 재시도 없이 **즉시 터미널** — 실측 6초 만에 FAILED(예전엔 타임아웃 30분+ 대기). **전달 보장과 결과 내구성은 별개 축**이고 아웃박스는 앞의 것만 준다([§3-2·§6-2](../decisions/outbox-reliable-messaging.md)) | 이미 적재된 rep 은 `pose_data` 에 남지만 세션은 FAILED 다. 재시작 «전에» 살리는 경로는 §10 P1 |
| E1d | 통보가 밀린다 | 대량 타임아웃이 한꺼번에 | 🟡 | `outbox.pending`·`outbox.lag` | 🔶 발행기는 1초 폴링 × 배치 20, **실측 소화율 ≈ 4.4건/초**([결과](../../loadtest/results/ai-stop-drain-2026-08-23/README.md)). 1,000건이 한 번에 쌓이면 수 분이 걸린다 — 「71% 유실」로 보였던 것의 정체가 이것이었다 | 확장 경로는 발행기 다중화(`SKIP LOCKED` 가 이미 지원). 실제로 늘려 잰 적은 없다 |
| E1e | 아웃박스 표 무한 누적 | 보존 정리 없음 | 🔴 장기 | 🟢 `shadowfit.outbox.cleanup.deleted`·`.failed` | ✅ `OutboxRetentionCleaner` 가 60분마다 SENT 7일·FAILED 90일이 지난 행을 PK 순서로 200개씩 지운다. PENDING·PROCESSING 은 나이와 상관없이 안 지운다([#793](https://github.com/Shadowfit/init/issues/793) 닫힘) | 배치 크기 200 은 잠정값이고, 발행기와 락이 안 겹친다는 것은 측정하지 않은 가설이다(코드 주석) |
| E2 | orphan 세션 상태 누적 (AI 메모리) | Spring 이 걷어간 세션을 AI 가 모름 | 🟡 | `ai.stop.result` | ✅ 타임아웃·시작 실패로 걷어갈 때도 AI 에 통보하고(`notifyAi=true`, #98), AI 도 **3600초 동안 쉰 세션을 스스로 걷는다**(`session_reaper.py`, `SESSION_IDLE_TTL_SEC`) | TTL 은 Spring 타임아웃 설정의 복사본이라 한쪽을 바꾸면 같이 바꿔야 한다 |

## 4. 완료 콜백 — `completeSession` (FastAPI → Spring, @Version)

| ID | 실패 모드 | 트리거 | Blast | 감지 | 현재 완화 | 갭/보강 |
|---|---|---|---|---|---|---|
| C1 | 콜백 중복 | FastAPI 재시도 | 🟢 | — | ✅ 멱등 수신 — 가드는 `Session.complete` 한 곳에만 있고 false 면 즉시 반환(`SessionCompletionTx`, first-write-wins). 세트 표·그룹 피드 행도 그 가드 뒤라 재전송에 중복이 없다 | 의도적 2회 송신의 실측은 안 했다(코드상 보장) |
| C2 | 콜백↔스케줄러 동시 갱신 | 종료 시점 경합 | 🟢 | 🟢 `shadowfit.session.optimistic.lock.conflicts{source, retry·exhausted·yield}` | ✅ `@Version` + 콜백 쪽 재시도 3회(`SessionService`), 스케줄러·빠른 실패 쪽은 **양보**(`SessionTimeoutScheduler`, `ExerciseAnalysisService`) — 결과 데이터가 더 가치 있다 | — |
| C3 | 낙관락 3회 모두 실패 | 극심한 경합 | 🟢 | 🟢 위 지표의 `exhausted` | 🔶 예외가 gRPC 에러로 나가고, **AI 가 `CompleteAnalysis` 를 3회 재전송**(1s→3s, 호출마다 deadline 5초 → 최대 19초)한다. 그래도 안 되면 **느린 재시도**로 넘어가 정해진 시간 동안 간격을 두고 다시 보낸다(#799, `spring_client.py`) | 그 시간도 다 쓰거나 **AI 프로세스가 죽으면** 결과가 사라진다 — 대기 중인 결과가 메모리에만 있다(코드 주석이 적어둔 한계) |
| C4 | 콜백 영영 미수신 | 분석 결과·통보 유실 | 🟢 | `session.transitions{FAILED, timeout-scheduler}` | 🔶 타임아웃 스케줄러가 FAILED 로 걷으면서 **`StopAnalysis` 를 다시 발행**한다(#98). AI 에 상태가 살아 있으면 `CompleteAnalysis` 가 다시 와 **FAILED 가 COMPLETED 로 덮인다** — 의도한 동작이다(「운동한 데이터는 유실되면 안 된다」) | AI 상태가 이미 없으면 결과는 못 살린다(E1c) |
| C5 | 리포트 선계산 실패가 완료를 롤백 | precompute 예외 | 🟡 스키마 결함이면 전 세션 | `session.transitions` 에서 COMPLETED 가 안 늘어난다 | 🔶 **의도된 묶음** — 선계산이 완료와 같은 트랜잭션이라(`SessionCompletionTx`) 실패하면 콜백 재전송이 그대로 재시도 경로가 된다 | 실제로 터진 적이 있다: `reports.updated_at` 누락으로 **모든 세션이 FAILED 로 수렴**(#66). 단위 테스트·리뷰로는 안 잡혔고 E2E 실측에서 나왔다([§6-4](../decisions/outbox-reliable-messaging.md)) |
| C6 | AI→Spring 콜백이 무한 대기·스레드 폭증 | Spring hang·저하 | 🟡 AI 워커 | AI 콜백 풀 큐 깊이 지표 | ✅ 호출마다 deadline(#206 — 예전엔 timeout 이 없어 **재시도 루프가 한 번도 안 돌았다**) + 콜백 스레드 상한(#614) | — |

## 5. 타임아웃 스케줄러 — `SessionTimeoutScheduler`

| ID | 실패 모드 | 트리거 | Blast | 감지 | 현재 완화 | 갭/보강 |
|---|---|---|---|---|---|---|
| T1 | 정상 세션 조기 FAILED | 콜백 직전 타임아웃 | 🟢 | `optimistic.lock.conflicts{timeout-scheduler, yield}` | ✅ 콜백이 낙관락으로 덮어씀(우선). 판정식은 `Session` 한 곳에 있고 재부착 허용 판정과 공유한다(`SessionTimeoutScheduler`) | — |
| T2 | 스케줄러가 조용히 멈춤 | 예외·스레드 고갈 | 🟡 | 🔶 `shadowfit.scheduler.last.success.timestamp`(마지막 성공 시각)·`.tick{outcome}` | 🔶 지표는 생겼다(`SessionMetrics.registerScheduler`). 결과로도 잡는다 — `DataRuleMonitor` 가 매일 04:40 에 «오래 멈춘 IN_PROGRESS 세션» 을 세고 0 보다 크면 CloudWatch 알람이 울린다 | 마지막 성공 시각 지표 **자체에 거는 알람은 저장소에서 못 찾았다** — 멈춘 것을 아는 데 최대 하루쯤 걸린다 |
| T3 | 다중 인스턴스 중복 실행 | Spring 2대 이상(무중단 배포면 최소 2대) | 🟡 | — | ✅ **ShedLock** 을 넣어 타임아웃·파티션·보존 정리·점검 스케줄러가 한 곳에서만 돈다(PR #967, [#420](https://github.com/Shadowfit/init/issues/420) 닫힘). 아웃박스 발행기는 `SKIP LOCKED` 로 원래 안전하다 | 운영은 1대다. 여러 대로 띄워 확인한 실측은 이 행에 없다 |
| T4 | 대량 스윕이 힙을 먹는다 | IN_PROGRESS 가 많이 쌓임 | 🟡 | — | ✅ 엔티티 전체가 아니라 판정 컬럼만 실은 프로젝션으로 읽는다(#207) | — |

## 6. 피드백 배치 / 리포트 조회

| ID | 실패 모드 | 트리거 | Blast | 감지 | 현재 완화 | 갭/보강 |
|---|---|---|---|---|---|---|
| F1 | 피드백 배치 중복 | 재전송 | 🟢 | — | ✅ INSERT IGNORE 멱등 (`FeedbackLogService`, rep 키 V5). 세션 소멸(`NOT_FOUND`)과 입력 오류(`INVALID_ARGUMENT`)를 상태코드로 갈라 AI 가 버릴지 격리할지 정한다(#209) | — |
| R1 | 리포트 조회 중 적재 동시 진행 | 교차 사용자 동시성 | 🟢 | — | ✅ RR 스냅샷 일관 읽기 + 단일 fetch (§5.8) | 다중 읽기로 리팩터 시 `@Transactional` 유지 필수. ⚠️ **이번 대조에서 다시 안 봤다** — 그 사이 정상 조회가 precompute 결과를 읽게 바뀌었으니 이 행의 전제부터 다시 확인할 것 |

## 7. 기준 좌표 추출 — 관리자 mp4 업로드 → AI 백그라운드 추출 → Spring 역호출

> 06-08 판은 «유튜브 추출(계획)» 이었다. **유튜브 다운로드는 채택되지 않았고**(ToS 미결정 — AI 가 http(s) 를 거부한다), 실제 구현은 관리자가 올린 mp4 를 공유 볼륨으로 넘기는 방식이다(`ReferenceVideoService`). ID 는 그대로 두고 내용을 실제 경로에 맞췄다.

| ID | 실패 모드 | 트리거 | Blast | 감지 | 현재 완화 | 갭/보강 |
|---|---|---|---|---|---|---|
| Y0 | 저장은 됐는데 추출은 안 됨 | 서킷 OPEN 중 업로드 | 🟢 | 응답 코드 | ✅ 파일·DB 를 건드리기 **전에** 서킷을 묻고 거부한다(`ReferenceVideoService`). DB 실패 시 방금 쓴 파일은 보상 삭제 | — |
| Y1 | 추출 실패 | 영상 손상·사람이나 반복을 못 찾음·공유 볼륨 미마운트 | 🟡 그 종목 | 🟢 관리자 화면에 상태와 사유 | ✅ **잡 상태가 생겼다** — `ReferenceExtractionStatus`(EXTRACTING·READY·FAILED)와 한국어 사유를 종목에 저장한다. AI 가 실패를 Spring 에 알려 준다(`send_reference_failure`). 실패해도 기존 기준은 그대로다 | 관리자에게 따로 알리지는 않는다 — 화면을 봐야 안다 |
| Y2 | 추출 중 워커 사망 | AI 재기동(§10 P1) | 🟢 | 🟢 10분 넘게 응답이 없으면 실패로 보여 준다(`AdminExerciseService`) | 🔶 재처리는 없다 — 관리자가 다시 올린다 | 드문 관리자 작업이라 큐까지 갈 값어치가 있는지는 미결 |
| Y3 | 긴 영상이 라이브 세션을 민다 | 대용량 영상 | 🟡 그 워커의 세션 | — | 🔶 추출 풀을 **1개로 고정**해 FIFO 로 한 건씩 돈다(GIL 이 어차피 직렬화한다). 추출 자체의 타임아웃은 *(점검 필요)* | 추출이 같은 프로세스의 프레임 처리에 주는 지연은 안 쟀다 |

## 8. DB / 인프라 레벨

| ID | 실패 모드 | 트리거 | Blast | 감지 | 현재 완화 | 갭/보강 |
|---|---|---|---|---|---|---|
| D1 | 커넥션풀 고갈 | 외부 호출이 트랜잭션 내 점유 | 🔴 | 🟢 `hikaricp_*` 시계열 | ✅ **외부 호출은 트랜잭션 밖** — 재부착은 DB 작업을 끝내고 커넥션을 반납한 뒤 gRPC 를 부르고(#76), 종료 통보는 발행기 스레드가 부른다. 예전엔 «@Async 라 우연히 회피» 였다 | 풀이 포화돼도 붕괴는 아니었다는 실측과 그 한계는 §2 I3-note |
| D2 | 버퍼풀 < 작업셋 → 디스크 바운드 | 대용량 스캔 | 🟡 | 🔴 | ✅ 측정·이해(§④), read-ahead 함정 인지 | 작업셋 축소(파티션 만료)·풀 증설. ⚠️ 이번 대조에서 다시 안 봤다 |
| D3 | future 파티션 누락 → INSERT 실패 | 파티션 범위 초과 | 🔴 | 🟢 매일 04:40 `DataRuleMonitor` 가 `pfuture` 에 쌓인 행·안 지워진 만료 달·이번/다음 달 파티션 없음을 세고, 0 보다 크면 CloudWatch 알람 | ✅ 매일 04:00 에 만료 파티션 DROP + **미래 2개월 선확보**, `pfuture MAXVALUE` 가 최후 방어선이라 적재 실패 자체는 구조적으로 막힌다. 이름이 `pYYYY_MM` 과 정확히 일치할 때만 드롭한다. 여러 대가 떠도 한 곳에서만 돈다(T3) | 스케줄러가 계속 실패하면 `pfuture` 가 실데이터를 떠안고, 그때는 DROP 으로 못 지운다 — 이제는 하루 안에 알 수 있다 |
| D4 | 락 경합·데드락 | 핫로우 동시 갱신 | 🟢 | `pose.batch.deadlock.retries`, INNODB STATUS | ✅ 세션 행은 낙관락(§4 C2), `pose_data` 재전송 데드락은 READ COMMITTED + 재시도(§2 I2b) | — |
| D5 | 데이터 손실·오삭제 | 디스크 장애·대량 DELETE 사고 | 🔴 | 🟢 백업이 26시간, binlog 반출이 30분 동안 성공하지 않으면 알람 | ✅ 하루 한 번 논리 백업과 **5분마다 binlog 반출**(S3) — 잃는 양은 최대 약 5분, 시각 지정 복구도 된다([절차](../21-backup-and-restore.md)). 호스트를 통째로 잃은 상황의 복구 훈련은 **6분 16초**(DB 가 거의 빈 상태). 1억 행 복구 시간은 따로 쟀다 — 논리 약 21분·물리 약 2.9분([결과](../../loadtest/results/backup-restore-aws-2026-08-13/README.md)·[교정](../../loadtest/results/restore-reflink-2026-08-14/README.md)) | 실데이터가 찬 운영 DB 로는 훈련하지 않았다 |
| D6 | 스키마 변경이 쓰기를 막는다 | 대형 테이블 `ALTER` | 🔴 | — | 🔶 차단 ALTER 와 pt-osc 를 대조 실측(쓰기 정지 최소 187배 단축, 대가는 DDL 1.64배 + binlog 441MB — [결과](../../loadtest/results/online-ddl-aws-2026-08-12/README.md)) | 배포에 실리는 DDL 은 CI 의 `migration_risk_check.py` 가 위험한 문장을 막고, Flyway 의 락 대기를 10초로 줄여 뒤에 선 조회가 오래 멈추지 않게 했다([결정](../decisions/large-table-ddl-in-deploy.md)). pt-osc 를 배포가 자동으로 부르지는 않는다 |
| D7 | 종료 시 진행 중 요청이 잘린다 | 배포·재기동 | 🟡 | — | ✅ `server.shutdown: graceful`(`application.yml`, #208) — 예전엔 기본값 IMMEDIATE 라 SIGTERM 약 2초 뒤부터 잘렸다 | phase 타임아웃 값은 일부러 안 정했다(같은 파일 주석) |

## 9. 인증·접근

| ID | 실패 모드 | Blast | 현재 완화 | 갭 |
|---|---|---|---|---|
| A1 | 토큰 만료/탈취 | 🟢 | ✅ JWT + blacklist + refresh **회전**, 회전된 토큰 재사용은 `REFRESH_TOKEN_REUSED` 로 거부(`MemberService`, V3). refresh token 은 DB 에 **해시로** 저장(V7, #185) | — |
| A2 | 남의 세션에 프레임 주입 | 🟢→🟡 | ✅ 세션 시작 때 발급한 **nonce** 를 AI 가 프레임마다 대조(V8, #187) — 예전엔 번들 토큰만 있으면 남의 `session_id` 로 넣을 수 있었고 그게 Spring DB 까지 갔다 | nonce 없는 세션을 통과시키던 호환 분기는 없앴다 — 보관값이나 보낸 값이 없으면 거절한다(`frame_common.py` `_owns_session`) |
| A3 | 로그인 무차별 대입 | 🟢 | ✅ IP 단위(`AuthRateLimitFilter`) + 계정 단위(`LoginAttemptLimiter`, #394) | 프록시 뒤에서 클라이언트 IP 를 못 읽으면 IP 한도가 전역 한도로 붕괴한다(`application.yml` 주석) — 배포 구성에 달렸다 |

## 10. AI 서버 프로세스 (멀티프로세스 전환 뒤 생긴 실패 모드)

| ID | 실패 모드 | 트리거 | Blast | 감지 | 현재 완화 | 갭/보강 |
|---|---|---|---|---|---|---|
| **P1** | **워커 1개가 죽는다** | 워커 프로세스 크래시 | 🟡 *(하향)* 그 워커의 세션 | 앱이 «세션 없음» 을 받는다. compose healthcheck 는 워커 전부를 본다 | 🔶 예전에는 워커 하나만 죽어도 컨테이너 전체가 다시 떴다(다운타임 평균 25.3초, 17.3~35.3초). 지금은 `entrypoint.sh` 가 **죽은 워커만** 다시 띄우고, 60초 안에 거듭 죽으면 그때 컨테이너를 내린다. **워커를 실제로 죽여 본 결과**(2026-12-06, 로컬, 각 1판): 워커는 약 6초 뒤 다시 떴지만 **서버 혼자서는 세션을 못 살렸다** — 운동 중에는 Spring 이 AI 를 거의 안 불러 서킷이 안 열리고, 그래서 자동 재부착(#581)도 안 돈다. 재부착을 한 번 부르면 7.08초 만에 이어졌다([결과](../../loadtest/results/ai-worker-kill-session-2026-12-06/README.md)). 그래서 **앱이** «세션 없음» 이 5초 이어지면 재부착을 부르게 했다(PR #1096) | 앱 수정 뒤의 kill 실측은 결과 문서에 없다. 진행 중이던 rep 하나는 잃는다(설계상 의도) |
| P2 | 채널이 한 워커로 몰린다 | 채널·포트 매핑 불일치 | 🟡 | 실측에서 발견(pid 6/6 쏠림) | ✅ 채널 인덱스 = gRPC 포트 base+i, 워커 수는 `AI_WORKER_COUNT` 단일 소스 | nginx 설정은 워커 0~9 자리를 미리 열어둔 정적 파일 — 10 을 넘기면 손으로 늘린다 |
| P3 | 동시 세션이 처리량을 넘는다 | 좌표 세션 과다 | 🟡 그 워커의 세션 | `/pose/frames` 지연, `RATE_LIMITED` | 🔶 검출기 풀이 사라져 메모리가 아니라 **CPU 가 상한**이다. c7i.xlarge·워커 3개에서 135세션 p95 약 0.18초, 200세션은 포화([결과](../../loadtest/results/pose-frames-capacity-xlarge-ceiling-2026-12-17/README.md)) | 세션 수로 입장을 막는 장치는 이번에 확인하지 못했다. 목표 동시 세션 수가 정해지지 않았다 |

## 11. 관측·알림 (전 섹션 공통)

| ID | 실패 모드 | 현재 | 갭 |
|---|---|---|---|
| O1 | **지표는 있는데 아무도 안 깨운다** | ✅ 운영 알람이 생겼다 — 밖에서 본 서비스 다운(Route 53), 인스턴스 장애, 디스크 85%, 백업·binlog 반출 중단, 아웃박스 FAILED, 데이터 규칙 위반을 CloudWatch 가 보고 웹훅으로 보낸다(`infra/terraform/alarm.tf`·`alarm_host.tf`) | 🔶 운영에는 Prometheus 가 없어 **지연·서킷·커넥션 풀에는 알람이 없다**. 위 표에서 «감지 🟢» 가 Micrometer 지표뿐인 행은 여전히 누가 보고 있을 때의 이야기다 |
| O2 | 대시보드에서 인과를 못 본다 | ✅ 한 화면 개요(`shadowfit-overview.json`)와 AI 워커 대시보드를 만들었다. 모니터링 감사 이슈 [#673](https://github.com/Shadowfit/init/issues/673)~[#680](https://github.com/Shadowfit/init/issues/680) 모두 닫힘 | 대시보드는 개발·측정 환경용이다 |

---

## 12. 남은 갭 (2026-12-23 기준)

10-02 판의 아홉 줄 가운데 대부분이 닫혔다(무엇이 어떻게 닫혔는지는 §13). **순서는 정하지 않았다** — 아래는 목록이지 결정이 아니다.

| 갭 | 행 | 이슈 |
|---|---|---|
| 빈 기준으로도 세션이 시작된다 | S2 | *(점검 필요)* |
| 스케줄러 «마지막 성공 시각» 에 거는 알람이 없다 | T2 | — |
| 지연·서킷·커넥션 풀에 거는 운영 알람이 없다 | O1 | — |
| AI 프로세스가 죽으면 아직 못 보낸 결과가 사라진다 | E1c·C3·P1 | — (아웃박스가 원리상 못 주는 것) |
| Spring 콜백 대기 큐에 상한이 없다 | I3 | — |
| 목표 동시 세션 수가 없다 | P3 | — |

## 13. 변경 이력

### 2026-10-02 → 2026-12-23

| 행 | 10-02 | 12-23 | 근거 |
|---|---|---|---|
| S5·P3 | 🔴 거절을 Spring 이 못 읽음 | ✅ 풀 자체가 사라짐, 상한은 CPU | #798, PR #1127 |
| I2b·D4 | 🔶 재시도만 | ✅ READ COMMITTED + 재시도 | PR #819, #276 |
| I3 | 수신 상한 없음 · #643 열림 | 콜백 스레드 7개 · 재전송은 안 하기로 결정 | #598, #643 |
| E1e | 🔴 정리 없음 | ✅ SENT 7일·FAILED 90일 | #793 |
| E2 | 🔶 AI 쪽 TTL 못 찾음 | ✅ 3600초 유휴 정리 | `session_reaper.py` |
| C3 | 🔶 3회 뒤 포기 | 🔶 느린 재시도 추가 | #799 |
| T2 | 🔴 지표 없음 | 🔶 지표 생김, 전용 알람 없음 | `SessionMetrics` |
| T3 | 🔶 제약으로 기록 | ✅ ShedLock | PR #967, #420 |
| Y1·Y2 | 🔴 로그뿐 | ✅·🔶 상태·사유 저장, 10분 무응답 표시 | `ReferenceExtractionStatus` |
| D3 | 🔴 실패를 모름 | 🟢 매일 점검 + 알람 | `DataRuleMonitor` |
| D5 | 🔶 절차만 실측 | ✅ 정기 백업 + 5분 반출 + 복구 훈련 | PR #1119 |
| D6 | 절차 *(점검 필요)* | CI 검사 + 락 대기 10초 | PR #1107 |
| A2 | 호환 분기 *(점검 필요)* | 없앰 | `_owns_session` |
| P1 | 🔴 컨테이너 전체 재기동 | 🟡 그 워커만, 앱이 재부착 | PR #975·#1096 |
| O1·O2 | 🔴 알림 0개 · 이슈 열림 | ✅ CloudWatch 알람 · 이슈 닫힘 | `alarm*.tf`, #673~#680 |

### 2026-06-08 → 2026-10-02

| 행 | 06-08 | 지금 | 근거 |
|---|---|---|---|
| S1 | 🔴 fire-and-forget | ✅ 즉시 FAILED + AI 통보 | PR #60, `ExerciseAnalysisService` |
| S3 | 🔴 deadline 없음 | ✅ 5초 | `ExerciseAnalysisService` |
| I1 | 🔶 원자성 점검 필요 | ✅ 한 트랜잭션 + AI 재전송 | #188·#209 |
| I2 | 🔴 멱등키 없음 | ✅ `uk_pose_event` + ODKU | V6, #188 |
| E1 | 🔴 at-most-once | ✅ 아웃박스, 실측 3종 | 2026-07-29 |
| E2 | 🔴 없음 | 🔶 걷어갈 때 AI 통보 | #98 |
| C3 | 🔴 그 후 처리 없음 | 🔶 AI 재전송 3회 | `spring_client.py` |
| C4 | 🔶 FAILED 처리만 | 🔶 재통보로 COMPLETED 복구 가능 | #98 |
| T3 | 🔴 점검 필요 | 🔶 제약으로 기록 | #420 |
| D1 | 🔴 메트릭 없음 · 우연히 회피 | ✅ 시계열 + 트랜잭션 밖 호출 | #76 |
| D3 | 🔶 자동 추가 점검 필요 | ✅ 자동 DROP·선확보 | `PoseDataPartitionScheduler` |
| A1 | 회전 점검 필요 | ✅ 회전 + 재사용 감지 + 해싱 | V3·V7, #185 |
| §7 | 유튜브 추출(계획) | mp4 업로드 경로로 구현 | `ReferenceVideoService` |
| **신설** | — | S4·S5·S6 · I2b·I4 · E1b~E1e · C5·C6 · T4 · Y0 · D5~D7 · A2·A3 · §10 P1~P3 · §11 O1·O2 | 각 행 |
| **변화 없음** | 🔴 | 🔴 S2(빈 기준) · T2(스케줄러 헬스) · I3 의 백프레셔 | — |

## 14. 정직 캐비엇

- *(점검 필요)* 표기는 **아직 코드로 확인 못 한 항목** — 단정하지 않는다.
- **2026-12-23 에 다시 본 행**: S2 · S5 · I2b · I3(표) · E1e · E2 · C3 · T2 · T3 · Y1 · Y2 · D3~D6 · A2 · P1 · P3 · O1 · O2. **나머지는 10-02 대조 그대로**라 그 뒤 바뀐 것이 반영되지 않았을 수 있다.
- **10-02 에도 다시 안 본 행**: R1 · D2. 06-08 서술을 그대로 뒀다.
- 줄 번호는 뺐다 — 코드가 움직일 때마다 틀려져서, 파일과 메서드 이름만 남겼다.
- **실트래픽 0.** 위 «실측» 은 전부 합성 부하·수동 장애 주입이다. P1 의 25.3초는 로컬 docker compose 에서 연속으로 죽인 값이라 고립된 단발 장애의 대표값이 아닐 수 있고, 6초·7.08초는 로컬에서 한 판씩 잰 값이다.
- 다중 인스턴스(T3) 이슈는 **수평 확장 가정** 하에서만 — 단일 인스턴스면 일부 무관(과대 포장 금지).
- 이 카탈로그는 "전부 막았다"가 아니라 **"무엇이 깨지는지 알고, 무엇을 아직 안 막았는지 정직히 안다"** 가 가치 — senior 사고의 핵심.
