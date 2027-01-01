import { create } from 'zustand';
import type { SocialProvider } from '@/types/auth';

/**
 * 로그인 화면에서 첫 가입·계정 연결 화면으로 넘기는 값. 토큰이 있어 주소(route params)에 싣지 않고 메모리에만 둔다 —
 * 앱을 다시 켜면 사라지고, 그때 두 화면은 로그인 화면으로 돌려보낸다.
 */
export type SocialPending = { provider: SocialProvider; token: string; email: string };

export const useSocialPendingStore = create<{
  pending: SocialPending | null;
  setPending: (pending: SocialPending | null) => void;
}>((set) => ({
  pending: null,
  setPending: (pending) => set({ pending }),
}));
