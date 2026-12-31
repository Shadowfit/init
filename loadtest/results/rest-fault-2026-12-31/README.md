# REST 전환 뒤 Spring ↔ AI 장애 주입 — 2026-12-31

도구와 판정 기준은 [`loadtest/fault`](../../fault/README.md). 속도·처리량은 재지 않았다. 시나리오당 1판, 세션 18개·운동 60초.

## 결과 (EC2 c7i.xlarge 1대, `aws/`)

| 시나리오 | 판정 | rep | 어긋난 세션 | 피드백 없음 | 장애 중 있었던 일 |
|---|---|--:|--:|--:|---|
| control | 통과 | 396 | 0/18 | 0/306 | 없음 |
| callback_slow | 통과 | 396 | 0/18 | 0/306 | 좌표 묶음 306건 미룸, 전부 늦게 저장 |
| command_down_at_stop | **실패** | 396 | 0/18 | 0/306 | 아웃박스 `failed` 36 (아래) |
| command_slow_at_stop | 통과 | 396 | 0/18 | 0/306 | 종료 호출 6번 시간 초과, 재시도로 전달 |
| worker_kill | 통과 | 366 | 0/18 | 0/282 | 6세션 재부착 |
| backend_restart | 통과 | 396 | 0/18 | 0/306 | 좌표 묶음 270건 미룸, 전부 늦게 저장 |
| ai_restart | 통과 | 308 | 0/18 | 0/236 | 18세션 재부착 |

`worker_kill`·`ai_restart` 의 rep 이 적은 것은 AI 가 내려가 있던 동안의 동작이 세어지지 않아서다. 앱이 받은 만큼은 DB 에 다 있다.

상자에 올린 코드는 `aws/commit.txt` 의 커밋에 당시 커밋하지 않은 `loadtest/fault/` 를 얹은 것이다.

판을 돌린 뒤 리뷰를 받아 도구를 고쳤다(지표 수집 실패는 실패 처리, 판마다 증가분 비교, 중계기의 연결 중 끊김 등). 위 결과는 고치기 전 도구의 것이고, 저장된 결과 9개는 모두 지표가 수집돼 있다.

## command_down_at_stop

`failed` 36 은 `shadowfit_ai_reattach_result_total{outcome="not-reattachable"}` 36 과 같다. 종료 직전 호출 실패로 서킷이 열려
재부착이 적재됐고, 처리 전에 운동이 끝났다. 유실은 없지만 알람 `OutboxFailedNew > 0` 이 울릴 수 있다(코드로 확인, 알람은 안 울려 봄) —
[#1710](https://github.com/Shadowfit/init/issues/1710).

## 로컬 (`local/`)

i3 PC 에서 `control`(rep 390)·`callback_down`(rep 395, 좌표 묶음 244건 미룸·전부 저장) 통과. 이 두 판 때의 도구에는 피드백 확인이 없었다.

## 한계

- 각 1판이다.
- 연결이 끊긴 동안 운동이 끝나는 경우의 완료 콜백(`CompleteAnalysis`)은 시험하지 않았다. 콜백 판은 종료가 복구 뒤였다.
- 피드백 확인은 앱 응답에 실리는 «회차의 첫 결함» 만 본다.
- 좌표 입력은 녹화 스쿼트 하나다.
