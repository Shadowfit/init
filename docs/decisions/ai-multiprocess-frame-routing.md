# AI 프로세스 분리 후 프레임 라우팅: 발견한 버그 셋과 해결

작성일: 2026-08-26
상태: 🟢 로컬 반영 완료, AWS 측정(P6 coresidency) 진행 중
대상: [`per-process-ceiling-cause.md`](./per-process-ceiling-cause.md)에서 N=3으로 결론 낸 뒤
실제 배포에 적용하면서 찾은 문제들입니다.

---

## 0. 배경

`proc-count-sweep-2026-08-24`에서 프로세스를 나누면(N=3) GIL 병목이 풀리는 것을 측정했지만,
**AI만 단독으로 띄운 서버**에서 잰 결과였습니다. 이 문서에는 실제 배포(Spring·프론트·nginx를 모두 거치는 전체
경로)에 적용하면서 EC2 격리 환경에서 찾은 버그 셋을 적습니다.

## 1. 버그 ①: 프레임이 세션과 상관없이 여러 프로세스로 흩어짐

**증상**: `--workers 3`(SO_REUSEPORT, 포트 공유)으로 띄우면 Spring→AI 제어 경로(gRPC:
StartAnalysis)는 채널 풀을 써서 세션마다 같은 프로세스로 갑니다. 하지만 **프론트→AI 프레임 경로
(HTTP `/api/v1/pose`, Spring을 거치지 않음)는 세션이 어느 프로세스에 있는지 모릅니다.** 커널이 새 연결을 프로세스에
무작위로 나눠 보내, 세션의 상당수가 다른 프로세스로 가서 `NO_LEASE`로 거절됩니다.

**측정**: 세션 6개로 Start와 프레임을 보내 보니 NO_LEASE가 4/6(67%)이었습니다.

**원인**: `pose.py`의 `/pose` 핸들러는 `get_registry().get(session_id)`를 쓰는데, 이 레지스트리는
프로세스마다 따로 갖는 메모리입니다. StartAnalysis가 프로세스 K에 세션을 만들어도, 프레임이 다른 프로세스로
가면 그 프로세스의 레지스트리에는 세션이 없습니다.

**해결**: AI가 SO_REUSEPORT로 포트를 공유하지 않고 **워커마다 다른 포트**(8000/8001/8002 HTTP,
8585/8586/8587 gRPC)를 쓰게 했습니다(`ai-server/entrypoint.sh`). 앞에는 nginx를 뒀습니다. Spring이 세션
시작 응답에 `aiWorkerIndex`(0~2)를 넣어 보내고, 프론트가 모든 `/pose` 요청의 `X-AI-Worker`
헤더에 그 값을 넣으면 nginx가 해당 포트로 보냅니다(`nginx-ai/default.conf`).

## 2. 버그 ②: Spring 채널 풀이 모두 같은 포트로 연결됨

**증상**: 버그 ①을 고친 뒤에도 세션 6개가 **모두 같은 프로세스(pid=7)로** 갔습니다.

**원인**: `ExerciseAnalysisService.initAiChannelPool()`이 채널 3개를 만들 때 인덱스와
상관없이 **모두 같은 포트**(`fastApiAddress`에서 읽은 8585)로 연결했습니다. AI가
SO_REUSEPORT로 포트 하나를 공유할 때는 커널이 연결을 나눠 줘서 문제가 드러나지 않았습니다. AI의
포트를 나눈 뒤에는 채널도 각각 다른 포트로 연결해야 했습니다.

**해결**: `port = basePort + i`로 바꿔 채널 인덱스 i가 gRPC 포트 base+i로 연결되게 했습니다.

## 3. 버그 ③: 부하 rig가 session_nonce를 보내지 않음

**증상**: 버그 ①·②를 고친 뒤에도 `coresidency-2026-08-15/load_ai.py` 부하 테스트에서
"세션이 시작되지 않았습니다 (StartAnalysis 먼저 호출 필요)"가 나오며 프레임이 모두 실패했습니다.

