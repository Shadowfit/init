import { create } from 'zustand';
import { SignedUpButLoginFailed } from '@/utils/signupError';
import * as SecureStore from '@/services/secureStorage';
import { authService } from '@/services/authService';
import { memberService } from '@/services/memberService';
import { consentService } from '@/services/consentService';
import type { ConsentStatus, ConsentType } from '@/types/consent';
import { bumpSessionVersion } from '@/services/sessionVersion';
import { devWarn } from '@/utils/devLog';
import { clearAppEvents, setUsageAgreed } from '@/lib/appEvents';
import type {
  AuthUser,
  LoginRequest,
  SignupRequest,
  SocialLinkRequest,
  SocialLoginRequest,
  SocialLoginResponse,
  SocialSignupRequest,
  UserRole,
} from '@/types/auth';
import { socialSignOut } from '@/lib/socialSdk';
import type { OnboardingResponse } from '@/types/user';

interface AuthState {
  user: AuthUser | null;
  accessToken: string | null;
  refreshToken: string | null;
  role: UserRole | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  // null = 아직 조회 안 함 (라우팅 가드는 이 동안 대기)
  onboardingCompleted: boolean | null;
  // 현재 버전에 아직 동의하지 않은 가입 필수 약관. null = 아직 조회 안 함(가드는 이 동안 대기).
  // 빈 배열 = 동의할 것이 없음 **또는 조회 실패**. 조회가 실패하면 막지 않는다 — 서버가 이 API 를 아직 모르거나
  // 네트워크가 나빠도 사용자가 화면에 갇히면 안 된다(동의의 강제는 서버가 하고, 여기는 안내다).
  consentMissing: ConsentType[] | null;
  // 커뮤니티 이용 규칙(현재 버전)에 동의했나 — 모임 화면의 문(CommunityConsentGate)이 본다. null = 모름(조회 전·실패).
  // consentMissing 과 달리 실패를 «동의함» 으로 치지 않는다: 모임만 막히고 운동 기능은 그대로라 갇히는 사람이 없다.
  communityAgreed: boolean | null;
  // 이용 기록 수집(선택, #1452)에 동의했나. null = 모름(조회 전·실패) 또는 이 동의를 모르는 옛 서버 — 마이페이지가 스위치를 숨긴다.
  usageAgreed: boolean | null;

  login: (data: LoginRequest) => Promise<void>;
  signup: (data: SignupRequest) => Promise<void>;
  // 구글·카카오. LOGGED_IN 이면 세션을 연다. 그 밖의 응답은 그대로 돌려주고 화면이 다음 단계(가입·연결)로 보낸다.
  socialLogin: (data: SocialLoginRequest) => Promise<SocialLoginResponse>;
  socialSignup: (data: SocialSignupRequest) => Promise<void>;
  socialLink: (data: SocialLinkRequest) => Promise<void>;
  logout: () => Promise<void>;
  // 토큰 만료 등으로 서버 호출 없이 로컬 세션만 정리할 때 사용
  forceLogout: () => Promise<void>;
  // 회원 탈퇴 — 서버가 성공했을 때만 로컬 세션을 지운다. 서버가 거절하면(운동 중, 그룹장 양도 필요 등)
  // 예외를 그대로 던지고 로그인 상태는 유지한다.
  deleteAccount: () => Promise<void>;
  // api.ts 의 401 인터셉터가 재발급에 성공하면 호출한다 (이슈 #135).
  // SecureStore 쓰기는 인터셉터가 이미 했고, 여기서는 메모리 상태만 맞춘다.
  applyReissuedTokens: (accessToken: string, refreshToken: string) => void;
  restoreSession: () => Promise<void>;
  // 동의 현황을 서버에서 다시 읽어 consentMissing 을 갱신한다(로그인·세션 복원·재동의 직후).
  refreshConsentStatus: () => Promise<void>;
  // 이용 기록 수집을 켜고 끈다. 서버가 거절하면 그대로 던지고 값은 바꾸지 않는다.
  setUsageConsent: (agree: boolean) => Promise<void>;
  // 온보딩 완료 화면에서 PATCH 후 호출
  markOnboardingCompleted: () => void;
  // 마이페이지에서 수동 갱신용 (서버 데이터 다시 가져옴)
  refreshOnboardingStatus: () => Promise<void>;
}

