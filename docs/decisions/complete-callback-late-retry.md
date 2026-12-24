# CompleteAnalysis 콜백 유실: «느린 재시도» (#799)

작성일: 2026-11-22
상태: ✅ **구현됨** (사용자 결정: 추천안 C2, 재시도 정책 확장 + 유실 지표)
관련 문서: 이슈 #799 · [`ai-backend-integration.md`](../architecture/ai-backend-integration.md) · 안건 문서 «AI 서버 합의 안건» 안건 C

## 문제

AI가 Spring에 보내는 완료 통보(`CompleteAnalysis`)는 **세션당 한 번뿐**이라, 실패하면 운동 결과(rep·점수)가 사라집니다. Spring이 AI에 보내는 종료 통보는 아웃박스가 전달을 보장하지만 이쪽에는 그런 장치가 없었습니다. 바로 재시도하는 횟수는 3회(최대 약 19초)였고, 모두 실패하면 ERROR 로그만 남기고 포기했습니다. Spring이 배포·재기동 중이면(앱 기동 측정값 12~18초) 이 시간 안에 돌아오지 못할 수 있습니다.

## 결정

1. **즉시 재시도(3회·약 19초)는 그대로 두고, 모두 실패하면 포기하지 않고 «느린 재시도»를 합니다.** `COMPLETE_RETRY_WINDOW_SEC`(기본 600초) 동안 `COMPLETE_RETRY_INTERVAL_SEC`(기본 30초) 간격으로 같은 요청을 다시 보냅니다. 재시도 시간을 0으로 두면 느린 재시도를 끕니다(예전 동작).
2. **느린 재시도는 타이머로 실행해 풀의 워커를 차지하지 않습니다.** 콜백 풀은 워커 수가 고정이라, 워커가 몇 분씩 sleep하면 Spring이 내려가 있는 동안 **다른 세션의 콜백까지** 큐에서 기다립니다. 즉시 재시도가 끝나면 호출을 반환하고, 그 뒤에는 `threading.Timer`가 한 번씩 시도합니다(시도마다 데드라인을 따로 둡니다).
3. **재시도 시간 600초는 Spring 유휴 타임아웃(`exercise.session.timeout.idle-minutes` = 10분)에 맞춘 값입니다.** 이 안에 성공하면 사용자에게 세션이 FAILED로 보이지 않습니다. 넘긴 뒤에도 복구할 수는 있습니다. `SessionService.completeSession`이 FAILED로 끝난 세션도 COMPLETED로 바꾸기 때문입니다(낙관적 락 충돌 처리). 하지만 그동안 화면에는 FAILED로 보이고 결과를 메모리에 계속 둬야 해서 여기까지만 재시도합니다. Spring 설정을 바꾸면 이 값도 바꿔야 합니다. 간격 30초는 Spring 기동(12~18초)보다 길게 잡은 것이고 다른 근거는 없습니다.
4. **중복된 요청은 Spring의 멱등 처리로 걸러집니다.** 같은 요청·같은 metadata(correlation id)를 다시 보내고, `applyComplete`는 이미 COMPLETED면 아무것도 바꾸지 않습니다.

## 지표

`shadowfit_ai_spring_callback_total{rpc="CompleteAnalysis", outcome}`:

| outcome | 뜻 |
|---|---|
| `ok` | 즉시 재시도 안에 성공 |
| `retried` | 한 번 실패하고 다시 시도하는 중(즉시·느린 재시도 모두) |
| `deferred` | 즉시 재시도를 다 쓰고 느린 재시도로 넘어감 — **아직 유실은 아닙니다** |
| `recovered_late` | 느린 재시도로 성공 — 이번 변경으로 복구한 결과입니다 |
| `rejected` | Spring이 영구 실패로 답함(NOT_FOUND 등) — 재시도하지 않음 |
| `exhausted` | **느린 재시도까지 모두 실패해 유실.** 이전에는 즉시 재시도 3회 뒤에 셌지만 이제는 실제로 유실된 것만 셉니다 |

게이지 `shadowfit_ai_complete_callback_late_pending`은 지금 느린 재시도를 기다리는 결과 수입니다. 0이 아닌 상태가 오래가면 Spring이 계속 받지 못하는 것입니다.

## 이 결정으로 해결하지 못하는 것

- **AI 프로세스가 죽거나 재시작하면 대기 중인 결과는 사라집니다**(메모리에만 있습니다). 이것까지 막으려면 디스크 같은 영구 큐(AI 쪽 아웃박스, 후보 C3)가 필요한데 만들지 않았습니다.
- 재시도 시간 안에 Spring이 돌아오지 않으면 여전히 유실됩니다(`exhausted`). 얼마나 자주 생기는지는 **운영 지표가 있어야 알 수 있습니다.** `exhausted`와 `recovered_late`를 본 뒤 C3·C4(Spring이 결과를 가져가기)를 할지 정합니다.
- `COMPLETE_RETRY_*`를 운영에서 바꾸려면 compose가 컨테이너에 넘겨야 합니다. 지금 `docker-compose*.yml`은 이 값들을 넘기지 않아 `.env` 값이 무시되고 기본값이 쓰입니다(세션 정리 설정 `SESSION_IDLE_TTL_SEC` 등도 같습니다).
- 실제 Spring을 내렸다 올리는 시험은 하지 않았습니다. 스텁으로 언제 몇 번 보내는지만 확인했습니다.
