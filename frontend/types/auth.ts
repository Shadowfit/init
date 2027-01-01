// 요청·응답 모양은 백엔드에서 생성한 타입(api.gen.ts ← api/openapi.json)을 그대로 쓴다.
// 손으로 따라 쓰던 때는 백엔드 UserRole 에 TRAINER 가 생겨도 여기 'ADMIN' | 'USER' 가 그대로 남아 아무 검사도 실패하지 않았다.
// DTO 가 바뀌면 OpenApiContractTest → npm run gen → 이 파일을 쓰는 곳의 tsc 순서로 드러난다.
import type { components } from './api.gen';

type Schemas = components['schemas'];

export type LoginRequest = Schemas['LoginRequestDto'];
export type LoginResponse = Schemas['LoginResponseDto'];
export type UserRole = NonNullable<LoginResponse['role']>;

// 백엔드 MemberRequestDto. role 은 없다 — 서버가 USER 로 고정한다 (이슈 #138).
export type SignupRequest = Schemas['MemberRequestDto'];
export type Sex = SignupRequest['sex'];

// LogoutRequest 는 없앴다 — POST /member/logout 은 본문을 받지 않는다 (이슈 #137).
// 서버가 지울 대상을 Authorization 헤더의 요청자로 정하므로 보낼 것이 없다.

// 백엔드 ReissueRequestDto (이슈 #135)
//
// refresh 하나만 보낸다. 이 API 는 access 가 **만료된 뒤**에 부르는 것이 정상 경로라
// 인증을 안 태우고, 신원은 refresh token 자신의 서명에서 나온다.
// 응답은 LoginResponse 와 같은 모양이다 — access·refresh 가 **둘 다** 새 값으로 온다(회전).
export type ReissueRequest = Schemas['ReissueRequestDto'];

// 구글·카카오 로그인. token 은 구글이면 ID 토큰, 카카오면 액세스 토큰이다.
export type SocialProvider = Schemas['SocialLoginRequestDto']['provider'];
export type SocialLoginRequest = Schemas['SocialLoginRequestDto'];
export type SocialSignupRequest = Schemas['SocialSignupRequestDto'];
export type SocialLinkRequest = Schemas['SocialLinkRequestDto'];
export type SocialLoginResponse = Schemas['SocialLoginResponseDto'];

// 클라이언트에서 보관하는 사용자 식별 정보
// 백엔드에 getMe 엔드포인트가 없어서 토큰에 담긴 정보로만 구성
export interface AuthUser {
  email: string;
  role: UserRole;
  // getMe 가 없어 온보딩 조회(GET /member/onboarding/{email}) 응답의 id·username 으로 채운다.
  // 그 조회가 실패하면 undefined 로 남으니, 쓰는 쪽은 «모름» 을 감안할 것 (피드의 «(나)» 표시 정도).
  memberId?: number;
  username?: string;
}
