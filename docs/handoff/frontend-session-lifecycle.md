# 프론트 작업 요청: 운동 세션 생명주기 처리

작성: 2026-07-29 · 대상: 프론트 담당

**운동 화면은 «시작»과 «정상 종료»만 처리하고, 중간에 화면을 벗어나는 경우는 처리하지 않습니다.** 그래서 세션이 끝나지 않은 채 서버에 남고, 다른 화면에서도 카메라 촬영과 분석 요청이 계속되며, AI 서버가 보낸 실패 응답도 읽지 않습니다.

백엔드와 AI 서버 코드를 비교하고 `frontend/` 전체를 확인했습니다(2026-07-29). 아래 파일 위치는 모두 직접 읽고 적었습니다.

세션 생명주기 코드는 **모두 `app/(tabs)/exercise.tsx` 한 파일**에 있습니다. 별도 store나 hook은 없습니다.

---

## 0. 현재 동작

| 사용자 행동 | 지금 일어나는 일 |
|---|---|
| 녹화 버튼 누름 | `POST /exercises/sessions`로 새 세션을 만들고 `sessionId`를 `useState`에 저장(`exercise.tsx:89`) |
| 운동 중(330ms마다) | 카메라 프레임을 `POST /api/v1/pose`로 전송(`exercise.tsx:194`) |
| 녹화 버튼 다시 누름 | `PATCH /sessions/{id}/end` 호출 후 리포트로 이동(`exercise.tsx:102-103`) |
| **탭 이동** | 세션이 끝나지 않음. **화면이 언마운트되지 않아 요청이 계속됨** |
| **뒤로가기 버튼** | 세션이 끝나지 않음. `router.back()`만 호출(`exercise.tsx:288`)하며 **역시 언마운트되지 않아 요청이 계속됨** |
| **앱을 백그라운드로 보냄** | 세션이 끝나지 않음. `AppState`를 처리하는 코드가 **없음**(실제 동작은 아래 참고) |
| **앱으로 돌아옴** | **아무것도 하지 않음.** 이어하기 코드가 없음 |

벗어나는 경우 3가지는 **세션이 끝나지 않는다는 점은 같지만, 요청이 계속되는지는 다릅니다.** 재현할 때 나눠서 확인해야 합니다.

- **탭 이동과 뒤로가기에서는 화면이 남아 있습니다.** `(tabs)/_layout.tsx:14-31`의 `Tabs`에 `unmountOnBlur`나 `freezeOnBlur`가 없어 한 번 연 탭 화면은 그대로 유지됩니다. 뒤로가기도 같은 탭 네비게이터 안에서 이동하므로 언마운트되지 않습니다. 그래서 요청을 멈추는 cleanup(`exercise.tsx:195-198`)이 **실행되지 않습니다.**
- cleanup은 의존성(`[isRecording, sessionId, exerciseId]`, `:199`)이 바뀌거나 화면이 실제로 언마운트될 때만 실행됩니다.
- **백그라운드에서의 동작은 OS가 결정합니다.** 앱에는 처리 코드가 없고, JS 타이머와 카메라가 어떻게 되는지는 iOS와 Android, 빌드 종류에 따라 다릅니다. ⚠️ **실제 기기에서 확인하지 않았습니다.** 코드로 확인한 것은 `AppState` 리스너가 없다는 점까지입니다.

`PATCH /sessions/{id}/end`를 호출하는 곳은 **한 곳뿐**입니다. 녹화 버튼을 두 번째 눌렀을 때입니다(`exercise.tsx:97-105`, 버튼은 `:414`).

---

## 1. 화면을 벗어나도 세션이 끝나지 않습니다

### 확인한 것

화면을 벗어날 때 세션을 끝내는 코드를 모두 찾아봤지만 **하나도 없었습니다.**

