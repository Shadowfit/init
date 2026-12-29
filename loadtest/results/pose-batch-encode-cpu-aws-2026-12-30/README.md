# AI → Spring 좌표 묶음 전송의 클라이언트 CPU: gRPC 와 JSON (AWS, 2026-12-30)

AI 서버가 rep 마다 보내는 `SavePoseDataBatch` 를 REST/JSON 으로 바꾸면 AI 쪽 CPU 가 얼마나 더 드는지 쟀다.

## 조건

- EC2 `c7i.xlarge` 1대(ap-northeast-2), 클라이언트는 vCPU 0, 받는 흉내 서버는 vCPU 1 에 고정
- 크기: 한 묶음 15·37·90 프레임(프레임마다 랜드마크 33개, 값은 고정 시드의 무작위 수)
- 팔 셋: `grpc`(지금 방식), `rest_str`(좌표 JSON 문자열을 JSON 필드에 넣음, httpx), `rest_obj`(좌표를 객체로 넣고 한 번만 직렬화, httpx)
- 버림 블록 뒤 세 팔의 순서 6가지를 2번 = 팔마다 12블록, 블록당 1,000회. 요청은 하나씩 차례로
- 재현: `bench.py` 를 `ai-server/exercise_pb2*.py` 와 같은 폴더에 두고 `python bench.py --server-cpu 1`

## 결과 — 묶음 1개당 AI 쪽 CPU 시간(ms, 중앙값)

| 프레임 | grpc | rest_str | rest_obj |
|--:|--:|--:|--:|
| 15 | 0.32 | 0.63 | 0.53 |
| 37 | 0.80 | 1.10 | 0.89 |
| 90 | 1.71 | 2.08 | 1.61 |

블록 범위까지 든 전체 값은 `summary.txt`·`result.json` 에 있다.

## 읽을 때 주의

- 받는 서버는 흉내다. **Spring 이 JSON 을 읽는 비용은 재지 않았다.**
- 한 대에서 한 번 실행했다. 동시 요청·실제 관절 좌표·압축은 다루지 않는다.
- HTTP 클라이언트를 httpx 로 고정했다. 다른 클라이언트면 값이 달라질 수 있다.
- 지연이 아니라 CPU 를 보려는 판이다. `send_wall` 은 같은 박스 루프백 값이다.
