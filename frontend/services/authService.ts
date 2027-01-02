import api from './api';
import type {
  LoginRequest,
  LoginResponse,
  SignupRequest,
  ReissueRequest,
  SocialLinkRequest,
  SocialLoginRequest,
  SocialLoginResponse,
  SocialSignupRequest,
} from '@/types/auth';

// 백엔드 MemberController prefix: /member
export const authService = {
  login: (data: LoginRequest) =>
    api.post<LoginResponse>('/member/login', data),

  // 응답은 { username } JSON — 2026-12-04 이전엔 username 문자열 그대로였다(반사형 XSS 로 잡혀 바꿨다). 앱은 본문을 안 쓴다.
  signup: (data: SignupRequest) =>
    api.post<{ username: string }>('/member/signup', data),

  // 구글·카카오. 처음이면 토큰 없이 SIGNUP_REQUIRED / LINK_REQUIRED 가 온다.
  socialLogin: (data: SocialLoginRequest) =>
    api.post<SocialLoginResponse>('/member/oauth/login', data),
  socialSignup: (data: SocialSignupRequest) =>
    api.post<SocialLoginResponse>('/member/oauth/signup', data),
  socialLink: (data: SocialLinkRequest) =>
    api.post<SocialLoginResponse>('/member/oauth/link', data),

  // 본문이 없다 — 서버는 지울 대상을 Authorization 헤더의 요청자로 정한다 (#137 ㄴ-4).
  // 예전에는 accessToken·refreshToken 을 실어 보냈는데, 전자는 블랙리스트 등록에만 쓰이다
  // 그 기능이 없어졌고 후자는 요청자 기준으로 바뀐 시점에 이미 안 쓰이고 있었다.
  logout: () => api.post<void>('/member/logout'),

  // 비밀번호 재설정(문서 41). 가입하지 않은 이메일이어도 성공으로 답한다.
  requestPasswordReset: (email: string) =>
    api.post<void>('/member/password/reset-request', { email }),
  resetPassword: (data: { email: string; code: string; newPassword: string }) =>
    api.post<void>('/member/password/reset', data),

  // 회원 탈퇴
  deleteAccount: (email: string) =>
    api.delete<void>(`/member/${encodeURIComponent(email)}`),

  // 토큰 재발급 (이슈 #135).
  //
  // ⚠️ 이걸 직접 부르지 마라 — api.ts 의 401 인터셉터가 자동으로 부른다. 손으로 부르면
  // 회전이 두 번 돌아 서로의 토큰을 무효화한다. 여기 두는 것은 인터셉터가 쓰기 위해서다.
  reissue: (data: ReissueRequest) =>
    api.post<LoginResponse>('/member/reissue', data),
};