| 확인한 코드 | 결과 |
|---|---|
| `AppState` 리스너(백그라운드 감지) | `frontend/` 전체에 **0건** |
| `navigation.addListener('beforeRemove' / 'blur')` | **0건** |
| `BackHandler`(Android 뒤로가기) | **0건** |
| `useFocusEffect` | 3곳. 모두 데이터를 다시 불러오는 용도(`index.tsx:66`, `activity.tsx:22`, `mypage.tsx:58`)이고 운동 화면에는 없음 |
| `exercise.tsx`의 useEffect cleanup | 3개 모두 세션과 무관. 안내 문구 `clearTimeout`(`:135`), 요청 중지(`:195-198`), 애니메이션 `pulse.stop()`(`:232`) |

화면 안의 뒤로가기 버튼도 `router.back()`만 호출합니다(`exercise.tsx:288`).

### 서버에서 일어나는 일

세션이 `end_time = null`, `status = IN_PROGRESS`로 남고 AI 서버에도 중단 신호가 가지 않습니다. 나중에 백엔드의 타임아웃 스케줄러가 세션을 정리합니다. 기준은 **`시작 시각 + 예상 운동 시간 + 30분`** 입니다(`SessionTimeoutScheduler.java:81-83`). 화면을 벗어난 시점이 아니라 **시작한 시점**부터 계산하므로 일찍 벗어날수록 오래 남습니다.

| 예상 20분 운동에서 벗어난 시점 | 세션이 정리되기까지 |
|---|---|
| 시작 5분 후 | **45분** |
| 시작 20분 후 | 30분 |

그동안 세션은 계속 `IN_PROGRESS`이고, 정리될 때는 `COMPLETED`가 아니라 **`FAILED`** 로 기록됩니다. 사용자가 실제로 한 운동이 «실패»로 남습니다.

### 필요한 작업

`AppState`가 `background`나 `inactive`로 바뀌거나 사용자가 화면을 떠나면 최소한 **분석 요청은 멈춰야** 합니다. 이때 `end`를 호출해 세션을 끝낼지, 나중에 이어서 할지는 §4의 이어하기 설계와 함께 서버 담당자와 정해야 합니다.

---

## 2. 다른 화면에서도 카메라 촬영과 요청이 계속됩니다 ⚠️

`(tabs)` 네비게이터에 `unmountOnBlur`나 `freezeOnBlur` 설정이 없습니다(`app/(tabs)/_layout.tsx:14-31`). 그래서 **다른 탭으로 이동하거나 뒤로가기를 눌러도** 운동 화면이 **마운트된 채로 남습니다.** 뒤로가기(`router.back()`, `exercise.tsx:288`)도 같은 탭 네비게이터 안에서 이동하기 때문입니다.

요청을 보내는 `useEffect`의 의존성은 `[isRecording, sessionId, exerciseId]`(`exercise.tsx:199`)이라 **화면을 이동해도 다시 실행되지 않습니다.** cleanup(`:195-198`)도 의존성이 바뀌거나 화면이 언마운트될 때만 실행됩니다. 그 결과 **330ms 타이머가 계속 돌면서** `takePictureAsync`와 `POST /api/v1/pose`를 호출합니다(`exercise.tsx:194`).

사용자가 다른 화면을 보는 동안에도 **1초에 3번 사진을 찍고 서버에 요청합니다.** 배터리와 데이터를 쓰고 서버 부하도 늘어납니다. 운동과 관계없는 프레임까지 `pose_data`에 쌓입니다.

**이어하기 기능과 관계없이 지금 일어나는 문제입니다.** 이어하기를 만들지 않더라도 고쳐야 합니다.

