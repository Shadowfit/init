# AI 서버가 감당할 부하와 기준값 측정

상태: 🔴 **정정 2026-08-23 — 「측정 미실시」는 더 이상 맞지 않습니다.** §5 계획 다섯 중 **넷은 2026-08-11~18 라운드에서 다른 이름으로 이미 측정했습니다**(§7 참조). 남은 것은 **세션 종료 후 RSS가 돌아오는지**와, §5에 없던 **관측 스택을 함께 돌리는 비용(Q5)을 AI 부하 기준으로 재는 것**입니다. §1~§6은 2026-05-25 당시의 설계입니다
작성: 2026-05-25
배경: TTS 작업이 AI 분류·batch 송신을 추가하면서 "AI 서버 부하가 터지나"라는 걱정이 나왔습니다(2026-05-25 사용자 질문). 부하의 99%는 *기존 시스템*에서 생깁니다. TTS와 따로 정리해 두지 않으면 작업할 때마다 같은 걱정이 반복되므로 이 문서를 만들었습니다.
관련 문서: [`./tts-design.md`](./tts-design.md) 분기 7, [`./ai-backend-coupling.md`](./ai-backend-coupling.md) 분기 D·H2

> **2026-12-25 코드 기준 안내:** 서버가 사진을 받아 관절을 찾던 경로(`pose.py`)는 [#1127](https://github.com/Shadowfit/init/pull/1127)에서 없앴습니다. 실시간 관절 찾기는 이제 앱이 하고, 서버의 MediaPipe는 기준 영상을 분석할 때만 씁니다. 그래서 아래 프레임당 CPU와 동시 세션 수는 사진 경로가 있던 때의 값이고, 지금 구성의 부하가 아닙니다.

---

## 1. 배경 / 문제

AI(FastAPI) 인스턴스 하나가 다음을 모두 처리합니다.

1. **매 프레임**: base64 디코드 → OpenCV BGR→RGB → MediaPipe 추론 → 각도 추출 → smoothing → rep 감지 (state machine)
2. **rep 완성 시**: DTW 기반 sync_rate 계산 → Spring으로 PoseData batch gRPC 콜백 (동기 blocking)
3. **(TTS 작업 후 신규)**: 8종 결함 분류 (분기 1-B) → priority tie-break (분기 3-A) → 판정 이벤트 누적 (분기 2-A) → 세트 경계·세션 종료 시 gRPC `ExerciseService.ReportFeedbackBatch` 호출 (BT-SET, 분기 2.A.BT)

`pose.py:42`의 `detect_pose`는 동기 blocking으로 FastAPI threadpool에서 실행됩니다([`pose.py:46-48`](https://github.com/Shadowfit/init/blob/4af22995/ai-server/app/api/endpoints/pose.py) 주석에 적혀 있음). 동시 사용자가 N명이면 추론도 N개가 동시에 돕니다.

**질문**: 이 구성에서 어느 단계가 병목이고, TTS 작업으로 부하가 얼마나 늘어나며, 어디서 먼저 한계에 닿나?

---

## 2. 현재 자원·설정

| 항목 | 값 | 위치 |
|------|-----|------|
| DTW window | 10 (Sakoe-Chiba band) | [`config.py:14`](../../ai-server/app/config.py) `DTW_WINDOW_SIZE` |
| 분석 FPS 권장값 | 10 | [`config.py:18`](../../ai-server/app/config.py) `VIDEO_PROCESS_FPS` |
| 카메라 최대 FPS | 30 | [`config.py:17`](../../ai-server/app/config.py) `VIDEO_MAX_FPS` |
| 프론트 → AI 직결 결정 | 분기 H2 채택 (2026-05-24) | [`ai-backend-coupling.md`](./ai-backend-coupling.md) §H |
| AI 인스턴스 수 | 1 (수평 확장 미지원 — in-memory `session_state`) ✅ **2026-08-14: 지금 규모에서는 제약이 아닙니다.** 물리 8코어 한 대가 동시 156세션을 처리해 가정한 피크 67을 넘습니다. 🔴 **정정 2026-08-23** — 「2.3배」로 적혀 있었는데 그 **156은 AI만 돌린 서버**의 값입니다(프로세스 안에서 직접 호출 · HTTP 없음 · 다른 프로그램 없음). 배포 구성에서 잰 한계는 **89~105세션** = 여유 **1.33~1.57배**([#385](https://github.com/Shadowfit/init/issues/385)). **결론은 같습니다.** 67 < 89라 여전히 제약이 아닙니다 | [`session_state.py`](../../ai-server/app/grpc/session_state.py) |
| MediaPipe detector | thread-local 싱글톤 | 커밋 c7657f1 |
| sync_rate 알고리즘 | DTW per-joint (관절 4~6개) + 정규화 | [`dtw_calculator.py:10-31`](../../ai-server/app/core/dtw_calculator.py) |

---

## 3. 부하 단계별 분해

빈도·체감 비용·TTS와의 관련을 표로 정리했습니다.

> 🔴 **정정 (2026-08-09) — 아래 표의 «10fps»와 «20~50ms» 두 전제가 모두 틀렸습니다.**
> 원본은 [`loadtest/results/ai-concurrency-2026-08-09/`](../../loadtest/results/ai-concurrency-2026-08-09/README.md).
>
> | 전제 | 표의 값 | 실제 |
> |---|---|---|
> | 클라 전송 fps | 10fps | **~3fps** — `frontend/app/(tabs)/exercise.tsx:150`이 `intervalMs = 330`. ai-server도 `session_state.py:47`에서 `MIN_FRAME_INTERVAL_SEC = 0.300`으로 상한을 둡니다(#143) |
> | MediaPipe 프레임당 | 20~50ms | **103.4ms 실측** (p50 100.5 / p95 129.1). 단 i3-6100 + Docker Desktop 기준. ✅ **2026-08-11: «서버급에서는 더 빠를 것»이 확인됐습니다. Xeon 8488C 베어메탈에서 17.6ms(5.9배).** [`../../loadtest/results/ai-recalibrate-2026-08-11/`](../../loadtest/results/ai-recalibrate-2026-08-11/) ✅ **2026-08-14: 물리 8코어에서 15.0ms · 동시 156세션 — «수평 확장 미지원»이 지금은 제약이 아닙니다.** 🔴 **정정 2026-08-23**: 여유는 «2.3배»가 아니라 **1.33~1.57배**다(그 156은 단독 서버 값 · [#385](https://github.com/Shadowfit/init/issues/385)) [`../../loadtest/results/ai-concurrency-aws-2026-08-14/`](../../loadtest/results/ai-concurrency-aws-2026-08-14/README.md) |
>
> **두 오차의 방향이 반대라 «세션당 CPU 누적»은 우연히 비슷합니다**(10fps×35ms ≈ 3fps×103ms).
> 그래서 아래 «MediaPipe가 CPU 시간의 95%+를 쓴다»는 **결론은 그대로 맞고**,
> 틀린 것은 빈도(3,000회 → ~900회)와 단건 비용입니다.

| 단계 | 빈도 (~~10fps~~ **3fps** · 5분 세션 가정) | 단건 비용 (체감) | 세션 누적 | TTS 기여? |
|------|:--:|:--:|:--:|:--:|
| base64 디코드 + BGR→RGB | 3,000회 | 하 (~1ms) | ~3s | — |
| **MediaPipe 추론** | ~~3,000회~~ **~900회** | **상 (~~20~50ms~~ **실측 103ms** CPU, GPU면 ~5ms)** | **~1.5분 CPU 누적** | — |
| 각도 추출 + EMA smoothing | 3,000회 | 무시 (~0.1ms) | ~0.3s | — |
| rep 감지 state machine | 3,000회 | 무시 | ~0.1s | — |
| **DTW sync_rate** (window=10, 관절 4~6개) | rep 당 1회 (≈75회) | **중 (~5~20ms, rep 프레임 수 비례)** | **~1s** | — |
| Spring gRPC PoseData batch (동기) | rep 당 1회 (≈75회) | 중 (RTT ~5~20ms) | ~1s | — |
| **8종 분류 (각도 4개 임계값 비교)** | rep 당 1회 (≈75회) | **무시 (~0.1ms)** | **<0.01s** | ✅ |
| priority tie-break | rep 당 1회 (≈75회) | 무시 (O(4)) | <0.01s | ✅ |
| 판정 이벤트 누적 (list.append) | rep 당 1회 | 무시 | <0.01s | ✅ |
| 세션 종료 batch POST | 세션당 1회 | 중 (RTT 1회) | <0.05s | ✅ |

**결론**: MediaPipe가 **CPU 시간의 95%+를** 씁니다. DTW + gRPC가 나머지 5% 정도입니다. **TTS 작업으로 늘어나는 것은 모두 합쳐 세션당 0.1초 미만**으로, MediaPipe 1프레임(20~50ms)의 ~2~5배입니다. 부하에 주는 영향은 **무시해도 됩니다**.

---

## 4. 부하 위험 시나리오

TTS와 별개로 *기존 시스템*의 부하가 한계를 넘을 수 있는 경우입니다. 중요한 순서로 적었습니다.

### 4.1 매 프레임 FPS가 권장값(10)보다 높을 때

- 클라가 throttle 없이 30fps로 POST 하면 MediaPipe 부하 3배. CPU 100% 도달 가능
- `VIDEO_PROCESS_FPS=10`은 *영상 전처리* 설정으로 실시간 POST 빈도와는 별개 — **클라 측 throttle 정책이 코드로 강제돼 있는지 미확인**
- 위험도: **상**. 측정 1순위

### 4.2 동시 사용자 N 명

- AI 1 인스턴스 + 동기 blocking + FastAPI threadpool
- threadpool default = `min(32, os.cpu_count() + 4)` — CPU 4 코어면 8 동시. 그러나 *각 worker가 MediaPipe* 라 CPU가 동시성 한계
- `session_state` in-memory라 수평 확장 불가 ([`ai-backend-coupling.md`](./ai-backend-coupling.md) 분기 D)
- 위험도: **상**. 여러 사용자가 시연하기 전에는 드러나지 않음

### 4.3 sync_rate 계산 비용 (rep 프레임 수 증가 시)

- DTW window가 10으로 제한돼 O(n×10)이라 크게 늘지 않음 — n=100이어도 1,000 step
- 단 관절 수만큼 반복 (4~6 회). 한 rep n=200 프레임이면 n × 10 × 6 = 12,000 step
- 위험도: **중**. 측정 후 확정

### 4.4 Spring gRPC 콜백 blocking (TTS와는 무관)

- AI worker thread가 Spring 응답을 동기로 기다리는 동안 다음 프레임 처리 지연
- 위험도: **중**. Spring 응답이 늦으면 AI도 느려짐

---

## 5. 측정 계획 (배포 전 1회)

목표: 위 4가지 경우마다 한계 수치를 정합니다. TTS 작업 PR을 머지한 *뒤* 단일 사용자 5분 세션 기준값과 동시성 stress를 1회씩 잽니다.

| 측정 항목 | 도구 | 합격 기준 (잠정) |
|----------|------|----------------|
| 단일 사용자 5분 세션 AI CPU 평균·peak | `docker stats` 또는 `psutil` 로깅 | 평균 < 60%, peak < 90% (1 vCPU 기준) |
| 단계별 wall time 분포 | `pose.py`에 `time.perf_counter()` 임시 삽입 → MediaPipe / DTW / gRPC / 분류 분포 로그 | MediaPipe가 95%+ 점유하면 정상 — TTS가 1%↑ 면 이상 |
| HTTP /pose p50·p95·p99 latency | `pose.py` 응답 시간 로그 | p95 < 100ms (10fps 라면 100ms가 다음 프레임 도착 시점) |
| 동시 2·3·5 사용자 stress | `locust` 또는 간이 스크립트로 동시 세션 N개 | N=2까지 p95 < 200ms, N=5면 격상 분기 트리거 |
| 5분 세션 종료 시점 메모리 누수 | RSS 추이 | 세션 종료 후 ±10% 안 복귀 |

**진행 방법**: 23-ai-tasks-detail.md에 "AI 부하 베이스라인 측정" 작업 항목을 만듭니다. 측정 결과는 이 문서 §7에 적습니다.

---

## 6. 측정 결과에 따른 대응

합격 기준에 못 미치면 비용이 작은 것부터 다음 순서로 대응합니다.

### 6.1 우선순위 1: 클라 frame throttle 강제

| 옵션 | 변경 위치 | 비용 |
|------|---------|------|
| (a) 클라 setInterval 10fps 고정 | RN 카메라 캡처 루프 | 작음 |
| (b) AI 측 rate limiting (token bucket) | `pose.py` 미들웨어 | 중간 |
| (c) MediaPipe 추론 결과를 클라에서 수행, AI는 landmark만 받음 | 큰 변경 — 분기 H2 와는 다른 방향 | 큼 |

추천: **(a)부터** 합니다. 클라 1줄이면 됩니다. 그래도 부족하면 (b)를 합니다.

### 6.2 우선순위 2: 동시 사용자 한계 도달 시

| 옵션 | 비고 |
|------|------|
| (a) MediaPipe GPU 사용 (CUDA) | 인프라 변경. 단일 노드에선 어려움 |
| (b) AI 수평 확장 + 세션 sticky routing | [`ai-backend-coupling.md`](./ai-backend-coupling.md) 분기 D 결정 필요 (`session_state` 외부화) |
| (c) MediaPipe 모델 경량화 (lite vs full) | 정확도 trade off |
| (d) 동시 사용자 N 명 제한 (큐잉) | 운영 정책. 단기 |

추천: 시연 단계까지는 **(d)로** 운영하고, 정식 출시 때 **(b)를** 검토합니다.

### 6.3 우선순위 3: Spring 콜백 blocking 완화

| 옵션 | 비고 |
|------|------|
| (a) `report_pose_data_batch`를 FastAPI `BackgroundTasks`로 async 처리 | 작음. 단 실패 시 retry 추적 손실 |
| (b) AI 내부 큐 → 별 worker | 큼. 분기 A3와 연결 ([`ai-backend-coupling.md`](./ai-backend-coupling.md)) |

추천: **(a)부터** 합니다. 실패 추적은 분기 A의 알람으로 보완합니다.

### 6.4 우선순위 4: DTW 비용

| 옵션 | 비고 |
|------|------|
| (a) rep 프레임 sampling (n>50면 down-sample) | 작음. 정확도 trade off 측정 필요 |
| (b) DTW window 축소 (10 → 5) | `DTW_WINDOW_SIZE` 상수 1줄 |

추천: 측정에서 DTW가 5%를 넘으면 (b) → (a) 순으로 합니다.

---

## 7. 측정 결과 기록

🔴 **정정 2026-08-23** — 이 절은 석 달 동안 「미실시 · TBD」로 남아 있었는데, §5 계획 다섯 중 **넷은
이미 측정했습니다.** 다른 문서에서 다른 이름(從 R5·R6·R7, P6 배포 구성 라운드)으로 쟀고 **이 표만 고치지 않았습니다.**

| §5 계획 항목 | 상태 | 어디서 · 무엇이 나왔나 |
|---|---|---|
| 단일 사용자 5분 세션 AI CPU 평균·peak | 🟡 **다른 방식으로 측정** | 5분 세션을 그대로 돌린 측정은 없습니다. 대신 **프레임당 CPU**로 쟀습니다. `c7i.4xlarge`에서 **27.6ms/프레임**(그중 순수 추론 15.0ms · [프로파일 §0](../../loadtest/results/ai-path-profile-2026-08-17/README.md)). 🔴 **「1 vCPU 기준 평균 <60%」는 판정하지 않았습니다.** 배포 서버가 1 vCPU가 아니고, 실제 제약은 **다른 프로그램과 함께 돌릴 때 AI 컨테이너가 869~893%를 쓴다**는 것이었습니다([P6 1라운드](../../loadtest/results/coresidency-aws-2026-08-16/README.md)) |
| 단계별 wall time 분포 | ✅ **완료 (2026-08-17)** | [프레임 경로 프로파일 §1](../../loadtest/results/ai-path-profile-2026-08-17/README.md) — MediaPipe `process()`가 벽시계 **94.7%** · CPU시간 **95.6%**, **추론 말고는 모두 합쳐 5%**. §5의 합격 기준(「MediaPipe가 95%+면 정상」)과 맞습니다. 🔴 **예상과 다른 점**은 비쌀 것으로 본 base64 디코드·JSON 직렬화가 합쳐서 **3%대**였다는 것입니다 |
| HTTP /pose p50·p95·p99 | ✅ **기록하고 있음 (2026-08-15~17)** | 함께 돌리는 측정 스크립트가 매번 p50/p95/p99를 적습니다([`load_ai.py:268`](../../loadtest/results/coresidency-2026-08-15/load_ai.py) → `coresidency.tsv`). ⚠️ **사용자 한 명일 때가 아니라 부하를 준 상태의 값**이라 §5의 「p95 < 100ms」와 바로 비교할 수 없습니다 |
| 동시 2·3·5 사용자 stress | ✅ **훨씬 큰 규모까지 측정** | 물리 8코어 **단독 156세션**(2026-08-14 · [결과](../../loadtest/results/ai-concurrency-aws-2026-08-14/README.md)) · **배포 구성(함께 돌림) 89~105세션**(P6 1·2라운드의 한계를 환산). §5에서 「N=5면 격상 분기」로 적은 규모는 문제가 되지 않았습니다 |
| 세션 종료 시점 메모리 누수(RSS) | 🟡 **절반** | 세션을 늘리며 잰 RSS는 계산식이 있습니다. **`708 + 106.74×N` MiB**(從 R5 · 오차 ±0.7%로 3회 재현 · [결과 §2-4](../../loadtest/results/coresidency-aws-2026-08-15/README.md)). 🔴 **「세션 종료 후 ±10% 안 복귀」는 그대로 미측정** |

**§6 대응의 전제도 바뀌었습니다.** §6.2(동시 사용자 한계 도달 시)의 그 한계가
**156(단독)·89~105(배포 구성)로** 나왔고, §6.1(클라 throttle 강제)은 **필요한 상황이 생기지 않았습니다.**
⚠️ **보정값 없음**(08-26 이전 라운드) — 라운드 간 차이 **±10%** 안에서만 읽어야 합니다. [인용 규칙 ㉠ §8](./round-to-round-nonreproducibility.md#8--채택--인용-규칙--2026-09-14-사용자-결정).

**남은 측정 둘**

1. **세션 종료 후 RSS 복귀** — 위 표 마지막 줄. 측정 스크립트가 이미 `docker stats`를 기록하므로 측정 한 번만 더 하면 됩니다
2. **관측 스택을 함께 돌리는 비용(Q5)의 AI 부하 기준** — [`./ai-coresidency-capacity.md`](./ai-coresidency-capacity.md) H5(조건 D).
   08-18 세션분산 라운드가 **쓰기 경로 기준**으로만 쟀습니다(처리량 차 −0.05% · 스택 CPU 1% 미만).
   **두 부하는 병목이 달라 AI 부하 기준은 아직 모릅니다.**
   **2026-08-23: P6-b 라운드의 從 R9로 등록했습니다**([`AWS-RIDE-ALONG.md` §1 從](../../loadtest/AWS-RIDE-ALONG.md)) — **등록했을 뿐 채택한 것은 아니며**(+19회·+42분),
   함께 잴 수 있는 라운드가 P6-b뿐이라 **그 라운드를 하지 않으면 이 값도 알 수 없습니다**

---

## 8. TTS 작업이 늘리는 부하

[`./tts-design.md`](./tts-design.md) 분기 1·2·3·7 채택안으로 늘어나는 부하를 합쳤습니다.

| 신규 단계 | 빈도 | 단건 비용 | 세션 누적 |
|----------|:--:|:--:|:--:|
| 8종 분류 (각도 4 임계값) | rep 당 1회 | < 0.1ms | < 10ms |
| priority tie-break | rep 당 1회 | 무시 | 무시 |
| 판정 이벤트 list.append | rep 당 1회 | 무시 | 무시 |
| PoseResponse `feedback_type` 필드 직렬화 | rep 당 1회 | 무시 | 무시 |
| 세트 경계·세션 종료 batch (`gRPC ReportFeedbackBatch`) | 세트당 1회 (~3~5/세션) | RTT ~10ms (gRPC, protobuf) | ~30~50ms |

**합산**: 세션당 **< 50ms**가 늘어납니다. MediaPipe 1프레임(20~50ms)의 1~2.5배로, 전체 부하에 비하면 **측정 오차 수준**입니다.

**TTS 작업 때문에 부하가 한계를 넘지는 않습니다.** 부하 문제가 생긴다면 *기존 시스템*의 §4.1·4.2 때문입니다.

---

## 다시 검토할 때

| 사건 | 다시 봐야 할 부분 |
|------|----------------|
| 측정에서 단일 사용자 CPU > 90% | §6.1 클라 throttle 강제 즉시 |
| 동시 사용자 시연 계획 (베타·MVP 발표) | §5 stress 측정 + §6.2 옵션 결정 |
| Spring 응답 p95 > 50ms | §6.3 (a) async 화 즉시 |
| 운동 종목 추가 (런지·플랭크) — sync_rate 관절 수 ↑ | §4.3 DTW 재측정 |
| GPU 인스턴스 도입 가능성 | §6.2 (a)를 다시 검토 |

---

## 결정 로그

- **2026-05-25**: TTS 작업으로 AI 부하가 늘어날까 걱정돼 *기존 시스템 부하*를 별도 문서로 분석. 측정은 하지 않음. 23-ai-tasks-detail.md에 측정 작업을 만들고, 측정한 뒤 §7을 고칠 예정.
- **2026-08-23**: **「측정 미실시」가 석 달 동안 고쳐지지 않았습니다.** §5 계획 다섯 중 넷은
  2026-08-11~18 사이에 **다른 문서·다른 이름으로 이미 측정됐는데**(從 R5·R6·R7 · P6 배포 구성 라운드
  1·2차 · 프레임 경로 프로파일) 이 문서에 옮겨 적지 않았습니다. §7을 어디서 무엇을 쟀는지 정리한 표로
  바꾸고 상태 줄을 정정했습니다. **측정을 새로 한 것이 아니라 이미 있던 측정을 옮겨 적은 것**입니다.
  「23-ai-tasks-detail.md에 측정 작업 신설」은 하지 않았습니다. 실제 측정은
  [`AWS-RIDE-ALONG.md`](../../loadtest/AWS-RIDE-ALONG.md) 목록에 따라 했습니다.
- TTS 작업 자체는 부하 위험이 없으므로(§8) tts-design.md의 분기 1·2·3·7을 미루는 이유가 될 수 없습니다.

---

## 관련 문서

- [`./tts-design.md`](./tts-design.md) — TTS 분기 결정 (이 문서가 §8에서 부하 기여도 보장)
- [`./ai-backend-coupling.md`](./ai-backend-coupling.md) — 분기 D (세션 상태 외부화), 분기 H2 (프론트 직결), 분기 A (콜백 신뢰성)
- [`../tasks/23-ai-tasks-detail.md`](../tasks/23-ai-tasks-detail.md) — 측정 작업 신설 대상
- [`../../ai-server/app/api/endpoints/pose.py`](https://github.com/Shadowfit/init/blob/4af22995/ai-server/app/api/endpoints/pose.py) — 부하 측정 instrumentation 대상
- [`../../ai-server/app/core/dtw_calculator.py`](../../ai-server/app/core/dtw_calculator.py) — DTW 비용 측정 대상
