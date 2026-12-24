# gRPC 좌표 송수신(AI ↔ Backend) 설계 체크리스트

작성: 2026-07-15 / 갱신: 2026-08-12(코드와 다시 대조. §2)
대상: 백엔드(Spring) 포트폴리오. 아키텍처를 ① AI 좌표 송수신·gRPC, ② 보고서 조회·DB, ③ 세션 생명주기로 나눴을 때 **①번**의 설계를 점검했습니다.
관련 문서: [`../architecture/ai-backend-integration.md`](../architecture/ai-backend-integration.md)(현재 구조), [`./ai-backend-coupling.md`](./ai-backend-coupling.md)(결합 방식 비교), [`./report-read-path.md`](./report-read-path.md)(②번, 같은 형식의 체크리스트)

> ✅=코드로 확인, 🔶=일부 적용/의도한 결정, ⬜=시작 전. `report-read-path.md`와 같은 표기입니다.

---

## 0. 점검 순서와 이유

`report-read-path.md`의 8단계(저장구조→over-fetch→인덱스→규모→동시성→precompute→보존정책→N+1)와 같은 방식입니다. **뒤 단계는 앞 단계의 답이 있어야 판단할 수 있습니다.** 앞쪽은 코드만 읽으면 바로 답할 수 있는 질문이고, 뒤쪽은 가정과 판단이 필요해 시간이 더 드는 질문입니다.

| # | 단계 | 이 순서에 둔 이유 |
|---|---|---|
| ① | 계약 구조 파악 | proto·RPC 목록·호출 방향을 알아야 나머지를 논의할 수 있음. 코드로 알 수 있음 |
| ② | 호출 단위 설계(배치/윈도우) | 호출을 불필요하게 잘게 나누지 않았는지 확인. "저장 vs 조회 컬럼 대조"와 같은 방식이며 규모를 몰라도 판단할 수 있음 |
| ③ | 인증/권한 경계 | 누가 호출할 수 있는지 확인. 규모와 상관없이 코드로 알 수 있음 |
| ④ | 규모 추정 | 여기서부터 **가정**이 필요(호출 빈도·페이로드 크기를 DAU 가정으로 계산) |
| ⑤ | 장애 격리(타임아웃·서킷브레이커) | ④(호출 빈도·규모)를 모르면 임계값을 정할 근거가 없음 |
| ⑥ | 전달 보장·멱등성 | ⑤(장애가 어떻게 나는지)를 알아야 재시도할 때 무엇이 위험한지 판단할 수 있음 |
| ⑦ | 방향별 차이 재확인 | gRPC를 양방향으로 쓰면 ③~⑥의 답이 방향마다 다를 수 있어 마지막에 다시 확인 |

**리포트(②)와 다른 점**: 리포트는 읽기만 하고 외부 서비스를 호출하지 않아 장애 격리를 다루지 않았습니다. gRPC는 외부 서비스를 호출하므로 ⑤⑥(장애·재시도)을 추가했습니다. 반대로 데이터를 저장하지 않으므로 "precompute·보존정책"은 해당하지 않습니다.

---

## 1. 체크리스트 (코드 대조 완료, 2026-07-15 / 재대조 2026-08-12)

| # | 요소 | 이 프로젝트 현황 | 상태 |
|---|---|---|---|
| ① | 프로토콜 계약 관리 | `exercise.proto`가 Spring·AI 양쪽에 파일로 각각 있음. 필드를 추가하면 두 서버를 함께 배포해야 하고 자동으로 맞춰 주지 않음 | 🔶 수동 동기화 |
| ② | 호출 단위(배치/윈도우) | 프레임마다 호출하지 않고 **rep이 끝나면 그 rep의 프레임 전체를 batch로 전송**(`ai-server/app/api/endpoints/pose.py:145-169`) | ✅ 설계됨 |
| ③ | 인증 | Spring→AI: Bearer 토큰 헤더 첨부(`ExerciseAnalysisService.getAuthenticatedStub`). AI→Spring: `InternalAuthInterceptor` | ✅ 양방향 모두 있음 |
| ④ | 규모 추정 | 세션당 rep 수 × rep당 배치 호출 1회. DAU 가정으로 호출 빈도를 계산할 수 있음(따로 측정하지는 않음) | 🔶 계산 방법만 있음 |
| ⑤ | 타임아웃/데드라인 | `withDeadlineAfter(GRPC_CALL_TIMEOUT_SECONDS)` — 응답 없이 멈춰도 `DEADLINE_EXCEEDED`가 되어 서킷브레이커가 실패로 셈 | ✅ 있음(Spring→AI만) |
| ⑤ | 서킷브레이커 | Resilience4j로 `extractReferenceData`·`startAnalysis`·`stopAnalysis`·`reattachAnalysis` **4개** 호출 보호(재부착은 `ExerciseAnalysisService.java:339-356`). CLOSED→OPEN→HALF_OPEN 상태가 모두 바뀌는지 Docker(`docker stop`/`docker pause`)로 확인(`production-signal-checklist.md` §2-3-3, §2-3-4) | ✅ 측정 완료 |
| ⑥ | 전달 보장·멱등성 | Spring→AI: **`StopAnalysis`만 outbox로 at-least-once**(`OutboxEventType.STOP_ANALYSIS`). `startAnalysis`·`extractReferenceData`는 아직 fire-and-forget. AI→Spring: **콜백마다 다릅니다**(아래 §2-2) | 🔶 경로마다 다름 |
| ⑦ | 방향별 차이 | ③~⑥ 모두 **Spring→AI 방향만** 보호됨. AI→Spring 콜백은 계약에는 3개지만 **실제로 호출되는 것은 `savePoseDataBatch`·`completeAnalysis` 2개**(`reportFeedbackBatch`는 호출하는 코드가 없음, §2-3). Spring이 느려지면 AI를 보호할 장치가 없음. 타임아웃·서킷브레이커는 AI 코드를 범위에서 빼기로 해 넣지 않음(`production-signal-checklist.md` §2-3-4-2) | 🔶 알고 남겨 둠 |
| — | 메시지 크기 제한 | 따로 설정하지 않음(gRPC 기본 4MB). rep당 5~30프레임 배치라 지금 규모에서는 문제 없음 | ⬜ 미설정, 리스크 낮음 |
| — | 스트리밍 vs unary | **7개** RPC 모두 **unary**(`stream` 키워드 없음). 프레임을 실시간 스트림으로 보내지 않고 rep 단위 batch로 모으는 설계(②)와 맞음 | ✅ 의도한 선택 |
| — | 계약 대비 구현 | 7개 중 **2개는 한쪽만 구현**돼 있습니다: `ExtractReferenceData`(AI가 스텁), `ReportFeedbackBatch`(AI에 호출자 없음). §2-3 | 🔶 계약과 동작이 다름 |

