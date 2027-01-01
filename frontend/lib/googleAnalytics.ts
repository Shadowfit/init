import { GA4_ENABLED } from '@/constants/features';
import { devWarn } from '@/utils/devLog';

/**
 * 이용 기록을 Google Analytics(GA4)에도 보낸다 — docs/decisions/app-usage-events.md 9절. **기본은 꺼짐.**
 *
 * - 부르는 곳은 lib/appEvents.ts 하나다. 동의한 회원의 기록 가운데 **우리 서버가 받은 것만** 온다.
 * - 회원·세션·시도 번호는 보내지 않는다. 회원을 알리는 함수(setUserId 등)도 부르지 않는다.
 * - 수집은 설치할 때 꺼져 있고(firebase.json) 처음 보낼 때 켠다. 동의를 거두면 끄고 기기에 남은 것과 설치 번호를 지운다.
 * - 실패해도 밖으로 예외가 나가지 않는다.
 */
type Firebase = typeof import('@react-native-firebase/analytics');

/**
 * 꺼진 빌드에는 네이티브 모듈이 없어 import 만 해도 실패한다. 그래서 켰을 때만 불러온다.
 * 스위치를 여기서 다시 보는 이유: 이 값은 빌드 때 글자로 박혀, 꺼진 빌드의 번들에서 Firebase 코드가 통째로 빠진다.
 */
function load(): Firebase {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  if (process.env.EXPO_PUBLIC_GA4 === '1') return require('@react-native-firebase/analytics') as Firebase;
  throw new Error('EXPO_PUBLIC_GA4 가 꺼진 빌드다');
}

/** 켜고 끄기와 보내기가 뒤바뀌지 않게 부른 순서대로 한다. */
let chain: Promise<void> = Promise.resolve();
function run(work: (fb: Firebase) => Promise<void>): void {
  if (!GA4_ENABLED) return;
  chain = chain.then(() => work(load())).catch((e: unknown) => devWarn('[ga4] 실패', (e as Error)?.message));
}

export interface SentEvent {
  name: string;
  value?: string;
  detail?: string;
}

export function sendToGoogle(events: SentEvent[]): void {
  if (events.length === 0) return;
  run(async (fb) => {
    const ga = fb.getAnalytics();
    await fb.setAnalyticsCollectionEnabled(ga, true);
    for (const { name, value, detail } of events) {
      // session_started 의 값은 세션 번호다. 우리 DB 에서 회원까지 찾을 수 있어 뺀다.
      const choice = name === 'session_started' ? undefined : value;
      await fb.logEvent(ga, name as string, { ...(choice && { choice }), ...(detail && { detail }) });
    }
  });
}

/** 동의를 거두거나 로그아웃·탈퇴했다. 이미 Google 에 간 것은 지우지 못한다. */
export function stopGoogleAnalytics(): void {
  run(async (fb) => {
    const ga = fb.getAnalytics();
    await fb.setAnalyticsCollectionEnabled(ga, false);
    await fb.resetAnalyticsData(ga);
  });
}

/** 시험용 — 줄 선 일이 끝나기를 기다린다. */
export const googleAnalyticsIdle = (): Promise<void> => chain;
