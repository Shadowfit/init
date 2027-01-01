// 백엔드 응답·요청 모양은 api.gen.ts(← api/openapi.json, 백엔드 OpenApiContractTest 가 지킨다)를 그대로 쓴다.
// 손으로 따라 쓰면 DTO 가 바뀌어도 아무 검사도 실패하지 않는다. 여기 남은 interface 는 서버 계약이 아닌 것(화면 상태·JSON 문자열 안쪽 등)이다.
import type { components } from './api.gen';

type S = components['schemas'];

// 백엔드 enum 그대로 (com.shadowfit.model.member.WorkoutLevel, SelectedPersona)
export type WorkoutLevel = NonNullable<OnboardingResponse['workoutLevel']>;

export type SelectedPersona = OnboardingResponse['selectedPersona'];

// 화면 입력 상태
export interface OnboardingData {
  workoutLevel: WorkoutLevel | null;
  height: number | null; // cm — null = 아직 안 적음
  weight: number | null; // kg
  persona: SelectedPersona | null;
}

// 백엔드 OnboardingDto (GET 응답)
export type OnboardingResponse = S['OnboardingDto'];

// 백엔드 OnboardingRequestDto (PATCH 요청)
export type OnboardingPatchRequest = S['OnboardingRequestDto'];

// 마이페이지/리포트용으로 손으로 써 두었던 UserProfile·WorkoutSession·ExerciseRecord·DailyRecord·WeeklyStats·WorkoutReport 는
// 쓰는 곳도 대응하는 API 도 없어 지웠다(2026-12-09, 생성 타입으로 옮기며 확인).