---

## 2. 코드와 다시 대조한 결과 (2026-08-12)

### 2-1. 2026-07-15에 적은 문서 문제는 해결됨

`docs/tasks/22-backend-tasks-detail.md`의 BE-10이 "🔴 미착수"로 남아 있던 것을 고쳤습니다. 지금은 `:280`에 **✅ 완료(2026-07-11)로** 표시돼 있습니다.

### 2-2. 전달 보장은 방향이 아니라 경로마다 다름

2026-07-15에는 ⑥에 *"AI→Spring 콜백 재전송: `INSERT IGNORE` + `uk_session_event` 로 멱등 방어(✅)"*라고 적었습니다. **세 경로 중 하나에만 맞는 내용을 AI→Spring 전체로 잘못 적은 것입니다.** 실제로 호출되는 두 경로에는 이 방어가 적용되지 않습니다.

| AI→Spring 경로 | 재전송(AI) | 받는 쪽 멱등(Spring) | 결과 |
|---|---|---|---|
| `CompleteAnalysis` | ✅ 지수 백오프(`spring_client.py:71~`) | ✅ `COMPLETED` 가드(`SessionService.java:229-232`) + 낙관락 재시도 | 재전송하고 중복도 막음 |
| `SavePoseDataBatch` | ❌ 없음(#188) | ❌ `pose_data`에 유니크 키 없음(`idx_session_timestamp`는 유니크가 아님, DB에서 확인) | 실패하면 **rep 하나가 모두 유실**. 중복이 생기지 않는 것은 막아서가 아니라 **재전송하지 않기 때문**입니다 |
| `ReportFeedbackBatch` | — | ✅ `INSERT IGNORE` + `uk_session_event`(DB에 있는 것 확인) | **멱등 처리는 있지만 이 경로가 호출되지 않습니다** |

Spring→AI 방향도 경로마다 다릅니다. `StopAnalysis`만 outbox로 보내고, `startAnalysis`·`extractReferenceData`는 아직 fire-and-forget입니다.

### 2-3. 계약에는 있지만 동작하지 않는 RPC 2개

Spring과 AI의 proto 파일은 **완전히 같습니다**(diff 차이 없음). 하지만 계약에 있다고 모두 동작하지는 않습니다.

| RPC | 상태 | 이슈 |
|---|---|---|
| `ExtractReferenceData` | AI가 빈 응답만 돌려주는 스텁이고 로그에 `미구현`을 남깁니다(`exercise_servicer.py:282-297`). 그래서 `exercise_references`가 **0행**(2026-08-12 로컬에서 확인)이고, 정답지가 없으면 AI는 모든 rep을 `sync_rate` 0으로 채점합니다 | #192 |
| `ReportFeedbackBatch` | AI에 **호출하는 코드가 없습니다.** `spring_client.py`의 전송 함수는 2개뿐입니다. 근본 원인은 **자세 문제 유형 감지기가 없는 것**입니다. Spring은 8종 enum을 요구하는데 AI는 3종 심각도 문자열만 만듭니다(`squat_analyzer.py`, 당시 382-387번째 줄) . 둘을 서로 바꿀 수 없습니다 | #193 |

⑦에서 "콜백 3개"라고 적었던 것이 틀렸다는 것도 두 번째 항목에서 알았습니다. **계약에는 3개가 있고 실제로 호출되는 것은 2개입니다.**

---

## 3. 관련 문서
- [`../architecture/ai-backend-integration.md`](../architecture/ai-backend-integration.md): 현재 결합 구조
- [`./ai-backend-coupling.md`](./ai-backend-coupling.md): 결합 방식 비교(9개 분기 중 6개 닫힘, 2026-08-17에 상태를 다시 정리. 이 줄의 "OPEN"은 예전 표기였습니다)
- [`./production-signal-checklist.md`](./production-signal-checklist.md) §2-3: 서킷브레이커 구현·측정
- [`./report-read-path.md`](./report-read-path.md): ② 보고서 조회, 같은 형식의 체크리스트
- [`../tasks/22-backend-tasks-detail.md`](../tasks/22-backend-tasks-detail.md) BE-10: 갱신 완료(§2-1)
- 이슈 #192: 기준 좌표 파이프라인 없음(§2-3), #193: 피드백 유형 감지기 없음(§2-3), #188: `SavePoseDataBatch` 재시도 없음(§2-2)
