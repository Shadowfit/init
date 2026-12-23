# Spring ↔ FastAPI 결합 변경 이력

## 2026-12-20 — 사진 경로(`POST /pose`)와 세션별 검출기 풀 삭제

관절 인식을 앱으로 옮긴 ADR-0014 의 마무리. 앱은 이미 좌표 경로(`POST /pose/frames`, 2026-12-10)를 기본으로 썼고, 사진 경로는
좌표 경로를 못 쓰는 기기용 대체 경로였다. 사용자 결정(2026-12-20): 사진 경로를 걷어내고, 느린 기기는 lite 모델 2fps 까지 쓰고 그
미만이면 «지원하지 않는 기기» 로 안내한다.

- **AI**: `app/api/endpoints/pose.py`(사진 핸들러)·`PoseRequest`·`PoseResponse`·세션별 검출기 풀(`DetectorPool`·`lease_detector`·
  `release_unused_seat`·풀 지표 `shadowfit_ai_detector_pool_*`)·사진 경로 도착 간격 상한(`accept_frame`)·측정 팔(`RESPONSE_MODE`·
  `POSE_NULL_HANDLER`·`POSE_ALLOW_STATELESS`)·`POSE_DETECTOR_POOL_SIZE` 삭제. 공용 뒷처리(`finish_rep`·`_owns_session`·미인정 기록·
  피드백 재전송)는 `frame_common.py` 로 옮겼다. 정답지 추출용 `get_detector()` 는 남는다.
- **Spring 이 보는 차이**: `StartAnalysis` 가 `RESOURCE_EXHAUSTED`(풀 소진)로 abort 하지 않고, `ReattachAnalysis` 가 «동시 세션 상한»
  `success=false` 를 내지 않는다. 그 밖의 RPC·proto·nonce·워커 라우팅은 그대로다. `AnalyzeRequest.input_source` 는 계속 받지만
  이제 자리 잡기를 가르지 않는다(로그에만 남는다).
- **인증**: `/api/v1/pose` 가 세션 경로 목록에서 빠졌다 — 그 주소로 오는 요청은 내부 토큰 없이는 401.
- **운영 설정**: compose 의 `POSE_DETECTOR_POOL_SIZE`·`RESPONSE_MODE`·`POSE_NULL_HANDLER` 를 뺐다. `AI_MEM_LIMIT` 은 «옆 컨테이너를
  굶기지 않는 상한» 으로 남기고, 테라폼의 옛 풀 공식은 재측정 전까지 그대로 둔다(지금은 과대 추정). nginx-ai `client_max_body_size 21m`
  도 내부 경로 본문 상한을 안 재서 그대로 뒀다.

## 2026-11-23 — 세션 ↔ AI 워커 배정을 «매번 계산» 에서 «시작 때 기록» 으로

재부착·중단·폰에 내려가는 `aiWorkerIndex` 가 전부 `sessionId % N` 을 **그때그때 다시 계산**하던 것을, 세션 시작 때 한 번 정해
`exercise_sessions.ai_instance_endpoint`(V14, 지금까지 항상 NULL)에 `host:port` 로 **기록**하고 이후엔 그 값을 읽도록 바꿨다.

- **배치는 그대로다** — 정책은 예전과 같은 해시(`sessionId % N`)라 어느 세션이 어느 워커로 가는지는 안 바뀐다. 달라지는 건
  `AI_WORKER_COUNT` 가 바뀌어도(롤링 배포 중 N 불일치 포함) **진행 중 세션이 시작 때 붙은 워커에 그대로 붙어 있다**는 점.
  전엔 N 이 바뀌면 같은 세션이 다른 워커로 계산돼 «AI 가 세션을 모른다» 로 반려됐다.
- **폰·nginx 계약은 그대로** — 응답의 `aiWorkerIndex` 와 `X-AI-Worker` 헤더, nginx 인덱스→포트 맵 모두 불변. 값만 기록에서 나온다.
  (`ai-sticky-routing.md` §3 의 «라우팅 주체가 없다» 는 2026-08-26 `X-AI-Worker` 도입으로 이미 풀려 있었다 — 남은 건 «기록» 뿐이었다.)
- **기록이 없는 옛 세션·기록이 현재 풀에 없는 경우** → 해시로 되돌아간다(후자는 경고 로그). DB 읽기 실패는 해시로 «대신» 가지 않고
  예외를 던진다 — 틀린 워커로 보내면 세션이 FAILED 로 걷힌다. 아웃박스는 예외를 재시도로 처리한다.