**원인**: `pose.py`는 `session_nonce`(#187, 세션 소유권 검증)를 요구하는데, 이 rig는 그
기능을 넣기 전에 만들어 프레임 payload에 `session_nonce`를 보내지 않았습니다.
`classify()`는 "분석기가 없습니다"(nolease)와 문구가 달라 다른 종류로 분류했지만,
버그 ①과 마찬가지로 세션 소유권을 확인하지 못한 것이 원인입니다.

**해결**: `session_worker`가 세션 생성 응답의 `sessionNonce`를 저장했다가 모든 `/pose` 요청에
함께 보내도록 고쳤습니다.

**검증**: 9세션으로 15초 동안 스모크 테스트를 했습니다. 검출 성공 100%, 모두 `ok`, 실패 0건이었습니다.

## 4. 메모리를 한도보다 많이 잡는 문제

**증상**: `mediapipe_detector.py`의 `memory_ceiling()`은 컨테이너 메모리 한도를 이 프로세스가
혼자 쓴다고 보고 계산합니다. 워커 3개가 각자 이렇게 계산하면 합계가 한도를 넘습니다.

**측정**: `POSE_DETECTOR_POOL_SIZE=160`, `AI_MEM_LIMIT=20000m`에서 워커 3개가 각자
160개씩 만들려고 해 약 47.4GB, 한도 20GB의 **2.4배**가 필요했습니다.

**해결**: `AI_WORKER_COUNT` 설정을 추가해 `memory_ceiling()`이 한도를 워커 수로 나누게
했습니다. 다시 확인하니 워커당 66개, 3워커 합계 약 19.85GB로 한도 안에 들어왔습니다.

## 5. 아직 고치지 않은 것 (다른 세션 리뷰, `docs/decisions/ai-multiprocess-deployment-review.md`
참고 — `docs/ai-multiprocess-deployment-review` 브랜치)

- **cid(correlation id)가 전달되지 않음**: `ManagedChannelBuilder`로 직접 만든 채널에는
  `@GrpcGlobalClientInterceptor`(net.devh 전용)가 적용되지 않아, 채널 풀로 보내는 gRPC 호출에
  correlation id가 붙지 않습니다. 장애가 나면 Spring과 AI 로그를 이어서 볼 수 없습니다.
- **서킷브레이커가 워커 3개를 하나로 봄**: 워커 1개만 죽어도 전체가 막히거나, 반대로
  실패율이 낮게 계산돼 열리지 않을 수 있습니다.
- **워커 수(3)를 여러 곳에 따로 적음**: `ai-server/entrypoint.sh`의 `WORKER_COUNT`,
  Spring의 `AI_CHANNEL_POOL_SIZE`, `nginx-ai/default.conf`의 `map` 블록을 손으로
  맞춰야 하고 자동으로 맞추는 장치가 없습니다.
- **라우팅 키가 다름**: `extractReferenceData`만 `exerciseId`로 라우팅하고 나머지는
  `sessionId`로 라우팅합니다(의도한 것일 수 있지만 문서에 적혀 있지 않습니다).

## 6. 아직 측정하지 않은 것

- **N=3으로 다른 서비스와 함께 띄웠을 때(coresidency)의 최대 동접**: N=3(451.2 rps, AI 단독)과 함께 띄울 때 줄어드는 정도
  (89~105/156, N=1 기준)는 각각 측정했지만 둘을 합쳐 측정한 적은 없습니다. `P6 coresidency` 측정을
  진행하고 있습니다(위 상태 참고).
  ⚠️ **보정값이 없습니다**(08-26 이전 측정). 측정 시점에 따라 **±10%** 정도 다를 수 있다고 보고 읽어야 합니다. [인용 규칙 ㉠ §8](./round-to-round-nonreproducibility.md#8--채택--인용-규칙--2026-09-14-사용자-결정).
