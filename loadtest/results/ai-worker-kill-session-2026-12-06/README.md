# 세션 도중 AI 워커를 죽이면 세션이 이어지는가 (2026-12-06, 로컬 격리 스택)

드라이버: [`../../measure_ai_worker_kill_session_continuity.py`](../../measure_ai_worker_kill_session_continuity.py)
조건: 로컬 Docker(`docker-compose.iso.yml` + 컨테이너 이름만 바꾼 오버라이드, 새 볼륨), 브랜치 `feat/ai-session-assignment-record`(#990),
AI 워커 3개, 영상 `자세좋은거.mp4`(스쿼트, 저장소 밖), 3fps, rep 2회가 쌓이면 그 세션의 워커 uvicorn 을 SIGKILL. 각 1판.

## 가설

워커별 서킷은 **Spring → AI 호출의 실패**로만 열린다. 운동 중에는 Spring 이 AI 를 거의 안 부른다(프레임은 폰 → AI 직결).
그래서 세션 도중 워커가 죽으면 서킷이 안 열리고, 자동 재부착(#581)이 안 일어나며, 다시 뜬 워커는 세션을 모른다.

## 결과

| | `wait` — 앱의 끊김 처리를 무시하고 계속 보냄 | `reattach` — 첫 SESSION_NOT_FOUND 에 `POST /sessions/{id}/reattach` 1회 |
|---|---|---|
| kill → nginx 502 | 0.69초 | 0.56초 |
| kill → 워커 재기동(첫 SESSION_NOT_FOUND) | 5.88초 | 6.44초 |
| 자동 재부착 아웃박스 행 | **0건** (서킷 안 열림) | — |
| 회복 | **45초 동안 SESSION_NOT_FOUND 116회, 회복 못 함** | kill 후 **7.08초**에 회복, 재부착 1회(200, rep 2 복원) |
| 세션 최종 상태 | **FAILED**, total_reps 0, 리포트 없음 | COMPLETED, total_reps 5, 리포트 totalReps 5 |
| pose_data rep | 1·2 (저장은 됐지만 세션이 FAILED 라 결과로 안 남음) | 1·2·3·4·5 연속, 시각 단조 증가 |

원본: `wait/`, `reattach/` 의 `timeline.csv`·`summary.json`.

## 읽기

1. **가설 확인.** 세션 도중 워커가 죽으면 지금 구조는 혼자 회복하지 못한다. 워커는 6초 안에 다시 뜨지만(D5) 세션 상태가 없고,
   Spring 은 장애를 모른다. 앱은 SESSION_NOT_FOUND 에서 «다시 시작해주세요» 로 멈춘다(실험 당시 `exercise.tsx` fatal 분기,
   이후 #1088 이 5초 유예를 넣었지만 유예가 끝나면 똑같이 멈춘다).
   **이미 끝낸 rep 2회도 세션이 FAILED 로 닫히면서 결과에서 사라진다.**
2. **재부착 API 는 이미 맞게 동작한다.** 앱이 한 번만 부르면 rep 수·시각을 DB 에서 복원해 이어 세고, 끝까지 COMPLETED 로 간다.
   빠진 것은 «언제 부르나» 하나다.
3. #581(서킷 OPEN → 자동 재부착)은 **Spring 호출이 실패할 때**의 안전망이고, 운동 중 워커 사망은 그 안전망 밖이다.

## 한계

- 각 1판, 로컬. 재기동 시간(약 6초)은 이 PC 기준이다.
- `reattach` 열은 **지금 앱에 없는 동작**을 드라이버가 흉내 낸 것이다 — 고칠 경우의 효과이지 현재 동작이 아니다.
- 진행 중이던 rep(죽는 순간의 미완 rep)은 두 판 모두 잃는다 — 설계상 의도(재부착은 완료 rep 까지 복원).

## 후속 — 앱 수정 (2026-12-16)

`frontend/lib/sessionLinkGrace.ts`: «세션 없음»(`SESSION_NOT_FOUND`·`NO_LEASE`)이 5초 이어지면 멈추기 전에 재부착을 부른다.
5초 간격으로 최대 3번, 그래도 안 풀리면 그때 «연결 끊김». 사진·좌표 두 프레임 경로가 같이 쓴다(`useWorkoutSession.relink`).
시작 직후 경쟁(StartAnalysis 가 아직 가는 중)은 5초 안에 풀리므로 그때는 재부착을 부르지 않는다.

- 검증: 판정 단위 테스트 + 화면 테스트(`__tests__/exerciseSessionRelink.test.tsx` — 워커 재시작 흉내, 시작 직후 경쟁, 끝내 안 풀림).
- 🟡 **실기기·실스택으로 다시 재지 않았다.** 위 `reattach` 열은 첫 SESSION_NOT_FOUND 에 바로 불렀다. 앱은 5초를 기다린 뒤 부르므로
  회복까지 걸리는 시간은 그만큼 길어질 것이다(추정: kill 후 약 12초). 세션이 이어지는 것 자체는 같은 API 라 같다고 본다.
- 2027-01-02 에 앱의 규칙으로 다시 쟀다: 중앙값 8.1초([기록](../ai-worker-kill-app-2027-01-02/README.md)). 실기기는 아직이다.