/**
 * 커뮤니티 이용 규칙의 현재 버전에 동의했는가. 서버가 이 동의를 모르는 옛 버전이면(current 에 없음) 받을 방법도 없으니 막지 않는다.
 */
function hasCommunityConsent(status: ConsentStatus): boolean {
  const current = status.current?.COMMUNITY;
  return current == null || status.agreed.some((a) => a.type === 'COMMUNITY' && a.version === current);
}

function hasUsageConsent(status: ConsentStatus): boolean | null {
  const current = status.current?.USAGE_ANALYTICS;
  return current == null ? null : status.agreed.some((a) => a.type === 'USAGE_ANALYTICS' && a.version === current);
}

// 서버가 «마친 적이 있다» 고 하면 그대로 믿는다 — 건강정보 동의를 거두면 키·몸무게가 비지만 온보딩을 다시 시키지 않는다(#1512).
// 뒤의 조건은 그 필드가 없는 옛 서버용이다. 백엔드 OnboardingService.completeOnboarding 조건과 동일
// (selectedPersona 는 Member 기본값이 BEGINNER 라 항상 not-null → 제외. preferredUrl 은 #802 로 조건에서 빠졌다)
function isOnboardingCompleted(data: OnboardingResponse): boolean {
  return data.onboardingCompleted === true
    || (data.workoutLevel != null && data.height != null && data.weight != null);
}

/**
 * «이 회원은 온보딩을 마쳤다» 를 폰에 남긴다. 끊긴 채 앱을 켜면 서버에 물을 수 없는데, 그때 «미완료» 로 보면 이미 마친 회원이
 * 온보딩 첫 단계로 간다(지하철·헬스장 지하에서 앱을 켤 때마다). 서버 답이 오면 늘 그쪽이 우선이고, 로그아웃하면 지운다.
 * memberId·username 도 같이 둔다 — 화면이 user 에서 읽는다.
 */
const ONBOARDED_KEY = 'onboardedMember';
type OnboardedMember = { email: string; memberId: number; username: string };

async function rememberOnboarded(member: OnboardedMember | null): Promise<void> {
  try {
    if (member) await SecureStore.setItemAsync(ONBOARDED_KEY, JSON.stringify(member));
    else await SecureStore.deleteItemAsync(ONBOARDED_KEY);
  } catch (e) {
    devWarn('[auth] 온보딩 완료 기억 실패', (e as Error)?.message);
  }
}

const rememberOnboarding = (email: string, data: OnboardingResponse) =>
  rememberOnboarded(isOnboardingCompleted(data) ? { email, memberId: data.id, username: data.username } : null);

async function recallOnboarding(email: string): Promise<OnboardedMember | null> {
  try {
    const member = JSON.parse((await SecureStore.getItemAsync(ONBOARDED_KEY)) ?? 'null') as OnboardedMember | null;
    return member?.email === email ? member : null;
  } catch {
    return null;
  }
}

/**
 * 온보딩 상태 조회 — 망이 잠깐 끊겼거나 서버가 5xx 면 두 번 더 시도한다.
 *
 * 로그인·세션 복원은 조회가 실패하면 «미완료» 로 보고 온보딩 화면으로 보낸다. 그런데 한 번의 실패로 그렇게 하면 이미 온보딩을
 * 마친 사용자가 첫 단계부터 다시 하게 된다 — 앱 화면 흐름 시험(Maestro 03, 권한을 바꿔 앱을 다시 띄운 직후)에서 실제로 났다.
 * 4xx 는 다시 해도 같아서 바로 던진다. 끝내 실패하면 이유를 개발 로그에 남기고 던진다(호출부가 대체값을 정한다).
 */
