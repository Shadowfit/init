# 작업 기록 2026-08-20~21: 브랜치 정리와 M1(신뢰성·보안)

작성: 2026-08-21(사용 한도에 걸려 중단, 이어서 할 사람을 위한 기록)

범위: 이 세션에서 끝낸 일, 끝내지 못한 일, 다음에 할 일. **파일이 있는지가 아니라 실제로 약속한 동작을 하는지로 완료 여부를 판단했습니다.**

관련 문서: [`../decisions/project-destination-and-exit-criteria.md`](../decisions/project-destination-and-exit-criteria.md)(E1~E4),
[`../decisions/ai-session-ownership-verification.md`](../decisions/ai-session-ownership-verification.md)(#187 안 (d)),
[`../decisions/pose-batch-idempotency-implementation.md`](../decisions/pose-batch-idempotency-implementation.md)(#188·#276)

> ✅ **2026-08-22 추가: §3에서 남은 것은 §3-4뿐입니다.**
> 이 문서는 **2026-08-21의 기록**이라 아래 «가장 먼저 볼 것»에는 이미 끝난 일이 적혀 있습니다.
>
> | 항목 | 2026-08-21 | 2026-08-22 |
> |---|---|---|
> | §3-1 #304: #187 (b) 콜백 상태 확인 | 머지 직전 | ✅ 머지(`a8294b9`) |
> | §3-2 #185: refresh token 해싱 | PR 없음 | ✅ [#309](https://github.com/Shadowfit/init/pull/309) 머지, 이슈 #185 닫음 |
> | §3-3 #187 (d): 핵심 방어 | **시작 전** | ✅ [#323](https://github.com/Shadowfit/init/pull/323)(nonce) + [#326](https://github.com/Shadowfit/init/pull/326)(강제) 머지, 이슈 #187 닫음 |
> | §4 #296: 테스트가 가끔 실패 | 열림 | ✅ [#305](https://github.com/Shadowfit/init/pull/305)·[#321](https://github.com/Shadowfit/init/pull/321)로 닫음 |
> | §3-4 #291: 진척 % | draft | 🟡 **여전히 draft. 유일하게 남은 일** |
>
> §5의 M1 상태도 바뀌었습니다. #187과 #185를 닫아 **남은 것은 M4(운영·배포)** 입니다. #276은 이 문서에 적은 대로 아직 열려 있습니다(워커 8개 조건에서만 측정).
>
> **본문의 사실은 당시 기록 그대로 둡니다.** 내용을 고치면 «그때 무엇을 몰랐는지» 알 수 없게 됩니다.

> 🔴 **가장 먼저 볼 것**: 아래 §3 «끝내지 못한 일»입니다. 커밋은 모두 했지만 **#185는 전체 테스트, PR, 머지가 남았고**,
> #187은 (b)만 끝났으며 **핵심 방어인 (d)는 시작하지 않았습니다.**

---

## 0. 요약

M1(신뢰성·보안 최소 기준)에서 **#276과 #188을 해결했습니다.** #187은 보조 방어 (b)만 만들었고 핵심인 (d)는 시작하지 않았습니다.
#185는 **코드를 다 썼지만 테스트는 일부만 돌렸고 머지하지 않았습니다.** 브랜치도 함께 정리했습니다.

---

## 1. 머지한 PR (origin/main에 반영)

| PR | 내용 | main 커밋 |
|---|---|---|
| #289 | E3 복제 로컬 실험. DBA 관점에서 부족했던 3가지 중 마지막 항목 완료 | `28fec8d` |
| #290 | 스타일 식별자 설계(분석/추천) | `f4bf756` |
| #236 | 일지 메모를 두 번 저장하면 500이 나는 문제(#215) | `a1736ac` |
| #270 | 타임아웃 스윕의 적재량이 선형으로 늘어나는 문제(#207) | `488d79e` |
| #280 | **pose batch 중복 처리 + 데드락 재시도**(#188·#276) | `4e1d64c` |
| #295 | AI 응답 형식 2곳(#218·#267). **다른 세션이 머지** | `8258e3e` |

### #280에서 바꾼 것 (M1 핵심)
- **#188**: `SavePoseDataBatch`를 다시 보내고(AI 서버 3회), 받는 쪽에서 중복을 처리합니다(세션 단위의 `uk_pose_event` + ODKU). **이슈를 닫았습니다.**
- **#276**: 중복 처리용 키 때문에 생긴 데드락을 **최대 2회 재시도**합니다(`ExerciseGrpcService.savePoseDataBatchWithDeadlockRetry`).
  횟수는 측정해서 정했습니다(0회 37.8%, 1회 3.8%, **2회 0.0%**). 데드락이 나면 `@Transactional`이 롤백되므로 트랜잭션 **밖에서** 다시 시도해야 합니다.
  자기 자신을 주입하는 방식(#175)은 문제가 생기기 쉬워, 이미 트랜잭션 밖에 있는 gRPC 처리 코드에서 재시도합니다.
  지표는 `shadowfit.pose.batch.deadlock.retries`입니다. **이슈는 열어 두었습니다**(워커 8개 조건에서만 측정).
- 마이그레이션 번호를 V5에서 **V6**으로 바꿨습니다(main의 V5와 충돌, #274).

---

## 2. 브랜치 정리 (완료)

- 삭제: `refactor/remove-app-complete-path`(#244 포함), `feat/193-feedback-rep-key`(#238),
  `work/2026-08-15`·`fix/idempotent-duplicate-writes`·`fix/ddl-rig-stop-writer`·`work/2026-08-15-p6`(모두 다른 브랜치로 대체했거나 중복)
- PR로 올림: #289(머지), #290(머지), #291(draft, 아래 §3)

---

## 3. 🔴 끝내지 못한 일 (이어서 할 때 여기부터)

### 3-1. #304: #187 (b) 콜백 상태 확인 · **머지 직전**
- 브랜치 `fix/187-callback-status-guard`, 워크트리 `E:/init-wt-187b`
- 내용: `savePoseDataBatch`에서 세션이 `IN_PROGRESS`가 아니면 batch를 **버립니다**(종료 후에 넣은 데이터와 늦게 온 정상 batch 모두).
  지표는 `shadowfit.pose.batch.rejected`입니다. `ReattachTimeoutRaceTest`의 검증도 새 동작에 맞췄습니다.
- **로컬에서 전체 테스트를 통과했습니다(exit 0).** CI에서는 **가끔 실패하는 #296**(`GrpcServerDeadlineProbeTest:200`, 타이밍 문제)만 실패해
  **다시 실행해 두었습니다**(run 32387432462). ✅ **할 일: CI 통과를 확인한 뒤 `gh pr merge 304 --squash --delete-branch`**
- ⚠️ 이 PR로 #187이 **해결되지는 않습니다.** «종료한 뒤»의 요청만 막는 보조 방어이고, 핵심은 (d)입니다.

### 3-2. #185: refresh token 해싱 · **일부만 확인, PR 없음**
- 브랜치 `fix/185-hash-refresh-token`(푸시함), 워크트리 `E:/init-wt-185`, 커밋 `3b288c6`
- 완료: `RefreshTokenHasher`(SHA-256 hex) 추가, `MemberService`의 로그인과 재발급에서 해시 저장,
  **유예 기간 처리 ㄱ(새 토큰 발급)**, V7(기존 평문 행 삭제), 쓰이지 않던 `deleteByToken` 제거
- 확인: `TokenReissueIntegrationTest`(6건. 유예 기간 재발급과 반복 유실 시 revoke 추가)와 `MemberServiceTest` **통과**
- **할 일**: ① **전체 테스트 1회**(`cd E:/init-wt-185/backend && ./gradlew test`) ② PR 생성 ③ CI 통과 확인 ④ 머지
- 결정 이유(사용자 확정): 해시는 SHA-256입니다. 토큰이 충분히 무작위라 BCrypt가 필요 없습니다. 유예 기간 처리는 **ㄱ**입니다. ㄴ은 사용하기 불편해지고, ㄷ은 배포 환경에 의존하며 방어가 약합니다.
  **실제 사용자가 생기면 ㄷ(복호화할 수 있는 암호화)으로 바꿀지 다시 검토합니다.** ㄱ을 선택해도 나중에 바꿀 수 있습니다(해시라 원문이 다시 노출되지 않음).

### 3-3. #187 핵심 방어 (d): **시작 전**
- 안 (d) 세션 nonce와 (b)를 함께 씁니다. 설계는 `ai-session-ownership-verification.md` §3-(d)·§7에 있습니다.
- 🟢 #295가 머지돼 (d)에서 고칠 AI 서버 파일 4개의 충돌 위험이 **없어졌습니다.** 현재 main에서 바로 시작할 수 있습니다.
- 범위(14개 파일): proto 양쪽, `V8`, `Session`/`SessionService`(nonce 생성), 응답 DTO 2개,
  `ExerciseAnalysisService`(start·reattach에 nonce), AI 서버 `session_state.py`·`exercise_servicer.py`·`pose.py`·`models/pose.py`, pb2 **2벌**(#132)
- **2단계로 배포합니다**: ① nonce가 있으면 검증하고 없으면 통과시킵니다(기존 앱과 호환). ② 프론트가 nonce를 보내기 시작하면 필수로 바꿉니다. 바로 필수로 하면 머지하는 순간 프론트의 모든 세션이 실패합니다.
- 시작하기 전에 **격리한 환경에서 다른 사용자의 데이터를 넣는 상황을 재현해야 합니다.** 지금은 AI 컨테이너에 토큰이 없고 MySQL이 느려 **코드만 읽고 확인했습니다.**

### 3-4. #291: 진척 % (draft)
- 수치가 08-16 기준이라 오래됐습니다. #204, #205, #276, 복제(E3, #289에서 완료)를 반영한 뒤 ready로 바꿉니다.

---

## 4. 이번에 등록한 이슈

- **#296** `GrpcServerDeadlineProbeTest`가 타이밍에 따라 가끔 실패해 CI도 가끔 실패합니다. **일정 시간 기다리는 대신 조건이 맞을 때까지 확인하도록 고쳐야 합니다.**

---

## 5. M1 진행 상태 (제품 점수 기준)

목적지 문서의 마일스톤 M1(신뢰성·보안 최소 기준):
- ✅ #276 데드락 재시도, ✅ #188 rep 유실 방지(둘 다 #280으로 머지)
- 🟡 #187: (b)는 머지 직전(#304), (d)는 시작 전
- ⬜ #185: 코드 완료, 머지 전(§3-2)

**남은 큰 일**: #187 (d)와 M4(운영·배포: 상시 호스트, prod compose 실제 확인, 운영 환경 모니터링)입니다.
제품 점수에서 보안 3.0과 운영 2.5가 가장 부족합니다(별도 평가 참고).
