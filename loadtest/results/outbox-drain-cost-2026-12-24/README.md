# 종료 알림 한 건은 어디서 시간을 쓰나 — 행별 커밋 대 묶음 커밋 (#573)

2026-12-24, 로컬(i3-6100 2코어, Docker `mysql:8.4.13`). 측정판: `OutboxDrainCostRaceTest`(평소엔 건너뜀).

```
OUTBOX_DRAIN_PROBE=true ./gradlew :backend:test --tests '*OutboxDrainCostRaceTest'
```

## 결론

- **이 PC 에서 병목은 행마다 하는 커밋이다.** AI 응답 3ms 일 때 건당 송신 약 4ms, 기록 125~145ms. 디스크 동기화를 끄면
  기록이 17~32ms 로 준다.
- **묶음 커밋은 초당 6.2~6.9건 → 30.6~45.5건**(AI 3ms, 두 판). 단 **tick 사이 1초 대기를 뺀 값**이다.
- 1초 대기를 넣어 계산하면(`20 ÷ (20 ÷ 초당 건수 + 1초)`) **초당 약 5건 → 12~14건**이다. 실측이 아니라 계산이다.
  배치 20건·대기 1초인 한 초당 20건을 넘을 수 없다.
- AI 가 50ms 로 느려지면 묶음 커밋은 3.5~5.1 → 10.9~14.0건에 그친다. 그때는 동시 발행이 더 빠를 수 있으나 두 판이
  7.5 와 25.3 으로 갈려 이 판만으로는 말할 수 없다.

## 전체 값

판마다 60건. 순서 영향을 줄이려고 두 번째 회차는 순서를 뒤집었다. `PER_ROW_COMMIT`·`BATCH_COMMIT` 은 제품 발행기 코드
(`AbstractOutboxPublisher.tick`)를 그대로 돌리고 묶음 여부만 바꿨다. `PARALLEL_PUBLISHERS` 는 행별 커밋 발행기 4개다.

| 방식 | AI 응답 | 디스크 동기화 | 초당 건수 | 선점/건 | 송신/건 | 기록/건 |
|---|---|---|--:|--:|--:|--:|
| PER_ROW_COMMIT | 3ms | 켬 | 6.9 | 16.48ms | 3.97ms | 125.05ms |
| PER_ROW_COMMIT | 3ms | 켬 | 6.2 | 13.05ms | 3.65ms | 144.51ms |
| BATCH_COMMIT | 3ms | 켬 | 30.6 | 13.04ms | 4.03ms | 15.28ms |
| BATCH_COMMIT | 3ms | 켬 | 45.5 | 6.67ms | 3.63ms | 11.48ms |
| PARALLEL_PUBLISHERS | 3ms | 켬 | 11.1 | 33.81ms | 4.03ms | 233.29ms |
| PARALLEL_PUBLISHERS | 3ms | 켬 | 18.9 | 21.27ms | 3.55ms | 136.42ms |
| PER_ROW_COMMIT | 3ms | 끔 | 26.0 | 2.34ms | 3.88ms | 31.79ms |
| PER_ROW_COMMIT | 3ms | 끔 | 44.8 | 1.36ms | 3.74ms | 16.87ms |
| BATCH_COMMIT | 3ms | 끔 | 124.3 | 2.49ms | 3.90ms | 1.40ms |
| BATCH_COMMIT | 3ms | 끔 | 90.2 | 1.12ms | 3.83ms | 5.94ms |
| PARALLEL_PUBLISHERS | 3ms | 끔 | 99.2 | 5.70ms | 3.92ms | 20.39ms |
| PARALLEL_PUBLISHERS | 3ms | 끔 | 59.2 | 28.57ms | 3.76ms | 23.13ms |
| PER_ROW_COMMIT | 50ms | 켬 | 5.1 | 8.93ms | 57.20ms | 128.36ms |
| PER_ROW_COMMIT | 50ms | 켬 | 3.5 | 21.59ms | 58.45ms | 205.21ms |
| BATCH_COMMIT | 50ms | 켬 | 14.0 | 3.70ms | 62.79ms | 4.50ms |
| BATCH_COMMIT | 50ms | 켬 | 10.9 | 14.32ms | 61.62ms | 15.79ms |
| PARALLEL_PUBLISHERS | 50ms | 켬 | 25.3 | 6.77ms | 57.48ms | 59.07ms |
| PARALLEL_PUBLISHERS | 50ms | 켬 | 7.5 | 46.41ms | 57.49ms | 297.05ms |
| PER_ROW_COMMIT | 50ms | 끔 | 13.7 | 1.10ms | 55.97ms | 15.85ms |
| PER_ROW_COMMIT | 50ms | 끔 | 7.4 | 1.79ms | 58.69ms | 74.50ms |
| BATCH_COMMIT | 50ms | 끔 | 14.9 | 1.90ms | 64.29ms | 0.82ms |
| BATCH_COMMIT | 50ms | 끔 | 9.1 | 4.55ms | 102.99ms | 2.22ms |
| PARALLEL_PUBLISHERS | 50ms | 끔 | 26.0 | 4.32ms | 57.46ms | 58.00ms |
| PARALLEL_PUBLISHERS | 50ms | 끔 | 22.3 | 2.45ms | 58.53ms | 57.37ms |

단일 커밋: 동기화 켬 139.44ms · 끔 18.54ms.

## 읽을 때 주의

- **절대값은 이 PC 의 디스크 값이다.** 같은 방식의 두 판이 최대 3배 넘게 갈린다. 방식 사이의 차이만 본다.
- **AI 는 정해진 시간만큼 자는 가짜다.** 3ms 는 실측(2.75ms, [ai-stop-drain](../ai-stop-drain-2026-08-23/README.md))에서 왔고
  50ms 는 가정이다. 실제 AI 서버의 처리 한계는 안 보인다.
- **EC2 는 재지 않았다.** [2차 측정](../outbox-throughput-fine-2026-08-26/README.md)은 «MySQL CPU 가 여유로우니 AI 쪽» 이라고
  좁혔는데, 커밋이 디스크를 기다리는 시간은 CPU 에 안 잡히므로 그 근거로 커밋을 배제할 수는 없다. EC2 의 병목은 미확인이다.