> 참고: `EXPO_PUBLIC_AI_PUBLIC_TOKEN`이 있어야 요청을 보냅니다(`exercise.tsx:144-145`). 이 값이 없는 환경에서는 문제가 나타나지 않습니다. 2026-08-09 전에는 이름이 `EXPO_PUBLIC_INTERNAL_API_TOKEN`이었고 [이슈 #134](https://github.com/Shadowfit/init/issues/134)에서 나눴습니다.

---

## 3. AI 서버의 실패 응답을 읽지 않습니다 ⚠️

`exercise.tsx:174-191`은 자세 분석 응답에서 필드 3개만 읽습니다.

```ts
const r = res.data;
if (r.sync_rate != null) setSyncRate(Math.round(r.sync_rate));
if (r.feedback_type) setLastFeedback(r.feedback_type);
if (r.rep_count != null) setRepCount(r.rep_count);
```

`r.success`와 `r.message`는 **전혀 읽지 않습니다.** 타입에는 둘 다 있습니다(`types/pose.ts:19`, `types/pose.ts:25`).

### 문제가 되는 이유

AI 서버는 세션을 찾지 못해도 **HTTP 오류를 반환하지 않습니다.** `200 OK`에 아래처럼 담아 보냅니다(`ai-server/app/api/endpoints/pose.py:64-69`).

```json
{ "success": false, "message": "세션 42가 시작되지 않았습니다 (StartAnalysis 먼저 호출 필요)" }
```

axios는 `200`이면 예외를 던지지 않고, 앱은 이 응답을 그냥 버립니다. 그 결과 다음 문제가 생깁니다.

- **화면의 싱크로율과 횟수가 마지막 값에서 멈춥니다.** 새 값이 오지 않기 때문입니다.
- 이미 없는 세션에 **330ms마다 계속 요청합니다.** 멈추는 조건이 없습니다.
- 사용자는 아무 안내도 받지 못합니다.

`catch`(`exercise.tsx:186-191`)는 HTTP나 네트워크 오류만 처리하고, 내용도 `__DEV__`일 때 `console.warn`을 남기는 것이 전부입니다. `aiService.ts:20-24`에도 재시도 처리는 없습니다. 타임아웃은 8000ms로 요청 간격 330ms보다 깁니다.

> 백엔드에도 같은 문제가 있어 [#58](https://github.com/Shadowfit/init/issues/58)에서 고쳤습니다. gRPC나 HTTP **요청이 성공한 것**과 응답 본문에 적힌 **처리 결과가 성공인 것**은 다른데, 요청이 성공했는지만 확인했습니다. 앱도 마찬가지입니다.

### 필요한 작업

`r.success === false`이면 (a) 요청을 멈추고, (b) 사용자에게 알리고, (c) 다시 시작할 방법을 제공해야 합니다. 최소한 아무 안내 없이 계속 요청하는 것은 막아야 합니다.

---

## 4. 이어하기: 작성 당시에는 프론트와 백엔드에 **모두 없었습니다**

### 현재 상태

`sessionId`는 **`useState` 하나에만** 있어 앱을 다시 켜면 사라집니다(`exercise.tsx:72`).

- `stores/`에는 `authStore.ts`만 있고 `persist` 미들웨어를 쓰지 않습니다(`authStore.ts:46`). 세션용 store는 없습니다.
- `SecureStore`에는 토큰과 이메일만 저장합니다(`authStore.ts:59-61` 외). `sessionId`는 저장하지 않습니다.
- `@react-native-async-storage/async-storage`가 `package.json:13`에 있지만 **import하는 코드가 없습니다.**

앱을 다시 시작하면 `sessionId`가 `null`이 되고, 요청 전 조건 검사(`exercise.tsx:143`)에서 멈춥니다. 사용자는 녹화 버튼을 다시 누를 수밖에 없고, 그러면 `startSession`(`exercise.tsx:89`)이 **새 세션을 만듭니다.** 이전 세션은 끝나지 않은 채 남습니다.

### ~~백엔드도 마찬가지다~~ → ✅ **서버 쪽은 완료했습니다 (2026-07-31)**

이 문서를 처음 쓸 때는 세션 API가 3개뿐이었고 이어하기용 API가 없었습니다. 지금은 **2개를 추가해 프론트 작업만 남았습니다.**

| API | 용도 | 상태 |
|---|---|---|
| `GET /sessions/active` | 진행 중인 내 세션 조회. **`sessionId`를 서버에서 다시 받음** | ✅ 추가(#59 1단계) |
| `POST /sessions/{sessionId}/reattach` | 재부착. AI 서버의 분석 상태를 되살림 | ✅ 추가(#59 2단계) |
| `POST /exercises/sessions` | 시작. 항상 새 세션을 만듦(`ExercisesController.java:52-63`) | 기존 |
| `PATCH /sessions/{sessionId}/end` | 종료 | 기존 |
| `DELETE /sessions/{sessionId}` | 삭제(앱에서 호출하는 곳 없음) | 기존 |

**`sessionId`를 휴대폰에 저장하지 않아도 됩니다.** `GET /sessions/active`로 서버에서 받을 수 있어 `async-storage`가 필요 없습니다. 앱을 다시 설치하거나 기기를 바꿔도 동작하고, 저장해 둔 id가 이미 `FAILED`로 끝난 세션일 걱정도 없습니다.

### 프론트에서 할 일 (3단계)

**1. 운동 화면에 들어오거나 앱으로 돌아올 때 `GET /sessions/active` 호출**

- `204 No Content` → 진행 중인 세션이 없습니다. 평소처럼 «시작» 버튼을 보여 줍니다.
- `200`이고 `endTime == null` → **이어서 할 수 있는 세션이 있습니다.** 2번으로 갑니다.
- `200`이고 `endTime != null` → 사용자가 이미 종료를 눌렀고 결과를 처리하는 중입니다. 이어하기를 권하면 안 됩니다.

**2. 프레임을 보내기 전에 `POST /sessions/{sessionId}/reattach` 호출.** 호출하지 않으면 AI 서버가 프레임을 모두 거부합니다.

| 응답 | 의미 | 앱에서 할 일 |
|---|---|---|
| `200` | 재부착 성공 | 같은 `sessionId`로 분석 요청 재개 |
| `404` | 다른 사람의 세션, 없는 세션, 이미 끝났거나 종료를 요청한 세션 | 이어하기를 포기하고 새 세션 시작 |
| `410 W008` | 이어할 수 있는 시간(운동 시간 + 30분)이 지남 | 안내 후 새 세션 시작 |
| `503 W009` | AI 서버에 연결하지 못함 | **세션은 남아 있습니다.** 잠시 후 다시 시도합니다. 여러 번 요청해도 안전합니다 |

`200` 응답 본문:

```json
{
  "sessionId": 42,
  "restoredRepCount": 8,
  "alreadyActive": false,
  "analyzerStateReset": true,
  "message": "8회까지 이어서 진행합니다. 자세 판정이 잠시 흔들릴 수 있습니다."
}
```

- `restoredRepCount`: **화면의 횟수를 이 값으로 맞춰야 합니다.** 0부터 표시하면 서버가 센 횟수와 달라집니다.
- `alreadyActive: true`: AI 서버에 상태가 남아 있어 아무것도 하지 않았다는 뜻입니다. 잃은 데이터가 없으며 안내 문구도 다릅니다.
- `analyzerStateReset: true`: 아래 주의 사항에 해당합니다. `message`를 화면에 그대로 보여 줘도 됩니다.

**3. `AppState` 처리.** 화면을 벗어나면 요청을 멈추고, 돌아오면 1번부터 진행합니다.

> ⚠️ **재부착해도 되살리지 못하는 상태가 있습니다.** 횟수는 이어지지만 분석기 내부 상태(1회 동작의 진행 단계, 각도를 부드럽게 만드는 데 쓰는 이전 값)는 초기화됩니다. 재부착할 때 하던 1회의 프레임도 버려집니다. 사용자에게는 **«횟수는 이어지지만 처음 몇 프레임 동안 자세 판정이 불안정할 수 있음»** 으로 나타납니다. 이 점은 감수하기로 정했고(`session-resume-and-ai-state.md` §4-0), `analyzerStateReset`과 `message`로 알려 줍니다.
>
> ⚠️ 재부착한 세션의 **리포트에 나오는 평균, 최대, 최소 싱크로율은 재부착한 뒤의 값만 반영합니다.** 전체 횟수는 정확합니다. 같은 문서 §7-1에 해결하지 못한 문제로 적어 두었습니다.

---

## 5. 권장 순서

| 순위 | 항목 | 이유 |
|---|---|---|
| 1 | §2 화면을 옮기면 요청 중지 | 이어하기 설계와 **관계없이** 지금 일어나는 문제. 수정 범위도 작음(`_layout.tsx` 옵션 또는 요청 `useEffect`의 의존성) |
| 2 | §3 `success:false` 처리 | 역시 이어하기와 관계없이 필요. 없는 세션에 계속 요청하는 것은 막아야 함 |
| 3 | §1 화면을 벗어날 때 처리 | §4와 연결됨. 세션을 끝낼지 이어 갈지 정해야 구현할 수 있음 |
| 4 | §4 이어하기 | ~~서버 API가 먼저 필요. 백엔드 결정 대기~~ → **서버 완료(2026-07-31). 바로 시작할 수 있음** |

1과 2는 서버를 바꾸지 않고 프론트에서만 고치면 됩니다. **4도 이제 프론트 작업만 남았습니다.**

### 2026-08-08 확인: 4가지 모두 아직 프론트에 없습니다

이 문서를 쓴 뒤 **프론트에서 진행된 내용을 확인하지 못했습니다.**

```
$ grep -rn "reattach|Reattach" frontend --include=*.ts --include=*.tsx    → 0건
```

순위 4의 `POST /sessions/{id}/reattach`를 **호출하는 코드가 여전히 없습니다.** 서버는 2026-07-31에 준비를 마쳤고(`084fac7`), 그 뒤에도 재부착 처리를 **더 보완했습니다.** 타임아웃으로 정리한 세션도 AI 서버에 알리고(#98, `e28bc65`), 재부착과 타임아웃이 동시에 일어날 때의 결과를 테스트로 확인했습니다(`d440cae`). **서버는 이 기능을 쓸 것으로 보고 개발했지만 앱에는 호출하는 코드가 없습니다.**

> 🔴 **지금도 화면을 벗어나면 이 문서에 적은 대로 세션이 남습니다.** 재부착 API가 «있는 것»과 «쓰이는 것»은 다릅니다. [`../architecture/ai-backend-integration.md`](../architecture/ai-backend-integration.md) §3-1에서도 두 상태를 나눠 적기 시작했고, 이 API도 그 목록에 들어갑니다.
>
> **같은 기간에 [`frontend-data-layer.md`](./frontend-data-layer.md)에서 요청한 7개는 모두 끝났습니다.** 프론트 작업 전체가 멈춘 것이 아니라 세션 생명주기만 시작하지 않은 것입니다. 순위 1과 2는 서버 작업이 필요 없고 범위도 작은데 아직 하지 않았습니다. 권장 순서가 전달되지 않았을 가능성도 확인해야 합니다.

---

## 관련 문서와 이슈

- [`docs/decisions/session-resume-and-ai-state.md`](../decisions/session-resume-and-ai-state.md): 이어하기와 AI 서버 상태 보존(백엔드, 결정 전)
- [#59](https://github.com/Shadowfit/init/issues/59): AI 서버를 재시작하면 이어서 할 수 없는 문제
- [#58](https://github.com/Shadowfit/init/issues/58), [#60](https://github.com/Shadowfit/init/pull/60): 응답 본문의 실패를 무시하던 문제를 백엔드에서 고친 이슈와 PR