- **`@Version` 은 안 오른다** — `@OptimisticLock(excluded = true)`. 배정 갱신이 AI 완료 콜백·타임아웃 스케줄러의 낙관적 락 재시도율을 올리지 않게.
- **하지 않은 것** — 장애 시 **다른 워커로 재배정**은 이번에 안 넣었다(지금은 서킷 OPEN 뒤 같은 워커 재기동을 기다려 `ReattachAnalysis`, #581).
  재배정은 `@Version` 충돌 실측(§10-6 ⑥-(c))이 선행돼야 한다. proto 변경 없음.
- 코드: `AiWorkerEndpoints`(값 계산), `SessionService.createSession`(기록), `ExerciseAnalysisService.routeKeyFor`(읽기),
  `SessionRepository.findAiInstanceEndpointById`. 결정: [`../decisions/ai-sticky-routing.md`](../decisions/ai-sticky-routing.md) §8 ㉮·㉯.

## 2026-10-21 (3) — «미인정 시도» 를 세어 보여주고 리포트에 반영 — 새 RPC `SaveRejectedAttempt`

«자세가 나쁘면 안 세져서 리포트가 좋게만 나온다» 는 지적으로, 세지 않은 시도가 리포트·DB 어디에도 남지 않는다는 것을 확인했다.
횟수 규칙은 그대로(바닥 연속 두 표본·선 자세 고관절 150° — 같은 날 완화했다가 2026-09-21 사람 판정과 어긋나 되돌림)이고,
내려갔다 올라왔지만 인정되지 않은 시도를 **미인정 시도**로 센다.

- **AI**: `SquatCounter.rejected_event/rejected_count`(사유 `DEPTH_NOT_CONFIRMED`·`SPLIT_STANCE`), 인정 반복과 같은 식으로 채점해
  가장 깊은 순간 하나로 요약 → `spring_client.send_rejected_attempt` → **새 RPC** `SaveRejectedAttempt(RejectedAttemptRequest)`.
  앱 응답 `PoseResponse.rejected_count·rejected_reason`. 재부착은 `ReattachRequest.initial_rejected_count`(14)에서 잇는다.
- **Spring**: V35 `exercise_rejected_attempts`(세션·번호 유일 — 재전송 멱등), 세션 평균·최대·최소 싱크로율은 «모든 시도» 로 집계
  (`total_reps`·세트는 인정 반복만), 리포트에 `rejectedReps`·사유별 개수, `repTrend`·깊이·체간 회차에 `counted:false` 항목.
- **왜 플래그가 아니라 별도 RPC**: 구버전 Spring 은 `SavePoseDataBatch` 의 모르는 필드를 무시하므로 플래그 방식이면 미인정 프레임이
  정상 반복으로 저장된다. 별도 RPC 면 구버전은 `UNIMPLEMENTED` 로 거절할 뿐이고 AI 는 한 번 경고하고 버린다 — **어느 쪽을 먼저 배포해도 안전**.
- 실촬영: normal 5·5·side 5회·미인정 0, shallow_01 0회·미인정 2. 결정: [`../decisions/counted-reps-vs-scored-attempts.md`](../decisions/counted-reps-vs-scored-attempts.md) §6.

## 2026-10-21 (2) — 싱크로율·깊이 점수를 같은 잣대로, 찍힌 프레임 수에 흔들리지 않게

사용자 리포트에서 같은 깊이(무릎 76°·74°)의 두 반복이 싱크로율 73·90 으로 갈렸고, 싱크로율 63.5 «자세 보정 필요» 인
반복(무릎 85°)이 깊이 점수는 100 «매우 정확해요» 였다. 원인 셋과 고친 것:

1. **궤적 항이 찍힌 프레임 수에 흔들렸다** — 비대칭 DTW 거리를 사용자 프레임으로 평균해서 3fps·반복당 3~5장일 때
   전이 프레임 한 장의 비중이 컸다(4장 반복 78~84 vs 5장 86~92). 사용자 각도 열을 **시간축으로 선형 보간**한 뒤 비교한다
   (`dtw_calculator.densify`, 실시간은 프레임 시각을 넘김). 같은 동작을 3~12장으로 찍었을 때 점수 폭 10~12 → 약 1.
2. **기준보다 깊게 앉으면 궤적 항에서 감점됐다** — 최저점 항은 한쪽만 감점하는데 궤적은 양방향이었다. 궤적 비교 전에
   사용자 각도를 채널마다 **기준의 최솟값에서 자른다**.
3. **깊이 점수의 잣대가 따로 놀았다** — 리포트 깊이 점수는 무릎 100° 이하면 만점이었는데(2D 각도 전환 전 값),
   AI 는 115° 이하만 반복으로 세므로 세어진 반복은 사실상 늘 100점이었다. 이제 **기준 동작 최저 무릎 + 5°** 이하가 만점이고
   1° 얕을 때마다 4점 감점(`SquatDepthAnalysisCalculator`, 기준은 `exercise_references` 에서 AI 와 같은 방식으로 잰다).

더불어 사용자 요청(«조금 더 엄격하게»)으로 허용 오차 무릎 8→**5°**·고관절 10→**8°**, `SYNC_RATE_TAU_DEG` 30→**24**.
실촬영 재현(`scripts/sync_rate_harness.py`, 기준 = 3D 마네킹 최저 무릎 71.2°): 깊고 바른 반복 88.7~94.8, 무릎 76~78° 81~86,
81° 76, 84° 68.5, 93° 47(예전 58). **무릎 허용 5° 는 세 곳이 같이 움직인다** — AI `_KNEE_TOLERANCE_DEG`, 백엔드 깊이 점수의
목표(기준 + 5°), 앱 3D 비교 `POSTURE_AXES`. 앱 3D 비교의 궤적 점수도 같은 보간·바닥 자르기를 쓴다(`trajectoryCurve`).
proto 변경 없음. 리포트 JSON 에 `squatDepthAnalysis.targetKneeDeg` 가 붙는다.

**칼로리.** AI 는 `SessionCompleteRequest.calories_burned` 를 늘 0 으로 보냈다(체중을 모른다 — «칼로리 계산은 추후»).
이제 Spring 이 그 값을 무시하고 완료 시점에 `CalorieEstimator` 로 계산한다 — kcal = MET 3.0 × 3.5 × 체중 ÷ 200 × 분
(2024 Adult Compendium 02056 «맨몸 저항 운동(스쿼트·런지 등), 일반»). 체중이 없으면 세션 값은 null(앱 «칼로리 · 체중 필요»),
일일 합계엔 0. proto 필드는 그대로 두고 읽지만 않는다. 이미 저장된 리포트(`session_reports.detailed_analysis`)는 그때의
규칙으로 남는다 — 새 규칙은 이후 완료되는 세션부터.

## 2026-10-21 — 판정 기준 종목당 하나로 + 기준 영상 추출 실패를 Spring 이 안다

**판정 기준.** 페르소나별 싱크로율 기준(AI 상수 `SYNC_THRESHOLDS` 60/85/70/50)을 없애고 **종목당 정석·위험 두 값**
(`exercises.sync_good_threshold`·`sync_warn_threshold`, V34, 기본 80·60)으로 바꿨다. 같은 자세에 페르소나마다 다른 판정을
주던 것과, DB 의 페르소나 컬럼 4개를 아무도 안 읽던 것(관리자가 고쳐도 무반영)을 함께 정리했다. proto: `AnalyzeRequest`
11·12, `ReattachRequest` 12·13. 0 이면 AI 는 80·60 — 한쪽만 배포돼도 안 깨진다. 앱도 세션 시작·재부착·리포트 응답의 같은
두 값으로 싱크로율 색과 진동 경고를 낸다(병합 때 빠졌던 실시간 색·진동 복구 포함). 페르소나는 피드백 말투만 바꾼다.

**기준 영상 추출.** 관리자 mp4 업로드는 «접수» 뒤 결과를 Spring 이 몰랐다(#772 이후 «Spring 쪽에 완료 신호는 없다»).
이제 실패도 같은 역호출 `ExtractReferenceData` 에 `error_message`(`ExtractRequest` 5번)로 오고, Spring 은
`reference_extraction_status`(EXTRACTING/READY/FAILED, V34)로 남겨 관리자 화면에 사유를 보여준다 — 실패 때 기존 기준은 그대로.
AI 는 업로드 영상을 «기준 모드»(화면 중앙 ROI·몸 너비 상한·벌린 다리 거부를 끔)로 읽어, 사용자용 필터 탓에 반복을 0개
찾던 영상(45° 마네킹: 0 → 2회)도 추출된다. 대신 Spring 이 저장된 좌표로 **최저 무릎각·깊이 판정**(60° 미만 깐깐 / 95° 초과
후함)을 계산해 보여준다 — 45° 마네킹 영상은 107.6°로 «후함», 3D 관절 기준은 71.3°로 «적정».

**3D 마네킹 기준 투영 수정.** 관절을 시상면에 투영할 때 앞뒤 0.35·높이 0.45 로 배율이 달라 AI 가 최저 무릎 71°를 77°로
읽었다(기준이 6° 얕아 후함). 두 축 모두 0.45 로 맞췄다(`admin-web/src/mannequinReference.ts`, `make-ref-sql.cjs`). 실촬영
재현(`ai-server/scripts/sync_rate_harness.py`): 깊은 반복 87~95 그대로, 평행 근처 84~88 → 76~87, 얕은 반복(93°) 75 → 64.

## 2026-10-20 — 싱크로율 채점 기준 변경: 2D 각도·비율 보정·최저점 자세 주축

실촬영 좌표 기록 3개(스쿼트 정상 2·측면 1)로 재현해 보니 기존 싱크로율은 세 영상이 전부 77~90 으로 같았고,
같은 영상 안에서도 **프레임이 많은 반복이 더 높은 점수**를 받았다(13프레임 87.7 vs 5프레임 79.9). 원인 셋:
① `extract_angles` 가 MediaPipe 의 단안 추정 z 를 섞어 무릎 최소각이 18° 같은 불가능한 값이 됐다 ② 세로 사진의
x 축(너비 기준 0~1)을 비율 보정하지 않았다 ③ `dtaidistance.dtw.distance` 는 제곱합의 제곱근이라 프레임 수에 따라
값이 달라졌고, 프레임 평균이라 최저점 깊이 차이가 묻혔다. 바꾼 것: 각도는 **이미지 평면 2D + 너비/높이 보정**
(사용자는 요청 이미지, 기준은 좌표 JSON 끝의 `index=-1` 표식 `image_aspect_ratio` — 없으면 1.0 + 경고),
거리는 **비대칭 DTW 대응 쌍의 평균 |각도 차|**(프레임 수·속도 무관), 싱크로율은
`100 × exp(−(0.6·최저점 무릎 차 + 0.2·최저점 고관절 차 + 0.2·궤적 평균 차) / 30)` (허용 오차 무릎 8°·고관절 10°, 최저점은
이웃 3점 포물선 보간). 최저점 항은 **기준보다 나쁜 방향(얕음)만** 감점한다 — 기준은 과녁이 아니라 바닥이다.
스쿼트 기준 좌표는 **3D 마네킹 시범의 실제 관절(최저 무릎 72°)** 을 시상면에 투영한 가상 랜드마크 43프레임으로
교체했다(`scripts/mannequin-reference/make-ref-sql.cjs`) — 마네킹 영상을 MediaPipe 로 다시 읽으면 20° 넘게 얕게
읽혀서다. 관리자 화면에서 기준 영상을 올리면 그것으로 덮어써지며 비율 표식이 자동으로 붙는다.
proto·Spring 저장 구조는 그대로(표식은 JSON 안). 상세: `ai-server/app/core/dtw_calculator.py`.

## 2026-10-20 — 두 갈래 병합 복구: proto 필드 번호·Flyway 번호 재배정

9월 15일부터 따로 가던 두 갈래(깊이·체간·보폭 채점 + 3D 비교 ↔ 세트·종목 코드·소셜)를 합치면서
`AnalyzeRequest`·`ReattachRequest` 의 7번 필드가 양쪽에서 다르게 쓰였다(`depth_mode` ↔ `exercise_code`).
이미 배포된 AI 이미지가 7·8·9 를 종목 코드·세트 목표로 읽고 있어 **`depth_mode` 를 뒤로 옮겼다** —
AnalyzeRequest 10, ReattachRequest 11. 이름으로 읽는 Python·Java 코드는 영향이 없고, 스텁은 양쪽 모두 재생성했다.
Flyway 도 V22~V26 이 양쪽에 중복돼 채점 갈래의 다섯 개를 **V28~V32** 로 옮겼고(`enable_forward_lunge`,
`add_squat_depth_mode`, `add_pose_data_lead_leg`, `add_pose_data_torso_tilt`, `add_pose_data_stagger_ratio`),
두 갈래의 합류점(횟수만 세는 종목의 세트 평균)을 V33 으로 추가했다. 호진 님 로컬 DB 처럼 옛 번호(V22~V26)로
이미 적용된 DB 는 `flyway_schema_history` 가 어긋나므로 **DB 를 새로 만들어야** 한다.

## 2026-09-17 — 스쿼트 횟수 판정 통일 (작업 브랜치)

AI의 실시간·영상 분석·기준 영상 분할이 같은 완료 이벤트를 사용한다. 스쿼트 반복은
각도와 초 단위 상태로 판정하며 기존 gRPC rep 콜백·proto는 유지한다. 업로드 영상의
검증되지 않은 `quality_score`는 `null`이다. [근거와 한계](../decisions/squat-repetition-counting.md).

## 2026-09-17 — 전방 런지 추가 (작업 브랜치)

종목 2의 횟수 분석·기준 좌표 없는 시작/재부착을 추가했다. 기존 protobuf를 유지하며
Spring은 V22의 `repetition_only` 플래그로 런지 점수를 NULL 처리한다. HTTP에는 단계·좌우 횟수를
추가하고, 점수 미측정을 명시한다. [근거와 한계](../decisions/lunge-repetition-counting.md).

마지막 업데이트: **2026-10-20** (두 갈래 병합 복구 — proto 7번 충돌·Flyway 번호 재배정. 그 전: 09-17 스쿼트 판정 통일·전방 런지)
범위: `ai-server/`(FastAPI)와 `backend/`(Spring Boot) 사이의 결합 방식·통신 프로토콜·인증·데이터 흐름 변경에 직접 영향을 준 커밋들. UI/문서/단순 버그 수정은 제외.

> ⚠️ **범위 주의**: *"결합에 영향을 준"* 은 **파일 위치가 아니라 계약**으로 판정한다. 아웃박스(`cb26e4a`·`993dfa1`)는 **Spring 파일만** 건드렸지만 `StopAnalysis` 의 전달 의미론을 바꿨으므로 §4 에 들어간다 — `proto`·`ai-server` 경로만 훑으면 놓친다. 실제로 이 문서가 2.5개월 밀린 동안 **가장 큰 결합 변경이 그 커밋들이었다.**

연관 문서:
- 현재 결합 현황 → [`ai-backend-integration.md`](./ai-backend-integration.md)
- 앞으로의 결합 결정 → [`../decisions/ai-backend-coupling.md`](../decisions/ai-backend-coupling.md)

---

## 0. 큰 흐름 한눈에

```
2026-03-30  596b4ad   FastAPI 마이크로서비스로 분리 시작점
2026-04-08  660e294   Spring → AI 호출을 WebClient(REST) 기반으로 첫 구현
2026-04-08  0d89668   AI → Spring 송신을 REST InternalExerciseController로 첫 구현
2026-04-13  d6cfc2e   Spring gRPC 의존성 추가 (gRPC 시대 시작)
2026-04-13  6ce9a43   gRPC 설정 완료 (양쪽 첫 .proto, application.yml, docker-compose)
2026-04-13  48bb0fc   유튜브 API를 gRPC 버전으로 (user.proto / exercise.proto 분리)
2026-04-14  6ac0390   ai-server에 mock gRPC 서버 + 자체 proto 생성
2026-04-14  953bad6   AI → Spring 결과 수령 API (proto에 callback RPC 추가, ExerciseGrpcService 신설)
2026-04-15  4eb153b   운동 좌표 fastapi로 송신 API (ExerciseReference 엔티티 신설)
2026-04-17  ea1c636   운동 종료 기능 (SessionUpdate DTO, proto 보강)
2026-04-27  c52f677   gRPC 토큰 인증 추가 (InternalAuthInterceptor)
2026-04-27  f172933   운동 중간 저장 (proto에 PoseDataBatch 관련 필드)
2026-04-28  e8e1b65   ai-server에 gRPC 패키지 신설 (PR 흐름) — 양쪽 동시 결합 완성
2026-05-16  1a50c14   AI 서버 mock 제거하고 실제 gRPC 통합으로 전환
2026-05-16  4a0f456   AI gRPC 통합 복원 — 위 두 흐름의 충돌 잔재 정리
2026-05-16  7d51cf6   사용처 없는 GrpcConfig 삭제 (정리 단계)
2026-05-17  8ac8248   StopAnalysis session_id int32 손실 + 응답 DTO Long 통일
2026-05-17  c7657f1   AI 동시성·콜백 신뢰성 P1 Phase A (재시도·thread-local)
2026-05-17  143a2e4   PUT /stop 신설 + /complete 디프리케이트 (AI 단일 진실 원칙)
2026-05-25  baffa48   ReportFeedbackBatch 신설 (⚠ AI 호출부는 끝까지 안 생김)
2026-07-11  0c47598   Spring→AI 전 호출에 gRPC deadline (hang 을 실패로)
2026-07-11  215d49a   Resilience4j 서킷브레이커 aiServer 적용
2026-07-19  83ad508   AI protobuf 4.25.3 → 4.25.8 (양쪽 메이저가 갈림)
2026-07-28  aaf576a   correlation id 양방향 전파 (proto 밖 계약 하나 추가)
2026-07-29  993dfa1   ★ 종료 통보를 아웃박스로 — 유실이 «조용히» 에서 «조회 가능» 으로
2026-07-31  084fac7   ReattachAnalysis 신설 — AI 상태 소실 복구 경로
2026-08-03  e28bc65   타임아웃으로 걷는 세션도 AI 에 통보
2026-08-07  e027889   머지로 드러난 proto 계약 불일치 2건
2026-09-14  (#614)    AI→Spring 완료 콜백을 상한 있는 풀로 — Spring 저하가 AI 스레드 폭증으로 번지던 경로 차단 (전달 의미론은 불변, 실패 처리 변경)
```

네 단계로 요약:
1. **REST 시대 (2026-03-30 ~ 04-08)**: WebClient + InternalExerciseController. proto 없음.
2. **gRPC 전환 (2026-04-13 ~ 04-28)**: proto·인증·콜백 흐름 다 갖춤. 단 AI 쪽은 mock 서버.
3. **실통합·신뢰성 강화 (2026-05-16 ~ 05-17)**: mock 제거, 동시성·재시도 보강, API 디프리케이트 정리.
4. **전달 의미론·회복탄력성·관측성 (2026-05-25 ~ 08-08)** 🆕: **경로를 만드는 시기에서 경로의 보장을 바꾸는 시기로.** RPC 는 5 → 7 이지만 더 큰 변화는 같은 RPC 의 의미론이다 — 아웃박스로 Spring→AI 종료 통보의 유실이 **관측 가능**해졌고(⚠️ 상한 10회 재시도이므로 «반드시 전달» 은 아니다), deadline·서킷브레이커로 "안 죽고 느려지는" 경우가 실패로 분류됐고, correlation id 로 두 서비스 로그가 한 요청으로 이어졌다. ⚠️ **AI→Spring 방향은 여전히 3회 후 유실이고 흔적이 로그뿐이다.** 🔴 **어느 쪽도 «닫히지» 않았다** — 한쪽만 유실이 조회 가능해졌다.

---

## 1. 결합 시작 (2026-03-30 ~ 2026-04-08)

### 596b4ad — MediaPipe + DTW를 Python FastAPI 마이크로서비스로 분리
**의도**: 모놀리스에서 영상/포즈 분석을 FastAPI 별도 서비스로 분리.
**중요 변경**: 마이크로서비스 분리의 출발점. (이 커밋 자체는 스킬·문서 다수 추가가 섞여 있음.)
**결합 영향**: 별도 프로세스가 됨 → 통신 방식을 정해야 하는 상황 발생.

### 660e294 — feat: 유튜브 링크 업로드 기능 추가
**의도**: Spring이 유튜브 URL을 받아 AI 서버로 전달.
**Spring 쪽**: `ExercisesController`, `FastApiRequestDto`, `WebClientConfig`, `ExerciseAnalysisService` 신설.
**통신 방식**: **REST (WebClient)**. proto 없음.
**결합 영향**: Spring → AI 방향 첫 호출 경로 확립.

### 0d89668 — feat: Youtube 좌표 데이터 송신 기능 추가
**의도**: AI 분석 결과 좌표를 Spring DB에 저장하는 endpoint 마련.
**Spring 쪽**: `InternalExerciseController`, `PoseDataRequestDto`, `PoseData` 엔티티, `PoseDataService` 신설.
**통신 방식**: **REST (Spring 측 controller)**. 인증 없음 (내부망 가정).
**결합 영향**: AI → Spring 콜백 경로 첫 구현. 이 컨트롤러가 나중에 `8ac8248`에서 gRPC로 대체되며 삭제됨.

### ef2e8e6 / 2b6b11c — 스쿼트 분석 로직 + 데모
**의도**: AI 측 스쿼트 분석기·필터·기준 좌표 JSON 추가.
**AI 쪽**: `squat_analyzer.py`, `pose_filter.py`, reference_data JSON.
**결합 영향**: AI 단독 진화 단계. Spring↔AI 통신 변화는 없음.

---

## 2. gRPC 전환 (2026-04-13 ~ 2026-04-28)

### d6cfc2e — config: gRPC 의존성 추가
**의도**: Spring에 grpc-spring-boot-starter, protobuf 라이브러리 도입.
**Spring 쪽**: `build.gradle` +26줄 (`grpc-{client,server}-spring-boot-starter`, `io.grpc:*`, `protobuf-java`).
**결합 영향**: 통신 프로토콜을 REST에서 gRPC로 전환할 토대 마련.

### 6ce9a43 — config: gRPC 설정 완료
**의도**: 최초 gRPC 핸드쉐이크 동작.
**Spring 쪽**: `UserGrpcService` (mock), `application.yml` gRPC 설정 추가, `backend/src/main/proto/.proto` 임시 파일.
**docker-compose**: gRPC 포트 노출 추가.
**결합 영향**: 양쪽이 gRPC로 한 번이라도 통신할 수 있는 최소 상태.

### 48bb0fc — feat: 유튜브 api gRPC버전 생성
**의도**: 유튜브 분석 요청을 REST → gRPC로 교체.
**Spring 쪽**:
  - `GrpcConfig.java` 신설 (channel 빈; 나중에 7d51cf6에서 삭제됨)
  - `backend/src/main/proto/exercise.proto` 신설 — `ExerciseService` 정의의 시작
  - `backend/src/main/proto/.proto` → `user.proto` 로 rename
  - `ExerciseAnalysisService`에 gRPC 호출 로직 추가
**결합 영향**: 첫 비즈니스 RPC(`ExtractReferenceData`) 도입. proto 파일이 결합의 단일 인터페이스가 됨.

### 6ac0390 — test: 유튜브 분석 요청 gRPC api 테스트 완료
**의도**: AI 측에서 Spring의 gRPC 요청을 받을 mock 서버 마련.
**AI 쪽**:
  - `ai-server/app/proto/exercise.proto` 신설 (Spring의 동일 파일과 수동 동기화 시작)
  - `exercise_pb2.py`, `exercise_pb2_grpc.py` 코드 생성 산출물
  - `mock_server.py` 신설 — gRPC 서버 mock
**결합 영향**: **proto 중복 동기화 부담의 시작점**. 양쪽이 같은 파일을 따로 들고 있게 됨.

### 953bad6 — feat: spring 운동 결과 수령 api 구현
**의도**: AI → Spring 콜백을 gRPC로 정의·구현.
**proto 변경**: 양쪽 `exercise.proto`에 콜백 RPC(`SavePoseDataBatch`, `CompleteAnalysis` 계열) 추가.
**Spring 쪽**: `ExerciseGrpcService` 신설 (콜백 수신 서버), `SessionService` 보강.
**AI 쪽**: `mock_server.py` 응답 흐름 확장.
**결합 영향**: 양방향 gRPC 결합 구조 완성. Spring 컨테이너가 client + server 둘 다 됨.

### 4eb153b — feat: 운동 좌표 fastapi로 보내는 api 구현
**의도**: 운동 시작 시 Spring DB의 기준 좌표를 AI로 전송.
**Spring 쪽**: `ExerciseReference` 엔티티·리포지토리 신설, `ExerciseAnalysisService` 확장, `PoseDataService` 신설.
**DB**: `mysql/schema.sql`에 `exercise_references` 테이블.
**docker-compose**: `+1` (구성 보정).
**결합 영향**: 결합 표면이 “proto + DB 스키마(기준 좌표 직렬화)” 둘로 늘어남.

### ea1c636 — feat: 운동 종료 기능 변경
**의도**: 운동 종료 시 결과 통계 흐름 정리.
**proto 변경**: `SessionUpdateRequest/Response` 등 종료 메시지 보강.
**Spring 쪽**: DTO를 `dto/exercises/session/` 하위로 옮기고 `SessionUpdateRequestDto`/`SessionUpdateResponseDto` 신설.
**AI 쪽**: `mock_server.py`가 종료 응답 mock 처리.
**결합 영향**: 종료 시점의 책임이 Spring↔AI 사이에서 처음으로 명시화됨.

### 2dd55e0 — chore: 운동분석 서비스로직+컨트롤러 수정
**의도**: 시드/스키마/서비스 정리, proto 마이너 보정.
**결합 영향**: 인터페이스 본체 변경은 아니지만 양쪽 proto 동기화 한 번 더 강제.

### c52f677 — feat: gRPC 토큰 검증 추가
**의도**: 내부 gRPC 채널에 인증 도입.
**Spring 쪽**: `InternalAuthInterceptor.java` 신설 (Authorization Bearer 검증).
**docker-compose**: `INTERNAL_API_TOKEN` 환경변수 양쪽에 주입.
**결합 영향**: 인증을 위해 양쪽이 **동일 토큰** 공유 필요 → 새 결합 항목 추가. (당시 AI 쪽 인터셉터는 e8e1b65/1a50c14 에서 추가됨.)

### f172933 — feat: 운동 중간 저장 로직 추가
**의도**: 진행 중 포즈 데이터를 배치로 저장.
**Spring 쪽**: `ExerciseGrpcService`, `PoseDataService` 보강.
**proto 변경**: 중간 저장 관련 필드 2개 추가.
**결합 영향**: 실시간성을 일부 도입 — 단, 실제 AI 송신 흐름은 1a50c14 이후 완성.

### e8e1b65 — Add AI server gRPC integration flow
**의도**: AI 측 gRPC 구현을 본격 도입 (별도 브랜치/PR 흐름).
**AI 쪽**: `ai-server/app/grpc/` 패키지 신설
  - `exercise_servicer.py` (서버 진입점)
  - `server.py` (구동)
  - `auth_interceptor.py` (Spring과 대칭)
  - `spring_client.py` (콜백 client)
  - `session_registry.py` (세션 in-memory 저장)
  - `pose_analysis_engine.py` (분석 엔진 신설)
  - `docs/grpc_ai_server_design.md` (AI 측 설계 문서)
**결합 영향**: AI가 “mock 서버”에서 **실제 gRPC 서버**로 진화. 이때 두 개의 평행 구현(mock_server.py vs grpc/) 이 한동안 공존.

---

## 3. 실통합·신뢰성 강화 (2026-05-16 ~ 2026-05-17)

### 1a50c14 — feat: AI 서버 mock 제거하고 실제 gRPC 통합으로 전환
**의도**: 평행 구현 종료, mock 제거.
**AI 쪽 변경 요약**:
  - `mock_server.py` **삭제** (-124줄)
  - `app/grpc/exercise_servicer.py` 본격 구현 (+164줄)
  - `app/grpc/server.py` 본격 구동 (+70줄)
  - `app/grpc/session_state.py` 신설 — in-memory 세션 상태 (+95줄)
  - `app/grpc/spring_client.py` 콜백 client (+83줄)
  - `app/core/squat_analyzer.py` 실시간 스트리밍 분석기 확장
  - `app/api/endpoints/pose.py` 분석기 진입점 정리
**결합 영향**: 비로소 mock 아닌 **실 통신**. proto·인증·콜백 모두 살아 있는 통합 상태.

### 4a0f456 — fix: AI 서버 gRPC 통합 복원 및 충돌 잔재 제거
**의도**: e8e1b65(`session_registry.py`, `pose_analysis_engine.py`) 흐름과 1a50c14(`session_state.py`) 흐름이 머지에서 섞이며 남은 파일 정리.
**AI 쪽 변경 요약**:
  - `session_registry.py` -71줄 삭제
  - `pose_analysis_engine.py` -320줄 삭제
  - `exercise_servicer.py` +126줄 (정리·통합)
  - `auth_interceptor.py` -26줄 (server.py 내부로 합침)
  - `spring_client.py` +63줄
**결합 영향**: AI 쪽 결합 표면이 한 갈래로 수렴. ([[feedback_preview_scope_before_bulk_changes]] 의 계기가 된 작업.)

### 94acf6d — chore: ai-server/app/grpc 패키지 docstring 복원
**Spring↔AI 결합 영향**: 없음 (단순 docstring 1줄).

### b568706 — chore: AI 서버 루트 로거를 INFO 로 설정
**AI 쪽**: `app/main.py` +4줄.
**결합 영향**: 운영 가시성 ↑. 인터페이스 무변경.

### 7d51cf6 — refactor: 사용처 없는 GrpcConfig 삭제
**Spring 쪽**: `global/grpc/GrpcConfig.java` -22줄.
**결합 영향**: grpc-spring-boot-starter가 channel 빈을 자동 등록하므로 수동 설정 제거. 결합 단순화.

### 0fe056e / 8e3fdf1 — MySQL charset/줄바꿈
**의도**: 한글 데이터 정합성 + `.cnf` 줄바꿈 LF 강제 (Windows CRLF로 mysql이 무시하던 문제).
**docker-compose**: `+1`.
**결합 영향**: AI↔Spring 직접 인터페이스 무변경. 단, 한글 메시지(=AI 콜백의 feedback_message)가 DB에 깨지지 않고 들어가게 됨.

### 8ac8248 — fix: gRPC StopAnalysis 세션 ID long 손실 + 응답 DTO 정수 타입 일관성
**Spring 쪽**:
  - `ExerciseAnalysisService.stopAnalysis` 에서 `.intValue()` 제거 → `long` 보존
  - `ExercisesResponseDto`, `SessionUpdateResponseDto` 의 sessionId/exerciseId 타입 `Long` 으로 통일
  - `InternalExerciseController` **삭제** (-36줄) — gRPC 전환 이후 잔재
  - `PoseDataRequestDto` 삭제 (-25줄)
    - 🔄 **2026-09-10 정정 — 이 파일은 9일 뒤 되살아났다.** `cfa626a8`(2026-05-26, "frontend-ai api 생성")
      이 같은 경로에 `A`(added)로 다시 넣었고, 이후 참조 0인 채로 남아 있었다. 최종 삭제는
      [#710](https://github.com/Shadowfit/init/issues/710). 이 줄만 읽으면 「그때 없어졌다」로 읽히는데,
      **없어진 것은 4개월 뒤다.**
**결합 영향**:
  - proto의 `session_id(int64)` 와 Spring DTO·서비스 코드 타입 정렬
  - 초기 REST 콜백 컨트롤러를 비로소 완전 제거 → 결합 표면 단일화

### c7657f1 — refactor: AI 서버 동시성·콜백 신뢰성 강화 (P1 Phase A)
**AI 쪽**:
  - `pose.py` async → sync 전환 (MediaPipe 블로킹이 이벤트 루프 점유하던 문제)
  - `mediapipe_detector` Singleton → `threading.local` (race 제거)
  - `spring_client.report_complete_analysis` 3회 재시도 + 1s/3s 지수 백오프
**docker-compose**: AI 포트를 `ports`(외부 노출) → `expose`(내부 전용) 로 변경.
**결합 영향**:
  - 콜백 신뢰성 1차 강화 (3회 재시도가 이때 도입)
  - 보안: AI HTTP/gRPC를 내부망 전용으로 — 무인증 endpoint 외부 노출 차단

### 143a2e4 — feat: PUT /exercises/sessions/{id}/stop 추가 + /complete 디프리케이트
**Spring 쪽**: `ExercisesController` +29/-4.
**결합 영향**:
  - 프론트가 자체 계산한 통계를 `/complete` 로 직접 넣던 경로 폐기 (Spring↔AI 권위 충돌 제거)
  - 신경로: 프론트 → Spring `/stop` → gRPC `StopAnalysis` → AI 분석기 → AI 콜백 `CompleteAnalysis` → Spring DB
  - “AI = 운동 통계의 단일 진실 원천” 원칙 코드 레벨 확립

---

## 4. 전달 의미론·회복탄력성·관측성 (2026-05-25 ~ 2026-08-08) 🆕

> 🔴 **이 절은 2026-08-08 에 뒤늦게 채웠다.** 이 문서는 2026-05-23 에서 멈춰 있었고 그 사이 결합면에 커밋 21건이 들어갔다. **§1~§3 이 "경로를 만드는" 시기였다면 이 시기는 "그 경로의 보장을 바꾸는" 시기다** — RPC 는 2개 늘었지만(`ReattachAnalysis`·`ReportFeedbackBatch`) 더 큰 변화는 **같은 RPC 의 전달 의미론**이었다.

### baffa48 — feat(tts,session): AI→Spring 피드백 batch gRPC 통일 + 세션 종료 ET-H (2026-05-25)

- **proto**: `ReportFeedbackBatch` 신설. TTS 발화 이벤트를 REST 가 아니라 gRPC 단일 채널로
- **Spring**: `ExerciseGrpcService.reportFeedbackBatch` → `FeedbackLogService`. REST endpoint 폐기
- **AI**: proto 만 동기. ⚠️ **호출부는 이때도, 지금도 없다** — 아래 §6 참조

### 83ad508 / dc701ab — fix(security): AI 의존성 취약점 (2026-07-19)

- **AI**: `protobuf 4.25.3 → 4.25.8`(DoS), `python-multipart → 0.0.32`
- 📌 **결합면에서 의미**: Spring 은 `protobuf-java 3.25.x` 라인이라 **양쪽 protobuf 메이저가 갈렸다.** wire format 은 호환이지만 버전을 같이 올려주는 장치는 없다

### d8349f3 — feat(persona): 페르소나별 싱크로율 임계값 실제 연결 (2026-07-22)

- **AI**: 임계값이 하드코딩에서 페르소나 기반으로. proto 계약 변경 없이 **AI 내부 판정 기준만** 바뀐 첫 사례

### 0c47598 · 215d49a — feat/fix(resilience): deadline + 서킷브레이커 (2026-07-11) ⭐

- **Spring**: 모든 Spring → AI 스텁에 `withDeadlineAfter` 적용(`0c47598` — *"hang 을 실패로 잡음"*), Resilience4j 서킷브레이커 `aiServer` 인스턴스 적용(`215d49a`)
- **AI**: 없음
- 📌 **이때부터 "AI 가 안 죽고 느려지는" 경우가 결합 실패로 분류된다.** 그전에는 호출 스레드가 무한 대기했다

### aaf576a · bfa4d50 — feat(backend,ai): 관측성 1차 — correlation id 전파 (2026-07-28) ⭐

- **Spring**: `CorrelationIdFilter`(HTTP `X-Request-Id`) · `GrpcCorrelation{Client,Server}Interceptor`(메타데이터 `x-request-id`) · `CorrelationIds`(MDC) · 커스텀 지표
- **AI**: `app/grpc/correlation.py` — `ContextVar` 기반 수신·전파
- **결합면에서 의미**: **처음으로 두 서비스의 로그를 한 요청으로 이어 볼 수 있게 됐다.** gRPC 메타데이터에 결합 계약이 하나 늘었다(proto 밖의 계약)
- `bfa4d50`: **백그라운드 스레드 경계에서 cid 가 끊기던 것** 수정 — MDC 가 ThreadLocal 이라 생긴 문제

### cb26e4a · 993dfa1 · eebf852 — feat(outbox): 세션 종료 통보를 아웃박스로 (2026-07-29) ⭐⭐ 결합 의미론 변경

- **Spring**: `OutboxEvent` 엔티티·`OutboxEventRepository`(`cb26e4a`) → `stopAnalysis` 가 gRPC 직접 호출을 버리고 **세션 상태와 같은 트랜잭션에 이벤트를 적재**, `OutboxPublisher` 가 폴링 발행(`993dfa1`)
- **AI**: 없음 — ⚠️ **단, AI 의 `StopAnalysis` 가 멱등해야 성립한다**(재시도가 같은 통보를 두 번 보낼 수 있다)
- **의미**: `StopAnalysis` 의 전달 의미론이 **at-most-once → «상한 있는 재시도»**. dual-write(커밋과 송신이 별개라 커밋 후 송신 실패 시 **흔적 없이** 유실)를 구조적으로 고쳤다 — ⚠️ **유실 자체가 사라진 게 아니라** 의도가 행으로 남아 재시도·조회가 된다. 상한(기본 10회) 초과 시 터미널 `FAILED`. 🔴 *"유실 0"* 은 **그 실험 조건에서의 실측**이고 운영 보장이 아니다
- `eebf852`: 소유권 조건부 갱신(CAS) — 발행기가 둘 이상일 때 같은 행을 두 번 집는 것 방지 (CodeRabbit)
- 📌 **이 커밋 묶음이 §1~§3 전체를 통해 가장 큰 결합 변경이다.** RPC 목록은 그대로인데 **보장이 달라졌다** — 그래서 [`ai-backend-integration.md`](./ai-backend-integration.md) §6 이 2.5개월간 틀린 채로 있었다

### 084fac7 · c98d405 — feat(session): 세션 재부착 (2026-07-31, #59 2단계) ⭐

- **proto**: `ReattachAnalysis(ReattachRequest) → ReattachResponse` 신설
- **Spring**: `ExerciseAnalysisService.reattachSession` — DB 조회를 트랜잭션에서 끝내고 **트랜잭션 밖에서** gRPC 호출(커넥션 점유 방지). `SessionController` 엔드포인트
- **AI**: `ExerciseServicer.ReattachAnalysis` — **있으면 보존, 없으면 DB 값으로 생성**
- 📌 **`StartAnalysis` 에 합치지 않은 이유가 proto 주석에 박혀 있다**: 멱등 규칙이 정반대라 한 핸들러에 섞으면 **정상 시작이 조용히 no-op** 이 될 수 있다
- **의미**: §3 시기의 알려진 약점(*"AI 재시작 시 진행 중 세션 전부 소실"*)에 **복구 경로**가 생겼다. ⚠️ 자동은 아니다 — 프론트가 불러야 한다

### e28bc65 · 025a014 · d440cae — 타임아웃과 재부착이 만나는 자리 (2026-08-03)

- **Spring**: 타임아웃으로 걷어가는 세션도 AI 에 통보(`e28bc65`, #98) — 그전엔 Spring 만 `FAILED` 로 바꾸고 AI 엔 orphan 이 남았다. 종료가 먼저 온 경우 통보를 **중복 적재하지 않게** 수정(`025a014`, CodeRabbit #100)
- `d440cae`: **재부착 ↔ 타임아웃 레이스**의 결과를 테스트로 확정(#77 → #98)
- **의미**: 아웃박스·재부착이 들어오면서 **"누가 세션을 끝내는가"의 경쟁 조합이 늘었다.** 이 세 커밋이 그 조합을 좁힌다

### e7e04b7 · 35c8d1e — fix(ai): rep 판정·버퍼 (2026-08-03)

- **AI**: 휴식 중 앉았다 일어나기를 rep 으로 세지 않음(#93), rep 프레임 버퍼 상한(#91)
- proto 무변경. **결합 계약이 아니라 AI 판정 품질** — 다만 `SavePoseDataBatch` 로 흐르는 **행 수와 내용이 달라진다**

### d4cfca7 · 4000530 — feat(report): 대표 프레임 = "가장 깊게 앉은 순간" + `is_correct` 삭제 (2026-08-01)

- **proto/DB**: `is_correct` 제거, 대표 프레임 선택 전략 변경(ㄹ안). DB 마이그레이션 동반(`4000530` — 두 `ALTER` 를 한 문장으로)
- **의미**: `PoseDataRequest` 가 나르는 의미가 바뀌었다 — 저장되는 프레임이 "윈도우 최저 sync_rate" 에서 "가장 깊은 지점"으로

### e027889 — fix(test): 머지로 드러난 계약 불일치 2건 (2026-08-07)

- 📌 **§5 «proto 는 결합의 무게 중심» 관찰의 실물 증거.** 브랜치를 합칠 때 proto 계약이 갈라져 있던 것이 **테스트로만** 드러났다 — 런타임 직렬화 실패 전에 잡힌 건 운이 좋았던 쪽이다

### 📌 이 시기의 결합면 요약

| | §1~§3 (2026-03~05) | **§4 (2026-05~08)** |
|---|---|---|
| 주된 활동 | 경로를 **만든다** | 경로의 **보장을 바꾼다** |
| RPC 수 | 0 → 5 | 5 → **7** |
| Spring→AI 전달 | at-most-once | **상한 있는 재시도**(종료 통보만, 10회 후 `FAILED`) |
| AI→Spring 전달 | 3회 재시도 후 유실 | **그대로.** ⚠️ 어느 쪽도 «닫히지» 않았다 — 한쪽만 **유실이 조회 가능**해졌다 |
| 실패 처리 | 무한 대기 가능 | **deadline + 서킷브레이커** |
| 추적성 | 없음 | **correlation id 양방향** |
| proto 밖 계약 | 토큰 메타데이터 | **+ `x-request-id` 메타데이터** |

### 9011ec5 — feat(admin): 관리자 mp4 업로드 → 기준 좌표 추출 (2026-09-17) ⭐ proto 밖 계약 + 응답 의미 변경

- **호출자가 생겼다.** `ExtractReferenceData`(Spring → AI) 는 그때까지 `POST /exercises/{id}/reference?youtubeUrl=` 하나가 불렀는데, AI 가 http(s) 를 거부하도록 좁힌 뒤(#192)로는 **사실상 아무도 못 쓰는 경로**였다. `POST /admin/exercises/{id}/reference-video`(multipart) 가 공유 볼륨에 mp4 를 쓰고 그 경로로 이 RPC 를 부른다 — [integration.md §3-3](./ai-backend-integration.md#3-3-extractreferencedata--proto-밖-계약-두-개--2026-09-17-관리자-mp4-업로드)
- **proto 밖 계약 ①: 파일시스템.** `youtube_url` 필드에 «AI 컨테이너가 열 수 있는 경로» 가 실리고, 그 경로가 같은 파일을 가리키는 건 compose 의 bind mount(`./backend/data/reference-videos` → 양쪽 `/data/reference-videos`)가 보장한다. 필드 이름·타입은 안 바뀌어서 proto 검사가 이 계약을 못 본다 — 갱신 트리거 3번
- **응답 의미 변경 ②: «추출됨» → «접수됨».** AI 핸들러가 동기 추출을 끝내고 응답하던 것을, 검사(원격 URL·파일 존재)만 하고 즉시 반환 + 백그라운드 1스레드 풀로 바꿨다. Spring 의 5초 데드라인에 매번 걸려 **성공한 추출이 서킷 실패로 집계**되던 것(윈도 10·최소 5 → 업로드 5번이면 그 채널 라이브 세션 거부)을 없앤다. `extracted_poses` 는 항상 빈 값 — 갱신 트리거 1번(의미 변경)·4번(실패 처리)
- **Spring 쪽 경계.** `exercises.reference_video_path`(V23) 갱신은 tx, 파일 쓰기는 tx 앞, gRPC 는 `afterCommit`, tx 실패 시 파일 삭제(보상). 서킷 OPEN 이면 파일·DB 를 건드리기 전에 503(W017)
- **AI 코드 변경을 동반한다** — §6 두 번째 관찰의 예외가 아니라 같은 결이다(신뢰성 문제를 AI 쪽에서 닫음). 결정 기록: 이 대화(2026-09-17)에서 사용자 confirm — 전달 ①공유 볼륨, 기록 = 컬럼 1개, 보관·교체, 상한 50MB, 서킷 ㄴ, 데드라인 A

### 런지·세트 ② — proto 에 종목 코드·세트 목표 (2026-09-22) ⭐ 메시지 필드 추가, AI 미착수

- **왜 지금인가.** 캡스톤 1회차 보고(09-22)가 런지·세트를 이번 학기 범위로 되돌렸고, 그 설계([`../decisions/lunge-and-set-backend.md`](../decisions/lunge-and-set-backend.md) §7)가 «종목의 정체를 DB id 에서 `exercises.code` 로」(#785)·«세트 경계 = rep 목표 도달 하나」(#786)를 박제했다. 이 커밋은 그 두 값을 AI 로 나르는 계약 — `AnalyzeRequest(7·8·9)`·`ReattachRequest(8·9·10)`·`ExtractRequest(4)`. [integration.md §3-4](./ai-backend-integration.md)
- **결합 방향이 이례적이다.** 지금까지 계약 변경은 «AI 가 보내고 Spring 이 받는」 쪽(rep_number·smoothed_knee_angle)이 많았는데, 이번엔 **Spring 이 먼저 보내고 AI 가 나중에 읽는다.** 세트 저장·집계를 Spring 이 `pose_data` 로 하기로 해서(#75 와 같은 원칙) AI 몫이 «cue 와 레지스트리 키」 로 줄었고, 그래서 Spring 쪽을 AI 답 전에 먼저 갈 수 있었다. 필드 이름·번호는 AI 담당자와 합의 전 Spring 제안 — 바꾸자고 하면 AI 가 읽기 전에 바꾼다.
- **원래 초안에 있던 `SessionCompleteRequest.sets`(AI → Spring 세트 요약)는 취소됐다** — ③ 착수 때 «완료 시점에 Spring 이 rep 집계로 만든다」 로 바뀌어 proto 에 안 들어갔다.
- **AI 코드 변경 없음**(pb2 재생성만). 갱신 트리거 1번. 판정 기준(5번)은 AI 가 `exercise_code` 로 분석기를 고르기 시작할 때 다시 온다.

### #759 — fix(outbox): `dispatch()` 예외를 RETRY 로 센다 (2026-09-23) ⭐ 실패 처리 변경, Spring 단독

- **무엇이 새고 있었나.** 발행기는 송신이 **던진** 예외를 잡고 로그만 남겼다 — 행은 `PROCESSING` 으로 남아 lease(60초) 만료 뒤 `claimStale` 이 회수했는데, 회수는 `retry_count` 를 안 올린다. 그래서 «상한 10회 후 `FAILED`» 라는 §4 의 서술이 **RETRY 로 분류돼 돌아온 실패에만** 참이었고, 영구 예외는 상한 밖에서 영원히 돌았다(주간 리포트 차선에선 리포트가 영원히 «준비 중»).
- **바꾼 것.** `AbstractOutboxPublisher.dispatchOne` 이 예외의 출처를 가른다 — `dispatch()` 예외 = RETRY(재시도 기록 + 백오프, 상한 초과 시 `onGivenUp` → `FAILED`), 결과 기록 단계 예외 = 예전대로 회수 대기. 예외 뒤 재시도 기록마저 실패하면 후자로 떨어져 행을 잃지 않는다.
- **결합면 영향.** `StopAnalysis`·`ReattachAnalysis` 경로는 gRPC 실패를 이미 RETRY 로 분류해 돌려주므로(예외를 안 던지는 계약) 보통 경로는 그대로다. 달라지는 건 그 분류 밖에서 새는 예외(DB 조회 실패·gRPC 밖 런타임 예외)뿐이다 — 이제 재시도 상한을 소진한다. 갱신 트리거 2번(전달 보장)·4번(실패 처리).

### #276 — fix(pose): `savePoseDataBatch` 를 READ COMMITTED 로 (2026-09-24) ⭐ 실패 처리 변경, Spring 단독

- **무엇이 문제였나.** AI 재전송(`spring_client.py`, 실패 시 3회)이 원본과 겹치면 RR 에서 중복 키 한 건이 `pose_data` 의 파티션 끝(`PRIMARY` supremum)에 X 락을 잡아, 서로 다른 세션의 재전송이 동시에 겹칠 때 데드락이 됐다(동시 부하 45.9%). 지금까지는 Spring 쪽 데드락 재시도(상한 5)가 가렸고, 그 소진분은 `INTERNAL` → AI 재전송으로 되돌아가는 **두 겹** 구조였다.
- **바꾼 것.** 이 트랜잭션만 RC — supremum 락이 안 생긴다(0/960, [`loadtest/results/r276-lock-trace-2026-09-24/`](../../loadtest/results/r276-lock-trace-2026-09-24/README.md)). 데드락 재시도는 그물로 남긴다. 분기: [`../decisions/r276-lock-root-cause-fix.md`](../decisions/r276-lock-root-cause-fix.md)
- **결합면 영향.** RPC·proto·응답 계약은 그대로다. 달라지는 것은 «재전송이 `INTERNAL` 을 받을 확률» — 측정한 모양(다세션 중복, 워커 8)에서는 데드락이 0 이었다 — 다른 동시성·다른 삽입 모양에서의 0 은 안 쟀다. 갱신 트리거 4번(실패 처리). AI 코드 변경 없음.

---

## 5. 결합 요소별 변경 시점

| 결합 요소 | 도입 커밋 | 그 이후 큰 변경 |
|---------|---------|--------------|
| REST 통신 (WebClient) | 660e294, 0d89668 | gRPC 도입 후 8ac8248에서 잔재 제거 |
| Spring gRPC 클라이언트 | d6cfc2e, 6ce9a43 | 48bb0fc에서 첫 비즈니스 RPC, 7d51cf6에서 수동 설정 제거 |
| Spring gRPC 서버 (콜백 수신) | 953bad6 | f172933, ea1c636 등에서 RPC 추가 |
| proto 양쪽 동기 | 48bb0fc / 6ac0390 | 953bad6, 4eb153b, ea1c636, c52f677, f172933, 8ac8248 (계속 손이 감) → **2026-09-11 단일화**: 루트 `proto/` 한 벌, 두 이미지 빌드 컨텍스트를 루트로 올림, `proto-sync-check.yml` 삭제, 남은 검사는 «커밋된 pb2 = 원본 재생성» (`ai-server-test.yml`) |
| AI gRPC 서버 (실제) | e8e1b65 / 1a50c14 | 4a0f456 통합 정리, c7657f1 thread-safety |
| AI 콜백 client | e8e1b65 / 1a50c14 | c7657f1 재시도 도입 |
| 내부 토큰 인증 | c52f677 (Spring) + e8e1b65/1a50c14 (AI) | — |
| Docker 네트워크 / 토큰 주입 | 6ce9a43 / c52f677 | c7657f1에서 외부 노출 차단 |
| 세션 in-memory 상태 (AI) | e8e1b65 (`session_registry`) → 1a50c14 (`session_state`) | 4a0f456에서 registry 삭제 |
| 낙관적 락 + 타임아웃 양보 | (Spring 측, 명시 도입 커밋 불분명 — SessionTimeoutScheduler 도입 시점) | 143a2e4 흐름에서 의미 강화, **e28bc65·025a014·d440cae 에서 재부착·아웃박스와의 경쟁 정리** |
| **TTS 피드백 채널** (`ReportFeedbackBatch`) | baffa48 (proto + Spring 수신부) | ⚠️ **AI 호출부가 도입된 적이 없다** — §6 |
| **회복탄력성** (deadline·서킷브레이커) | 0c47598 · 215d49a | — |
| **관측성** (correlation id) | aaf576a | bfa4d50(스레드 경계 누락 수정) |
| **아웃박스** (상한 있는 재시도) | cb26e4a · 993dfa1 | eebf852(CAS), e28bc65·025a014(타임아웃 경로 편입) |
| **세션 재부착** (`ReattachAnalysis`) | 084fac7 | c98d405, d440cae(타임아웃 레이스 확정) |
| **`user.proto` / `UserService`** | (초기 — 커밋 불명) | 🔴 **한 번도 구현·호출된 적이 없다** — §6 |
| **기준 영상 공유 볼륨** (`ExtractReferenceData` 경로 계약) | 2026-09-17 (관리자 mp4 업로드) | — |

---

## 6. 변경 트렌드 관찰

- **결합 표면이 줄어드는 방향으로 진행**: REST 콜백 controller(0d89668)·GrpcConfig(48bb0fc)·mock_server(6ac0390)·session_registry(e8e1b65) 등 초기 도입 컴포넌트가 모두 나중에 제거됨 (8ac8248, 7d51cf6, 1a50c14, 4a0f456). 양쪽 모두 인터페이스 갈래를 줄여가는 추세.
- **신뢰성 작업은 AI 쪽 코드 변경을 동반**: c7657f1에서 thread-local·재시도가 AI에 추가됐고, 그 외 AI 동작 변경은 1a50c14·4a0f456 같은 큰 통합 정리에만 몰려 있음 → [[feedback_minimize_python_changes]] 와 정합.
- **proto는 결합의 무게 중심**: 거의 모든 신기능 도입(953bad6, 4eb153b, ea1c636, f172933, c52f677 일부, 8ac8248 후속) 이 proto 동기 변경을 강제. → [`decisions/ai-backend-coupling.md`](../decisions/ai-backend-coupling.md) §5 분기 B의 근거.
- **권위 충돌 정리**: 143a2e4에서 “프론트가 운동 통계를 직접 만들지 않음” 원칙으로 결합 책임 경계 명확화.

### 🔄 2026-08-08 추가 관찰 — §4 시기가 위 네 줄을 어떻게 바꿨나

- **"결합 표면이 줄어드는 방향"은 §4 에서 깨졌다.** 이 시기에 RPC 가 5 → 7 로 늘고, proto 밖 계약(`x-request-id` 메타데이터)도 하나 늘었다. 다만 **늘어난 이유가 다르다** — §1~§3 의 표면은 *"같은 일을 하는 갈래가 여럿"* 이라 줄일 수 있었고, `ReattachAnalysis` 는 *"멱등 규칙이 정반대라 일부러 나눈 것"* 이다. **줄일 표면과 나눠야 할 표면은 다르다.**
- **"신뢰성 작업은 AI 쪽 코드 변경을 동반"은 §4 에서 뒤집혔다.** 이 시기 신뢰성 작업 3건(deadline·서킷브레이커·아웃박스)은 **전부 Spring 단독**이다. 아웃박스는 AI 에 코드를 한 줄도 안 넣고 전달 의미론을 바꿨다 — ⚠️ 대신 **AI 의 `StopAnalysis` 가 멱등하다는 가정에 의존**한다. **코드 변경이 없는 것과 계약 변경이 없는 것은 다르다.**
- **"proto 는 결합의 무게 중심"은 그대로 유효하고, 증거가 하나 더 생겼다** — `e027889`(머지로 드러난 계약 불일치 2건).
- 🔴 **새 관찰: 선언된 결합면이 흐르지 않는 채로 오래 남는다.** `ReportFeedbackBatch` 는 2026-05-25 에 만들어져 **2.5개월 넘게 수신부만 있는 상태**이고, `user.proto` 는 한 번도 쓰인 적이 없다. 둘 다 **문서에는 "있다"로만 적혀 있어서** 결합 구조만 보면 동작하는 경로처럼 보였다. → 이 문서와 [`ai-backend-integration.md`](./ai-backend-integration.md) §3-1 은 이제 **선언과 실제 사용을 구분해 적는다.**