const ONBOARDING_FETCH_BACKOFF_MS = [500, 1500];

export async function fetchOnboardingWithRetry(
  email: string,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<OnboardingResponse> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await memberService.getOnboarding(email);
      return res.data;
    } catch (e) {
      const status = (e as { response?: { status?: number } } | null)?.response?.status;
      const retryable = status == null || status >= 500;
      const backoff = ONBOARDING_FETCH_BACKOFF_MS[attempt];
      if (!retryable || backoff == null) {
        devWarn('[auth] 온보딩 상태 조회 실패', `status=${status ?? '응답 없음'}`, `attempts=${attempt + 1}`,
          (e as { message?: string } | null)?.message);
        throw e;
      }
      await sleep(backoff);
    }
  }
}

export const useAuthStore = create<AuthState>((set, get) => {
  /** 서버가 토큰을 준 뒤의 일 — 비밀번호 로그인과 구글·카카오 로그인이 같이 쓴다. */
  async function openSession(email: string, session: { accessToken: string; refreshToken: string; role: UserRole }) {
    const { accessToken, refreshToken, role } = session;

    // 여기서부터 «다른 사람» 이다 (이슈 #170). 진행 중이던 재발급이 이 뒤에 끝나면
    // 그 결과는 옛 세션 것이라 버려져야 한다.
    //
    // 위치가 응답 **뒤**인 것이 요점이다. 앞에서 올리면 로그인이 실패했을 때 세션은 그대로인데
    // 버전만 어긋나, 살아 있는 세션의 401 이 전부 «죽은 세션» 으로 판정되어 재발급이 멈춘다.
    bumpSessionVersion();
    clearAppEvents();

    await SecureStore.setItemAsync('accessToken', accessToken);
    await SecureStore.setItemAsync('refreshToken', refreshToken);
    await SecureStore.setItemAsync('userEmail', email);

    set({
      user: { email, role },
      accessToken,
      refreshToken,
      role,
      isAuthenticated: true,
      isLoading: false,
      onboardingCompleted: null, // 조회 직전엔 null
      consentMissing: null,
      communityAgreed: null,
      usageAgreed: null,
    });

    // 온보딩 상태 조회 (실패해도 로그인 자체는 유지)
    try {
      const onboarding = await fetchOnboardingWithRetry(email);
      await rememberOnboarding(email, onboarding);
      set((s) => ({
        onboardingCompleted: isOnboardingCompleted(onboarding),
        user: s.user ? { ...s.user, memberId: onboarding.id, username: onboarding.username } : s.user,
      }));
    } catch {
      // 조회 실패 시 미완료로 간주 (안전한 fallback)
      set({ onboardingCompleted: false });
    }

    // 동의 현황 — 약관이 개정됐거나 동의 화면 이전에 가입한 회원이면 가드가 재동의 화면으로 보낸다. 실패해도 막지 않는다.
    await get().refreshConsentStatus();
  }

  async function openSocialSession(res: SocialLoginResponse) {
    if (!res.accessToken || !res.refreshToken || !res.role) throw new Error('로그인 응답에 토큰이 없어요');
    await openSession(res.email, { accessToken: res.accessToken, refreshToken: res.refreshToken, role: res.role });
  }

  return {
  user: null,
  accessToken: null,
  refreshToken: null,
  role: null,
  isLoading: true,
  isAuthenticated: false,
  onboardingCompleted: null,
  consentMissing: null,
  communityAgreed: null,
  usageAgreed: null,

  login: async (data) => {
    const res = await authService.login(data);
    await openSession(data.email, res.data);
  },

  socialLogin: async (data) => {
    const res = await authService.socialLogin(data);
    if (res.data.status === 'LOGGED_IN') await openSocialSession(res.data);
    return res.data;
  },

  socialSignup: async (data) => {
    await openSocialSession((await authService.socialSignup(data)).data);
  },

  socialLink: async (data) => {
    await openSocialSession((await authService.socialLink(data)).data);
  },

  // 백엔드 signup 은 토큰을 주지 않으므로 회원가입 후 자동 login 호출
  // login 흐름이 onboardingCompleted 까지 set 해주므로 여기선 추가 처리 없음
  // 신규 가입자는 5개 필드가 다 비어있으니 자동으로 false 가 됨
  signup: async (data) => {
    await authService.signup(data);
    try {
      await get().login({ email: data.email, password: data.password });
    } catch {
      throw new SignedUpButLoginFailed();
    }
  },

  logout: async () => {
    // 서버 호출보다 **먼저** 올린다 (이슈 #170). 로그아웃은 서버 응답과 무관하게 로컬 세션을
    // 정리하므로(아래 catch), 이 시점에 세션은 이미 끝난 것으로 본다. 늦게 올리면 서버 왕복
    // 동안 완료된 재발급이 토큰을 다시 써넣어 «로그아웃했는데 로그인 상태» 가 된다.
    bumpSessionVersion();
    clearAppEvents();

    try {
      // 본문 없이 부른다 (#137). Authorization 헤더는 요청 인터셉터가 붙인다 —
      // 토큰이 없으면 서버가 401 을 주고, 그 경우에도 아래 로컬 정리는 그대로 돈다.
      await authService.logout();
    } catch {
      // 서버 에러는 무시하고 로컬 세션은 정리
    }
    await SecureStore.deleteItemAsync('accessToken');
    await SecureStore.deleteItemAsync('refreshToken');
    await SecureStore.deleteItemAsync('userEmail');
    await SecureStore.deleteItemAsync(ONBOARDED_KEY);
    // 기다리지 않는다 — SDK 가 느리거나 실패해도 앱 로그아웃은 끝나야 한다
    void socialSignOut();

    set({
      user: null,
      accessToken: null,
      refreshToken: null,
      role: null,
      isAuthenticated: false,
      onboardingCompleted: null,
      consentMissing: null,
      communityAgreed: null,
      usageAgreed: null,
    });
  },

  restoreSession: async () => {
    try {
      const accessToken = await SecureStore.getItemAsync('accessToken');
      const refreshToken = await SecureStore.getItemAsync('refreshToken');
      const email = await SecureStore.getItemAsync('userEmail');

      if (accessToken && email) {
        set({
          user: { email, role: 'USER' },
          accessToken,
          refreshToken,
          role: 'USER',
          isAuthenticated: true,
          onboardingCompleted: null,
          consentMissing: null,
          communityAgreed: null,
          usageAgreed: null,
        });

        // 마친 것을 기억하고 있으면 조회를 기다리지 않는다 — 약한 망에서는 조회 재시도가 30초 넘게 걸린다(10초 × 3).
        const known = await recallOnboarding(email);
        if (known) {
          set((s) => ({
            onboardingCompleted: true,
            isLoading: false,
            user: s.user ? { ...s.user, memberId: known.memberId, username: known.username } : s.user,
          }));
        }

        const loadOnboarding = async () => {
          try {
            const onboarding = await fetchOnboardingWithRetry(email);
            // 기다리는 사이 로그아웃했거나 다른 계정이 들어왔으면 버린다.
            if (get().user?.email !== email) return;
            await rememberOnboarding(email, onboarding);
            set((s) => ({
              onboardingCompleted: isOnboardingCompleted(onboarding),
              isLoading: false,
              user: s.user ? { ...s.user, memberId: onboarding.id, username: onboarding.username } : s.user,
            }));
          } catch {
            // 모르는 회원만 미완료로 본다. 기억이 있으면 그대로 쓴다.
            if (!known) set({ onboardingCompleted: false, isLoading: false });
          }
        };
        if (known) {
          await Promise.all([loadOnboarding(), get().refreshConsentStatus()]);
        } else {
          await loadOnboarding();
          await get().refreshConsentStatus();
        }
      } else {
        set({ isLoading: false });
      }
    } catch {
      await SecureStore.deleteItemAsync('accessToken');
      await SecureStore.deleteItemAsync('refreshToken');
      await SecureStore.deleteItemAsync('userEmail');
      await SecureStore.deleteItemAsync(ONBOARDED_KEY);
      set({
        user: null,
        accessToken: null,
        refreshToken: null,
        role: null,
        isAuthenticated: false,
        onboardingCompleted: null,
        consentMissing: null,
        communityAgreed: null,
        usageAgreed: null,
        isLoading: false,
      });
    }
  },

  deleteAccount: async () => {
    const email = get().user?.email;
    if (!email) {
      throw new Error('로그인 정보를 찾을 수 없어요');
    }
    // 서버가 실패하면 여기서 던진다 — 탈퇴가 안 됐는데 로그아웃시키면 사용자는 «됐다» 고 오해한다.
    await authService.deleteAccount(email);
    // 성공하면 서버의 refresh 행도 이미 지워졌다. 로컬 세션만 정리한다(logout API 는 부르지 않는다).
    await get().forceLogout();
  },

  // 서버에 logout API 를 호출하지 않고 로컬만 정리 (토큰 만료 케이스용)
  forceLogout: async () => {
    bumpSessionVersion();   // 이슈 #170 — logout 과 같은 이유
    clearAppEvents();
    await SecureStore.deleteItemAsync('accessToken');
    await SecureStore.deleteItemAsync('refreshToken');
    await SecureStore.deleteItemAsync('userEmail');
    await SecureStore.deleteItemAsync(ONBOARDED_KEY);
    void socialSignOut();
    set({
      user: null,
      accessToken: null,
      refreshToken: null,
      role: null,
      isAuthenticated: false,
      onboardingCompleted: null,
      consentMissing: null,
      communityAgreed: null,
      usageAgreed: null,
      isLoading: false,
    });
  },

  // 재발급 성공 — 세션은 그대로고 토큰만 바뀐다 (이슈 #135).
  //
  // isAuthenticated·user·onboardingCompleted 를 **건드리지 않는 것이 요점**이다. 재발급은
  // 로그인이 아니라 «이어서 쓰는 것» 이라, 여기서 상태를 다시 세우면 화면이 재마운트되거나
  // 라우팅 가드가 한 번 튄다 — 사용자에게는 «갑자기 깜빡였다» 로 보인다.
  applyReissuedTokens: (accessToken, refreshToken) =>
    set({ accessToken, refreshToken }),

  markOnboardingCompleted: () => {
    set({ onboardingCompleted: true });
    const u = get().user;
    if (u?.memberId != null && u.username != null) {
      void rememberOnboarded({ email: u.email, memberId: u.memberId, username: u.username });
    }
  },

  refreshConsentStatus: async () => {
    try {
      const res = await consentService.getStatus();
      const usageAgreed = hasUsageConsent(res.data);
      set({ consentMissing: res.data.missing, communityAgreed: hasCommunityConsent(res.data), usageAgreed });
      setUsageAgreed(usageAgreed === true);
    } catch {
      // 조회 실패는 «막지 않음» 으로 둔다(필드 주석 참고).
      set({ consentMissing: [] });
    }
  },

  setUsageConsent: async (agree) => {
    // 버전은 앱 상수가 아니라 서버의 현재 값 — 재동의 화면(app/consent.tsx)과 같은 규칙
    const res = agree
      ? await consentService.record([
          { type: 'USAGE_ANALYTICS', version: (await consentService.getStatus()).data.current.USAGE_ANALYTICS },
        ])
      : await consentService.withdrawUsage();
    const usageAgreed = hasUsageConsent(res.data);
    set({ usageAgreed });
    setUsageAgreed(usageAgreed === true);
  },

  refreshOnboardingStatus: async () => {
    const email = get().user?.email;
    if (!email) return;
    try {
      const onboardingRes = await memberService.getOnboarding(email);
      set({ onboardingCompleted: isOnboardingCompleted(onboardingRes.data) });
    } catch {
      // 조회 실패 시 기존 값 유지
    }
  },
};
});
