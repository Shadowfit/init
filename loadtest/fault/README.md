# REST 전환 뒤 Spring ↔ AI 장애 주입

[ADR-0015](../../docs/adr/0015-replace-grpc-with-restclient.md) 로 전송이 HTTP 가 됐다. 전환 전후 [부하 비교](../results/rest-transition-load-2026-12-30/README.md)는
장애를 넣지 않았고, 예전 장애 실험(`infra/ops-lab/a4-slow-ai`·`a5-result-loss`)은 gRPC 포트를 중계해 지금 코드에는 돌지 않는다.
이 도구는 **운동 중에 장애를 넣고 잃거나 어긋난 것이 있는가**를 본다. 속도·처리량은 재지 않는다.

## 실행

Docker 가 떠 있어야 한다. 저장소 루트에서, httpx 가 있는 파이썬(ai-server venv)으로.

```powershell
python loadtest/fault/run.py up
```

```powershell
python loadtest/fault/run.py run
```

```powershell
python loadtest/fault/run.py down
```

`shadowfit-fault` 프로젝트로 따로 띄운다(백엔드 18180 · actuator 19190 · ai-nginx 18100 · MySQL 13316). 저장소의 `.env` 는 쓰지 않는다.

EC2 한 대에서 돌리려면(띄우고, 돌리고, 결과를 가져온 뒤 terminate 한다. 작업 폴더는 저장소 밖에 둔다):

```bash
bash loadtest/fault/aws.sh <작업 폴더> control callback_slow worker_kill
```

결과: [`rest-fault-2026-12-31`](../results/rest-fault-2026-12-31/README.md).

## 시나리오

| 이름 | 넣는 장애 | 보려는 것 |
|---|---|---|
| `control` | 없음 | 도구가 정상일 때 통과하는가. 여기서 실패하면 다른 판은 읽지 않는다 |
| `callback_down` | AI → 백엔드 25초 끊김 | 좌표·완료 콜백의 재시도 |
| `callback_slow` | AI → 백엔드 답이 7초 늦음 | 호출자가 포기한 뒤의 중복 저장 |
| `command_down_at_stop` | 백엔드 → AI 가 종료 전후 35초 끊김 | 아웃박스 재시도, 서킷 |
| `command_slow_at_stop` | 백엔드 → AI 답이 7초 늦음 | 중단이 두 번 가도 괜찮은가 |
| `worker_kill` | 워커 하나 SIGKILL | 앱의 재부착으로 이어 세는가 |
| `backend_restart` | 백엔드 컨테이너 재시작 | 배포 중 요청 |
| `ai_restart` | AI 컨테이너 재시작 | 배포 중 세션·파일에 남긴 결과 |

## 판정 (값이 아니라 사건의 유무)

1. 모든 세션이 `COMPLETED`
2. `total_reps` = 앱이 마지막으로 받은 `rep_count`
3. `pose_data` 의 rep 번호가 1..N 으로 빠짐없음
4. `outcome="exhausted"` 콜백 0, 아웃박스 `outcome="failed"` 0
5. 앱이 응답에서 받은 피드백(회차·유형)이 `session_feedback_logs` 에 모두 있음 — 응답에는 회차의 첫 결함만 실려 나머지는 보지 못한다
6. rep 이 0인 판은 확인한 것이 없으므로 실패

실패는 «결함» 이 아니라 «볼 것이 있다» 다. 예를 들어 워커를 죽인 순간 메모리에만 있던 좌표는 사라질 수 있고, 판정에 그대로 걸린다.

## 알고 쓸 것

- 세션 18개·운동 60초·장애 25초·지연 7초는 Claude 선택이다(사용자 미확정).
- 시나리오당 1판이다. 실패가 나오면 같은 시나리오를 3판 다시 돌려 재현되는지 본다.
- 재시작한 프로세스의 지표는 0부터라, 그 판의 4번은 약하다. DB 대조(1~3번)가 본 판정이다.
- 앱의 재시도는 흉내만 낸다: 재부착(5초·3번)과 종료 요청 재시도. 좌표 묶음은 실패해도 다시 보내지 않는다.
- 쓰는 좌표는 녹화한 스쿼트 하나다.
