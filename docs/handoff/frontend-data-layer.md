# 프론트 작업 요청: 서버 호출 코드 7개 추가

작성: 2026-06-04 · 완료 확인: **2026-08-08** · 대상: 프론트 담당

화면(.tsx)은 모두 작성했지만 **서버를 호출하는 service와 type 파일 7개가 없어** expo가 실행되지 않습니다. 백엔드 API는 모두 있고 Postman으로 확인했습니다. 아래 7개를 백엔드 응답 형식에 맞춰 만들면 연결됩니다.

> ## ✅ 요청한 7개를 모두 만들었습니다 (2026-08-08 파일 확인)
>
> 아래 본문은 요청 당시 내용입니다. 이제는 *어떤 형식으로 만들었는지* 확인할 때 참고하면 됩니다.
>
> | 요청 | 상태 |
> |---|---|
> | `types/preference.ts`, `types/feedback.ts`, `types/pose.ts` | ✅ 3/3(`frontend/types/`) |
> | `services/memberService.ts`, `preferenceService.ts`, `exercisesService.ts`, `aiService.ts` | ✅ 4/4(`frontend/services/`) |
>
> `frontend/services/`에는 기존 `api.ts`, `authService.ts`와 이 문서에 없던 `reportService.ts`도 있습니다.
>
> ⚠️ **언제 만들었는지는 이 문서로 알 수 없습니다.** 완료 표시가 없어 2개월 동안 «앱이 실행되지 않음»으로 읽혔습니다. [`ai-h2-auth-middleware.md`](./ai-h2-auth-middleware.md)에서도 같은 일이 있었습니다.
>
> 🔴 **§7 `aiService.ts`에는 문제가 있었습니다.** 내부 서비스 토큰이 앱 번들에 들어갔습니다([#134](https://github.com/Shadowfit/init/issues/134)). 이 문서에서 *"Spring이 아니라 AI 서버를 직접 호출"* 한다고 주의를 준 항목입니다.
>
> **남은 프론트 작업은 세션 생명주기 처리입니다** → [`frontend-session-lifecycle.md`](./frontend-session-lifecycle.md). 2026-08-08 기준으로 `frontend/` 전체에 `reattach`를 호출하는 코드가 **없습니다.**

## 앱이 실행되지 않는 이유

화면 코드가 없는 모듈을 import하고 있어 Metro 번들러가 파일을 찾지 못합니다. 하나만 없어도 **앱 전체가 실행되지 않습니다.** 백엔드 문제가 아니라 **프론트에 서버 호출 코드가 없는 것**입니다.

## 없는 파일 7개와 영향을 받는 화면

| 파일 | 영향을 받는 화면 |
|---|---|
| `services/memberService.ts` | 온보딩, 마이페이지, **authStore(앱에 들어갈 때 로그인·온보딩 확인)** |
| `services/exercisesService.ts` | 운동, 보고서 |
| `services/aiService.ts` | 운동(실시간 자세 분석) |
| `services/preferenceService.ts` | 마이페이지(TTS) |
| `types/feedback.ts` | 운동, 보고서 |
| `types/pose.ts` | 운동 |
| `types/preference.ts` | 마이페이지 |

> 작성 방식은 기존 `services/authService.ts`, `services/api.ts`, `types/auth.ts`를 따릅니다. service는 `api.get/post/patch<T>(...)`로 axios 응답을 반환하고, 화면에서는 `.then(res => res.data)`로 씁니다.

---

## 파일별 요구사항 (백엔드 응답 형식 포함)

### 1. `types/preference.ts`

```ts
export interface TtsPreference { ttsEnabled: boolean; ttsSpeed: number } // 0.5~2.0
export interface TtsPreferenceUpdate { ttsEnabled?: boolean; ttsSpeed?: number } // 부분 업데이트
```

근거: `dto/preference/TtsPreferenceDto`, `TtsPreferenceUpdateDto`

### 2. `types/feedback.ts`

```ts
export type FeedbackType =
  | 'KNEE_OUT' | 'KNEE_IN' | 'HIP_LOW' | 'HIP_HIGH'
  | 'BACK_BENT' | 'SHOULDER_TILT' | 'ELBOW_BENT' | 'HEAD_DOWN';

export const FEEDBACK_TYPE_LABEL: Record<FeedbackType, string> = {
  KNEE_OUT: '무릎이 발끝보다 나감',
  KNEE_IN: '무릎이 안쪽으로 모임',
  HIP_LOW: '엉덩이 처짐',
  HIP_HIGH: '엉덩이 과도하게 들림',
  BACK_BENT: '등 굽음',
  SHOULDER_TILT: '어깨 비대칭',
  ELBOW_BENT: '팔꿈치 굽음',
  HEAD_DOWN: '고개 숙임',
};

export interface FeedbackTemplate { feedbackType: FeedbackType; message: string; priority: number }

export interface FeedbackTypeBucket {
  feedbackType: FeedbackType; count: number;
  avgSyncRate: number; minSyncRate: number; maxSyncRate: number;
}
export interface SessionFeedbackSummary {
  sessionId: number; totalCount: number; byType: FeedbackTypeBucket[];
}
```

근거: `model/exercise/FeedbackType`(8종), `FeedbackTemplateDto`, `SessionFeedbackSummaryDto`

> `FEEDBACK_TYPE_LABEL`은 `exercise.tsx`(AI가 찾은 자세 오류 이름)와 `[id].tsx`(집계 이름)에서 함께 씁니다.

### 3. `types/pose.ts`

```ts
import type { FeedbackType } from './feedback';
export type AiFeedbackType = FeedbackType; // 동일 8종

export interface PoseDetectRequest {
  image: string;          // base64
  exercise_type: string;  // 'squat' | 'lunge' | 'plank' ... (AI는 squat만 구현)
  session_id: number;
  timestamp_sec: number;
}
export interface PoseDetectResponse {
  success: boolean;
  sync_rate?: number | null;
  rep_count?: number | null;
  rep_completed?: boolean;
  feedback_type?: AiFeedbackType | null; // ⚠️ 아래 주의
  angles?: number[] | null;
  message?: string | null;
}
```

근거: AI `app/models/pose.py`(PoseRequest, PoseResponse)

> ⚠️ **앱과 AI 서버가 맞지 않는 부분:** AI 서버의 `PoseResponse`에는 `feedback_type` 필드가 **없는데** `exercise.tsx`는 `r.feedback_type`을 읽습니다. 그래서 자세 오류 안내가 한 번도 나오지 않습니다. 타입은 optional로 두고, 실제로 동작하게 하려면 **AI 서버 응답에 feedback_type을 추가**하도록 AI 담당자와 협의해야 합니다.

### 4. `services/memberService.ts`

```ts
import api from './api';
import type { OnboardingResponse, OnboardingPatchRequest } from '@/types/user';

export const memberService = {
  getOnboarding: (email: string) =>
    api.get<OnboardingResponse>(`/member/onboarding/${encodeURIComponent(email)}`),
  updateOnboarding: (email: string, data: OnboardingPatchRequest) =>
    api.patch<OnboardingResponse>(`/member/onboarding/${encodeURIComponent(email)}`, data),
};
```

- `OnboardingResponse`와 `OnboardingPatchRequest`는 **기존 `@/types/user`에 있습니다.** 타입을 새로 만들 필요가 없습니다.
- 사용하는 곳: `authStore`(로그인하거나 세션을 복원할 때 온보딩을 마쳤는지 확인), `mypage`, `onboarding`

### 5. `services/preferenceService.ts`

```ts
import api from './api';
import type { TtsPreference, TtsPreferenceUpdate } from '@/types/preference';

export const preferenceService = {
  getTts: () => api.get<TtsPreference>('/preferences/tts'),
  updateTts: (data: TtsPreferenceUpdate) => api.patch<TtsPreference>('/preferences/tts', data),
};
```

### 6. `services/exercisesService.ts`

```ts
import api from './api';
import type { FeedbackTemplate, SessionFeedbackSummary } from '@/types/feedback';

interface StartSessionRequest { exerciseId: number }
interface StartSessionResponse { sessionId: number; exerciseId: number; startTime: string; status: string }

export const exercisesService = {
  startSession: (data: StartSessionRequest) =>
    api.post<StartSessionResponse>('/exercises/sessions', data),          // 202
  endSession: (sessionId: number) =>
    api.patch<void>(`/sessions/${sessionId}/end`),                        // 200
  getFeedbackTemplates: (exerciseId: number) =>
    api.get<FeedbackTemplate[]>(`/exercises/${exerciseId}/feedback-templates`),
  getSessionFeedbackSummary: (sessionId: number) =>
    api.get<SessionFeedbackSummary>(`/sessions/${sessionId}/feedback-summary`),
};
```

근거: `VideoRequestDto`(요청: exerciseId), `ExercisesResponseDto`(응답: sessionId), `SessionController`, `FeedbackTemplateController`, `SessionFeedbackController`

### 7. `services/aiService.ts` ⚠️ (Spring이 아니라 AI 서버를 직접 호출)

```ts
import axios from 'axios';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import type { PoseDetectRequest, PoseDetectResponse } from '@/types/pose';

function resolveAiBaseUrl(): string {
  const override = process.env.EXPO_PUBLIC_AI_BASE_URL;
  if (override) return override;
  const hostUri = Constants.expoConfig?.hostUri ?? '';
  let host = hostUri.split(':')[0] || 'localhost';
  if (Platform.OS === 'android' && (host === 'localhost' || host.startsWith('127.'))) host = '10.0.2.2';
  return `http://${host}:8000/api/v1`; // AI FastAPI :8000
}

const aiApi = axios.create({ baseURL: resolveAiBaseUrl(), timeout: 8000 });
aiApi.interceptors.request.use((config) => {
  const token = process.env.EXPO_PUBLIC_AI_PUBLIC_TOKEN;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export const aiService = {
  detectPose: (data: PoseDetectRequest) => aiApi.post<PoseDetectResponse>('/pose', data),
};
```

- **base URL은 AI 서버 `:8000` + `/api/v1`입니다**(Spring `:8080`이 아님). 최종 주소는 `POST {host}:8000/api/v1/pose`입니다.
- **인증: `Authorization: Bearer ${EXPO_PUBLIC_AI_PUBLIC_TOKEN}`**(AI 서버의 `InternalAuthMiddleware`가 검사)
  - **2026-08-09 이름 변경**: `EXPO_PUBLIC_INTERNAL_API_TOKEN` → `EXPO_PUBLIC_AI_PUBLIC_TOKEN`. Spring과 AI 서버가 gRPC에 쓰는 내부 토큰과 **값을 나눴습니다**([이슈 #134](https://github.com/Shadowfit/init/issues/134), [`ai-auth-token-flow.md`](../decisions/ai-auth-token-flow.md)). 여기에 내부 토큰을 다시 넣으면 안 됩니다.
- `EXPO_PUBLIC_AI_PUBLIC_TOKEN`이 없으면 `exercise.tsx`가 자세 분석 요청을 보내지 않습니다. 현재 개발 환경의 동작과 같습니다.
- 근거: `docker-compose.yml`(8000:8000), AI `app/api/router.py`(prefix `/api/v1`), `app/api/endpoints/pose.py`(`POST /pose`), `app/middleware/auth.py`

---

## 환경변수 (frontend)

| 변수 | 용도 | 필수 여부 |
|---|---|---|
| `EXPO_PUBLIC_AI_PUBLIC_TOKEN` | AI 서버 Bearer 인증. 없으면 운동 화면이 자세 분석 요청을 보내지 않음.<br>⚠️ 서버의 `AI_PUBLIC_TOKEN`과 값이 같아야 하고, `INTERNAL_API_TOKEN`과는 **달라야** 함 | AI 서버를 연결할 때 필수 |
| `EXPO_PUBLIC_AI_BASE_URL` | AI 서버 주소를 직접 지정(기본값은 Metro host:8000) | 선택 |

## 별도로 처리할 문제 (이번 7개와 무관)

1. **`report/[id].tsx`**: `feedback-summary`를 연결하는 중이고 `MOCK_REPORT`가 일부 남아 있습니다. 요약 카드, 종목별 결과, 가장 낮은 구간은 아직 실제 데이터를 쓰지 않습니다. 백엔드의 `GET /reports/session/{id}`(`SessionReportResponse`)를 쓰면 됩니다. 타입은 `types/report.ts`에 `SessionReportResponse`로 정의해 두었습니다.
2. **AI 서버 응답에 `feedback_type`이 없음**(위 3번): 운동 화면에 자세 오류 안내가 나오지 않습니다. AI 서버 담당자와 협의가 필요합니다.

## 이미 끝낸 것 (참고)

- ✅ `services/reportService.ts`, `types/report.ts` 추가(홈, 활동, 달력)
- ✅ `index.tsx`의 `onDayPress`를 `/reports/daily`에 연결
- ✅ 백엔드 활동 보고서 NPE 수정과 `/reports/daily` 추가 → **PR #14**(`fix/report-npe-and-daily`)

## 완료 기준

- [ ] 7개 파일을 만들고 `npx tsc --noEmit` 통과
- [ ] `npx expo start`로 앱 실행 성공(모듈을 찾지 못하는 빨간 오류 없음)
- [ ] 로그인한 뒤 홈, 활동, 달력, 마이페이지, 운동, 보고서 화면에 들어갈 때 백엔드를 호출하는지 확인
